//! A watch-backed mirror of one cluster. Each object family the workspace
//! renders gets a `watcher` feeding a reflector store: the full list is read
//! once, then only changes stream in. Snapshots are served from the stores,
//! so polling the page costs no API calls, and a debounced change signal
//! tells the frontend when to refetch.

use std::collections::{HashMap, HashSet};
use std::fmt::Debug;
use std::hash::Hash;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use futures_util::StreamExt;
use futures_util::future::{BoxFuture, join_all};
use k8s_openapi::api::apps::v1::{DaemonSet, Deployment, ReplicaSet, StatefulSet};
use k8s_openapi::api::autoscaling::v2::HorizontalPodAutoscaler;
use k8s_openapi::api::batch::v1::{CronJob, Job};
use k8s_openapi::api::core::v1::{
    ConfigMap, Namespace, PersistentVolumeClaim, Pod, Secret, Service, ServiceAccount,
};
use k8s_openapi::api::networking::v1::{Ingress, NetworkPolicy};
use kube::api::{Api, PartialObjectMeta};
use kube::runtime::reflector::{self, Store};
use kube::runtime::{WatchStreamExt, watcher};
use kube::{Client, Resource, ResourceExt};
use serde::de::DeserializeOwned;
use tokio::sync::Notify;
use tokio::task::JoinHandle;

use super::kube_api::ClusterObjects;
use crate::models::dto::{KubeChangedDto, KubeChangedResourceDto};
use crate::services::infrastructure::IEventPublisher;

/// Page size of the initial list each watcher reads.
const LIST_PAGE: u32 = 500;
/// Quiet period that coalesces a burst of changes (a rollout touches many
/// Pods) into one refetch.
const CHANGE_DEBOUNCE: Duration = Duration::from_millis(750);
/// Number of watched object families; used to tell when every initial list
/// has either succeeded or failed.
const FAMILY_COUNT: usize = 16;

type Errors = Arc<Mutex<HashMap<&'static str, String>>>;

/// One store per object family. Cloning shares the same stores.
#[derive(Clone)]
pub(super) struct Stores {
    namespaces: Store<PartialObjectMeta<Namespace>>,
    pods: Store<Pod>,
    services: Store<Service>,
    config_maps: Store<ConfigMap>,
    secrets: Store<PartialObjectMeta<Secret>>,
    pvcs: Store<PersistentVolumeClaim>,
    service_accounts: Store<ServiceAccount>,
    deployments: Store<Deployment>,
    stateful_sets: Store<StatefulSet>,
    daemon_sets: Store<DaemonSet>,
    jobs: Store<Job>,
    cron_jobs: Store<CronJob>,
    replica_sets: Store<ReplicaSet>,
    ingresses: Store<Ingress>,
    hpas: Store<HorizontalPodAutoscaler>,
    network_policies: Store<NetworkPolicy>,
}

/// The live mirror of one cluster target. Dropping it stops every watch.
pub(super) struct ClusterWatch {
    pub key: String,
    pub client: Client,
    pub stores: Stores,
    /// Last watch error per family; cleared when the watch recovers.
    pub errors: Errors,
    /// Set once a snapshot has waited for the initial lists.
    pub primed: AtomicBool,
    pub last_used: Mutex<Instant>,
    tasks: Vec<JoinHandle<()>>,
}

impl Drop for ClusterWatch {
    fn drop(&mut self) {
        for task in &self.tasks {
            task.abort();
        }
    }
}

impl ClusterWatch {
    /// Start one watch per family and the debounced change signal.
    pub fn start(key: String, client: Client, publisher: Arc<dyn IEventPublisher>) -> Self {
        let errors: Errors = Arc::default();
        let client_for_requests = client.clone();
        let changed = Arc::new(Notify::new());
        let changed_resources = Arc::new(Mutex::new(Vec::<KubeChangedResourceDto>::new()));
        let mut tasks = Vec::new();
        let mut spawn = Spawner {
            errors: &errors,
            changed: &changed,
            changed_resources: &changed_resources,
            tasks: &mut tasks,
        };
        let stores = Stores {
            namespaces: spawn.watch(Api::all(client.clone()), "Namespaces", |_| {}),
            pods: spawn.watch(Api::all(client.clone()), "Pods", |_| {}),
            services: spawn.watch(Api::all(client.clone()), "Services", |_| {}),
            // Only key names are rendered: drop the values so large
            // ConfigMaps do not sit in memory.
            config_maps: spawn.watch(
                Api::all(client.clone()),
                "ConfigMaps",
                |config_map: &mut ConfigMap| {
                    for value in config_map
                        .data
                        .iter_mut()
                        .flat_map(|data| data.values_mut())
                    {
                        value.clear();
                    }
                    for value in config_map
                        .binary_data
                        .iter_mut()
                        .flat_map(|data| data.values_mut())
                    {
                        value.0.clear();
                    }
                },
            ),
            // Metadata only: Secret values never leave the cluster.
            secrets: spawn.watch(Api::all(client.clone()), "Secrets", |_| {}),
            pvcs: spawn.watch(Api::all(client.clone()), "PersistentVolumeClaims", |_| {}),
            service_accounts: spawn.watch(Api::all(client.clone()), "ServiceAccounts", |_| {}),
            deployments: spawn.watch(Api::all(client.clone()), "Deployments", |_| {}),
            stateful_sets: spawn.watch(Api::all(client.clone()), "StatefulSets", |_| {}),
            daemon_sets: spawn.watch(Api::all(client.clone()), "DaemonSets", |_| {}),
            jobs: spawn.watch(Api::all(client.clone()), "Jobs", |_| {}),
            cron_jobs: spawn.watch(Api::all(client.clone()), "CronJobs", |_| {}),
            replica_sets: spawn.watch(Api::all(client.clone()), "ReplicaSets", |_| {}),
            ingresses: spawn.watch(Api::all(client.clone()), "Ingresses", |_| {}),
            hpas: spawn.watch(Api::all(client.clone()), "HorizontalPodAutoscalers", |_| {}),
            network_policies: spawn.watch(Api::all(client), "NetworkPolicies", |_| {}),
        };
        tasks.push(tokio::spawn(async move {
            loop {
                changed.notified().await;
                tokio::time::sleep(CHANGE_DEBOUNCE).await;
                let resources = {
                    let mut pending = changed_resources
                        .lock()
                        .unwrap_or_else(|err| err.into_inner());
                    let mut deduped = Vec::new();
                    for resource in pending.drain(..) {
                        if !deduped.contains(&resource) {
                            deduped.push(resource);
                        }
                    }
                    deduped
                };
                publisher.kube_changed(&KubeChangedDto { resources });
            }
        }));
        Self {
            key,
            client: client_for_requests,
            stores,
            errors,
            primed: AtomicBool::new(false),
            last_used: Mutex::new(Instant::now()),
            tasks,
        }
    }

    pub fn touch(&self) {
        *self.last_used.lock().unwrap_or_else(|err| err.into_inner()) = Instant::now();
    }

    pub fn idle_for(&self) -> Duration {
        self.last_used
            .lock()
            .unwrap_or_else(|err| err.into_inner())
            .elapsed()
    }

    /// Families ready for the first snapshot. Waits at most `grace` for the
    /// initial lists so a slow or forbidden family never holds up the page;
    /// the rest stream in through change notifications. If nothing is ready
    /// by then, waits up to `budget` for the first list or for every watch to
    /// fail (e.g. an unreachable server).
    pub async fn initial_ready_families(
        &self,
        grace: Duration,
        budget: Duration,
    ) -> HashSet<&'static str> {
        let deadline = Instant::now() + budget;
        let mut ready = self.stores.ready_families(grace).await;
        while ready.is_empty() {
            let failed = {
                let errors = self.errors.lock().unwrap_or_else(|err| err.into_inner());
                errors
                    .keys()
                    .filter(|label| !ready.contains(**label))
                    .count()
            };
            let remaining = deadline.saturating_duration_since(Instant::now());
            if failed >= FAMILY_COUNT || remaining.is_zero() {
                break;
            }
            ready = self
                .stores
                .ready_families(remaining.min(Duration::from_millis(100)))
                .await;
        }
        ready
    }

    pub fn is_primed(&self) -> bool {
        self.primed.load(Ordering::Acquire)
    }

    pub fn mark_primed(&self) {
        self.primed.store(true, Ordering::Release);
    }
}

struct Spawner<'a> {
    errors: &'a Errors,
    changed: &'a Arc<Notify>,
    changed_resources: &'a Arc<Mutex<Vec<KubeChangedResourceDto>>>,
    tasks: &'a mut Vec<JoinHandle<()>>,
}

fn kind_for_label(label: &str) -> &'static str {
    match label {
        "Namespaces" => "Namespace",
        "Pods" => "Pod",
        "Services" => "Service",
        "ConfigMaps" => "ConfigMap",
        "Secrets" => "Secret",
        "PersistentVolumeClaims" => "PVC",
        "ServiceAccounts" => "ServiceAccount",
        "Deployments" => "Deployment",
        "StatefulSets" => "StatefulSet",
        "DaemonSets" => "DaemonSet",
        "Jobs" => "Job",
        "CronJobs" => "CronJob",
        "ReplicaSets" => "ReplicaSet",
        "Ingresses" => "Ingress",
        "HorizontalPodAutoscalers" => "HPA",
        "NetworkPolicies" => "NetworkPolicy",
        _ => "Unknown",
    }
}

impl Spawner<'_> {
    fn watch<K>(
        &mut self,
        api: Api<K>,
        label: &'static str,
        mut trim: impl FnMut(&mut K) + Send + 'static,
    ) -> Store<K>
    where
        K: Resource + Clone + DeserializeOwned + Debug + Send + Sync + 'static,
        K::DynamicType: Default + Eq + Hash + Clone + Send + Sync,
    {
        let (reader, writer) = reflector::store();
        let errors = self.errors.clone();
        let changed = self.changed.clone();
        let changed_resources = self.changed_resources.clone();
        let kind = kind_for_label(label);
        let stream = watcher(api, watcher::Config::default().page_size(LIST_PAGE))
            .default_backoff()
            .modify(move |object: &mut K| {
                // Server-side apply bookkeeping is never rendered.
                object.managed_fields_mut().clear();
                trim(object);
                let mut pending = changed_resources
                    .lock()
                    .unwrap_or_else(|err| err.into_inner());
                if pending.len() < 512 {
                    let resource = KubeChangedResourceDto {
                        kind: kind.to_string(),
                        namespace: object.namespace().unwrap_or_default(),
                    };
                    if !pending.contains(&resource) {
                        pending.push(resource);
                    }
                }
            })
            .reflect(writer);
        self.tasks.push(tokio::spawn(async move {
            let mut stream = std::pin::pin!(stream);
            while let Some(event) = stream.next().await {
                let mut errors = errors.lock().unwrap_or_else(|err| err.into_inner());
                match event {
                    Ok(_) => {
                        errors.remove(label);
                        changed.notify_one();
                    }
                    Err(err) => {
                        errors.insert(label, err.to_string());
                    }
                }
            }
        }));
        reader
    }
}

/// A store's readiness as a labelled future, so families can be awaited
/// together and reported individually.
fn ready<K>(label: &'static str, store: &Store<K>) -> BoxFuture<'static, Option<&'static str>>
where
    K: Resource + Clone + Send + Sync + 'static,
    K::DynamicType: Eq + Hash + Clone + Send + Sync,
{
    let store = store.clone();
    Box::pin(async move { store.wait_until_ready().await.ok().map(|()| label) })
}

/// Objects in `namespaces` (or every namespace), cloned out of the store.
fn scoped<K>(store: &Store<K>, namespaces: Option<&[String]>) -> Vec<K>
where
    K: Resource + Clone + 'static,
    K::DynamicType: Eq + Hash + Clone,
{
    store
        .state()
        .iter()
        .filter(|object| {
            namespaces.is_none_or(|namespaces| {
                object
                    .namespace()
                    .is_some_and(|namespace| namespaces.contains(&namespace))
            })
        })
        .map(|object| (**object).clone())
        .collect()
}

impl Stores {
    /// Families whose initial list has completed within `wait`. Families
    /// that never become ready (RBAC denies the list) are reported missing.
    pub async fn ready_families(&self, wait: Duration) -> HashSet<&'static str> {
        let all = vec![
            ready("Namespaces", &self.namespaces),
            ready("Pods", &self.pods),
            ready("Services", &self.services),
            ready("ConfigMaps", &self.config_maps),
            ready("Secrets", &self.secrets),
            ready("PersistentVolumeClaims", &self.pvcs),
            ready("ServiceAccounts", &self.service_accounts),
            ready("Deployments", &self.deployments),
            ready("StatefulSets", &self.stateful_sets),
            ready("DaemonSets", &self.daemon_sets),
            ready("Jobs", &self.jobs),
            ready("CronJobs", &self.cron_jobs),
            ready("ReplicaSets", &self.replica_sets),
            ready("Ingresses", &self.ingresses),
            ready("HorizontalPodAutoscalers", &self.hpas),
            ready("NetworkPolicies", &self.network_policies),
        ];
        join_all(
            all.into_iter().map(|future| async move {
                tokio::time::timeout(wait, future).await.ok().flatten()
            }),
        )
        .await
        .into_iter()
        .flatten()
        .collect()
    }

    /// The current objects, scoped to `namespaces`. Families not in `ready`
    /// are left empty and explained in the warnings, as are families whose
    /// watch is currently failing (their data may be stale).
    pub fn objects(
        &self,
        namespaces: Option<&[String]>,
        ready: &HashSet<&'static str>,
        errors: &HashMap<&'static str, String>,
    ) -> ClusterObjects {
        let mut warnings = Vec::new();
        let mut take = |label: &'static str| -> bool {
            let is_ready = ready.contains(label);
            match (is_ready, errors.get(label)) {
                (true, None) => {}
                (true, Some(err)) => warnings.push(format!("{label} may be out of date: {err}")),
                (false, Some(err)) => warnings.push(format!("{label} unavailable: {err}")),
                (false, None) => warnings.push(format!("{label} still loading")),
            }
            is_ready
        };
        macro_rules! family {
            ($store:expr, $label:literal) => {
                if take($label) {
                    scoped(&$store, namespaces)
                } else {
                    Vec::new()
                }
            };
        }
        let namespaces = if take("Namespaces") {
            self.namespaces
                .state()
                .iter()
                .map(|namespace| namespace.name_any())
                .collect()
        } else {
            Vec::new()
        };
        let objects = ClusterObjects {
            namespaces,
            pods: family!(self.pods, "Pods"),
            services: family!(self.services, "Services"),
            config_maps: family!(self.config_maps, "ConfigMaps"),
            secrets: family!(self.secrets, "Secrets"),
            pvcs: family!(self.pvcs, "PersistentVolumeClaims"),
            service_accounts: family!(self.service_accounts, "ServiceAccounts"),
            deployments: family!(self.deployments, "Deployments"),
            stateful_sets: family!(self.stateful_sets, "StatefulSets"),
            daemon_sets: family!(self.daemon_sets, "DaemonSets"),
            jobs: family!(self.jobs, "Jobs"),
            cron_jobs: family!(self.cron_jobs, "CronJobs"),
            replica_sets: family!(self.replica_sets, "ReplicaSets"),
            ingresses: family!(self.ingresses, "Ingresses"),
            hpas: family!(self.hpas, "HorizontalPodAutoscalers"),
            network_policies: family!(self.network_policies, "NetworkPolicies"),
            warnings: Vec::new(),
        };
        ClusterObjects {
            warnings,
            ..objects
        }
    }
}

#[cfg(test)]
mod tests {
    use kube::runtime::watcher::Event;

    use super::*;

    fn pod(namespace: &str, name: &str) -> Pod {
        serde_json::from_value(serde_json::json!({
            "metadata": { "name": name, "namespace": namespace }
        }))
        .unwrap()
    }

    #[test]
    fn scoped_reads_only_the_requested_namespaces() {
        let (store, mut writer) = reflector::store::<Pod>();
        writer.apply_watcher_event(&Event::Init);
        writer.apply_watcher_event(&Event::InitApply(pod("shop", "web")));
        writer.apply_watcher_event(&Event::InitApply(pod("ops", "agent")));
        writer.apply_watcher_event(&Event::InitApply(pod("dev", "api")));
        writer.apply_watcher_event(&Event::InitDone);

        let shop = scoped(&store, Some(&["shop".to_string()]));
        assert_eq!(shop.len(), 1);
        assert_eq!(shop[0].name_any(), "web");
        let two = scoped(&store, Some(&["shop".to_string(), "ops".to_string()]));
        assert_eq!(two.len(), 2);
        assert!(scoped(&store, Some(&[])).is_empty());
        assert_eq!(scoped(&store, None).len(), 3);
    }
}
