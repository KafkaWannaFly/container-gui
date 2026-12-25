//! Serves Kubernetes workspace snapshots: every object family the workspace
//! renders, plus the ownership and reference edges that connect them. The
//! objects come from a watch-backed mirror of the cluster (`watch.rs`); the
//! tree and the graph are built from one node set, so they can never
//! disagree about what exists.

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::sync::Arc;
use std::time::Duration;

use async_trait::async_trait;
use k8s_openapi::api::apps::v1::{DaemonSet, Deployment, ReplicaSet, StatefulSet};
use k8s_openapi::api::autoscaling::v2::HorizontalPodAutoscaler;
use k8s_openapi::api::batch::v1::{CronJob, Job};
use k8s_openapi::api::core::v1::{
    ConfigMap, Container, ContainerStatus, PersistentVolumeClaim, Pod, Secret, Service,
    ServiceAccount, ServicePort,
};
use k8s_openapi::api::networking::v1::{Ingress, NetworkPolicy};
use k8s_openapi::apimachinery::pkg::apis::meta::v1::{LabelSelector, ObjectMeta, OwnerReference};
use k8s_openapi::apimachinery::pkg::util::intstr::IntOrString;
use kube::api::PartialObjectMeta;
use tokio::sync::Mutex;

use super::connection::{self, ConnectTarget};
use super::watch::ClusterWatch;
use super::{IKubeApi, exec, logs, object_detail};
use crate::error::{AppError, AppResult};
use crate::models::dto::{
    ExecEventDto, KubeApplyRequest, KubeContainerDto, KubeDetailDto, KubeEdgeDto, KubeEdgeFamily,
    KubeExecStartRequest, KubeLogEventDto, KubeLogsRequest, KubeNodeDto, KubeObjectActionRequest,
    KubeObjectDetailDto, KubeObjectRequest, KubeSnapshotDto, KubeSnapshotRequest,
};
use crate::repositories::{
    IKubeExecSessionRepository, IKubeconfigRepository, IStreamRegistry, IWslDistroRepository,
};
use crate::services::infrastructure::{IEventPublisher, IEventSink};

/// How long the first snapshot of a watch waits for the initial lists.
const READY_TIMEOUT: Duration = Duration::from_secs(15);
/// Upper bound for one snapshot request, connect included.
const SNAPSHOT_TIMEOUT: Duration = Duration::from_secs(25);
/// A watch nobody has asked for in this long is stopped. The page polls
/// while visible, so this only fires once it is closed or hidden.
const IDLE_TIMEOUT: Duration = Duration::from_secs(5 * 60);
const IDLE_CHECK: Duration = Duration::from_secs(60);

#[derive(bon::Builder)]
pub struct KubeApi {
    kubeconfigs: Arc<dyn IKubeconfigRepository>,
    distros: Arc<dyn IWslDistroRepository>,
    publisher: Arc<dyn IEventPublisher>,
    streams: Arc<dyn IStreamRegistry>,
    exec_sessions: Arc<dyn IKubeExecSessionRepository>,
    /// The one cluster being mirrored. Switching clusters replaces it.
    #[builder(skip)]
    active: Arc<Mutex<Option<Arc<ClusterWatch>>>>,
}

#[async_trait]
impl IKubeApi for KubeApi {
    async fn snapshot(&self, request: &KubeSnapshotRequest) -> AppResult<KubeSnapshotDto> {
        // A stopped cluster can stall the kubeconfig read (WSL share), an
        // auth plugin or the TCP connect; never leave the page waiting.
        tokio::time::timeout(SNAPSHOT_TIMEOUT, self.read_snapshot(request))
            .await
            .unwrap_or_else(|_| {
                Err(AppError::Message(
                    "The cluster API server is not reachable (timed out).".to_string(),
                ))
            })
    }

    async fn object_detail(&self, request: &KubeObjectRequest) -> AppResult<KubeObjectDetailDto> {
        tokio::time::timeout(SNAPSHOT_TIMEOUT, async {
            let client = self
                .connect_client(
                    &request.endpoint,
                    request.context.as_deref(),
                    request.distro.as_deref(),
                    false,
                )
                .await?;
            object_detail::fetch_object_detail(client, request).await
        })
        .await
        .unwrap_or_else(|_| {
            Err(AppError::Message(
                "Timed out reading Kubernetes object detail.".to_string(),
            ))
        })
    }

    async fn object_action(&self, request: &KubeObjectActionRequest) -> AppResult<String> {
        tokio::time::timeout(SNAPSHOT_TIMEOUT, async {
            let client = self
                .connect_client(
                    &request.endpoint,
                    request.context.as_deref(),
                    request.distro.as_deref(),
                    false,
                )
                .await?;
            object_detail::run_object_action(client, request).await
        })
        .await
        .unwrap_or_else(|_| {
            Err(AppError::Message(
                "Timed out executing Kubernetes object action.".to_string(),
            ))
        })
    }

    async fn apply_object(&self, request: &KubeApplyRequest) -> AppResult<serde_json::Value> {
        tokio::time::timeout(SNAPSHOT_TIMEOUT, async {
            let client = self
                .connect_client(
                    &request.endpoint,
                    request.context.as_deref(),
                    request.distro.as_deref(),
                    false,
                )
                .await?;
            object_detail::apply_object(client, request).await
        })
        .await
        .unwrap_or_else(|_| {
            Err(AppError::Message(
                "Timed out applying Kubernetes manifest.".to_string(),
            ))
        })
    }

    async fn stream_logs(
        &self,
        request: KubeLogsRequest,
        stream_id: String,
        sink: Arc<dyn IEventSink<KubeLogEventDto>>,
    ) -> AppResult<()> {
        let client = self
            .connect_client(
                &request.endpoint,
                request.context.as_deref(),
                request.distro.as_deref(),
                true,
            )
            .await?;
        logs::stream_logs(client, request, stream_id, self.streams.clone(), sink).await
    }

    async fn exec_start(
        &self,
        request: KubeExecStartRequest,
        stream_id: String,
        sink: Arc<dyn IEventSink<ExecEventDto>>,
    ) -> AppResult<()> {
        let client = self
            .connect_client(
                &request.endpoint,
                request.context.as_deref(),
                request.distro.as_deref(),
                true,
            )
            .await?;
        exec::start_exec(
            client,
            request,
            stream_id,
            self.streams.clone(),
            self.exec_sessions.clone(),
            sink,
        )
        .await
    }

    fn exec_input(&self, stream_id: &str, data: &str) -> AppResult<()> {
        exec::write_input(&self.exec_sessions, stream_id, data)
    }

    fn exec_resize(&self, stream_id: &str, cols: u16, rows: u16) -> AppResult<()> {
        exec::resize_tty(&self.exec_sessions, stream_id, cols, rows)
    }
}

impl KubeApi {
    async fn connect_client(
        &self,
        endpoint: &str,
        context: Option<&str>,
        distro: Option<&str>,
        watch: bool,
    ) -> AppResult<kube::Client> {
        connection::connect(
            &self.kubeconfigs,
            &self.distros,
            ConnectTarget {
                endpoint,
                context,
                distro,
                watch,
            },
        )
        .await
        .map_err(AppError::Message)
    }
    async fn read_snapshot(&self, request: &KubeSnapshotRequest) -> AppResult<KubeSnapshotDto> {
        let watch = self.watch_for(request).await?;
        watch.touch();
        // The first snapshot waits for the initial lists; later ones answer
        // from whatever is in the stores right now.
        let wait = if watch.is_primed() {
            Duration::ZERO
        } else {
            READY_TIMEOUT
        };
        let ready = watch.stores.ready_families(wait).await;
        let errors = watch
            .errors
            .lock()
            .unwrap_or_else(|err| err.into_inner())
            .clone();
        // Nothing ever listed, or every watch is now failing (the cluster was
        // stopped after priming): the server is unreachable. Drop the watch
        // so the next attempt reconnects from scratch.
        if ready.is_empty() || ready.iter().all(|label| errors.contains_key(label)) {
            self.forget(&watch.key).await;
            let reason = errors.values().next().cloned().unwrap_or_default();
            return Err(AppError::Message(format!(
                "The cluster API server is not reachable. {reason}"
            )));
        }
        watch.mark_primed();
        let objects = watch
            .stores
            .objects(request.namespaces.as_deref(), &ready, &errors);
        Ok(build_snapshot(objects))
    }

    /// The watch for this target, starting it (and stopping any other) when
    /// needed.
    async fn watch_for(&self, request: &KubeSnapshotRequest) -> AppResult<Arc<ClusterWatch>> {
        let key = format!(
            "{}\n{}\n{}",
            request.endpoint,
            request.context.as_deref().unwrap_or_default(),
            request.distro.as_deref().unwrap_or_default()
        );
        let mut active = self.active.lock().await;
        if let Some(watch) = active.as_ref().filter(|watch| watch.key == key) {
            return Ok(watch.clone());
        }
        // Stop the previous cluster's watches before opening new ones.
        *active = None;
        let client = connection::connect(
            &self.kubeconfigs,
            &self.distros,
            ConnectTarget {
                endpoint: &request.endpoint,
                context: request.context.as_deref(),
                distro: request.distro.as_deref(),
                watch: true,
            },
        )
        .await
        .map_err(AppError::Message)?;
        let watch = Arc::new(ClusterWatch::start(
            key.clone(),
            client,
            self.publisher.clone(),
        ));
        *active = Some(watch.clone());
        self.spawn_idle_stop(key);
        Ok(watch)
    }

    async fn forget(&self, key: &str) {
        let mut active = self.active.lock().await;
        if active.as_ref().is_some_and(|watch| watch.key == key) {
            *active = None;
        }
    }

    /// Stops the watch for `key` once nobody has asked for it in a while.
    /// Ends on its own when the watch is replaced.
    fn spawn_idle_stop(&self, key: String) {
        let active = self.active.clone();
        tokio::spawn(async move {
            loop {
                tokio::time::sleep(IDLE_CHECK).await;
                let mut slot = active.lock().await;
                match slot.as_ref() {
                    Some(watch) if watch.key == key => {
                        if watch.idle_for() >= IDLE_TIMEOUT {
                            *slot = None;
                            return;
                        }
                    }
                    _ => return,
                }
            }
        });
    }
}

/// Every object the workspace renders, from one source (paged lists or a
/// watch cache). The graph builder only sees this, never the source.
#[derive(Default)]
pub(super) struct ClusterObjects {
    /// Every namespace name in the cluster, even when the objects are scoped
    /// to one namespace, so the picker can still offer the rest.
    pub namespaces: Vec<String>,
    pub pods: Vec<Pod>,
    pub services: Vec<Service>,
    pub config_maps: Vec<ConfigMap>,
    /// Metadata only: Secret values never leave the cluster.
    pub secrets: Vec<PartialObjectMeta<Secret>>,
    pub pvcs: Vec<PersistentVolumeClaim>,
    pub service_accounts: Vec<ServiceAccount>,
    pub deployments: Vec<Deployment>,
    pub stateful_sets: Vec<StatefulSet>,
    pub daemon_sets: Vec<DaemonSet>,
    pub jobs: Vec<Job>,
    pub cron_jobs: Vec<CronJob>,
    pub replica_sets: Vec<ReplicaSet>,
    pub ingresses: Vec<Ingress>,
    pub hpas: Vec<HorizontalPodAutoscaler>,
    pub network_policies: Vec<NetworkPolicy>,
    /// Resource types that could not be read, as user-facing text.
    pub warnings: Vec<String>,
}

/// Resolves ownership and references over one object set, so the tree and
/// the graph are two projections of the same nodes.
pub(super) fn build_snapshot(objects: ClusterObjects) -> KubeSnapshotDto {
    let ClusterObjects {
        namespaces,
        pods,
        services,
        config_maps,
        secrets,
        pvcs,
        service_accounts,
        deployments,
        stateful_sets,
        daemon_sets,
        jobs,
        cron_jobs,
        replica_sets,
        ingresses,
        hpas,
        network_policies,
        warnings,
    } = objects;

    let mut nodes = Vec::new();
    for ingress in &ingresses {
        nodes.push(ingress_node(ingress));
    }
    for service in &services {
        nodes.push(service_node(service, &pods));
    }
    for deployment in &deployments {
        nodes.push(deployment_node(deployment));
    }
    for stateful_set in &stateful_sets {
        nodes.push(stateful_set_node(stateful_set));
    }
    for daemon_set in &daemon_sets {
        nodes.push(daemon_set_node(daemon_set));
    }
    for job in &jobs {
        nodes.push(job_node(job));
    }
    for cron_job in &cron_jobs {
        nodes.push(cron_job_node(cron_job));
    }
    // A ReplicaSet nothing controls is a real workload; one a Deployment
    // controls is collapsed into that Deployment below.
    for replica_set in &replica_sets {
        if controller_owner(replica_set.metadata.owner_references.as_ref()).is_none() {
            nodes.push(replica_set_node(replica_set));
        }
    }
    for pod in &pods {
        nodes.push(pod_node(pod));
    }
    for config_map in &config_maps {
        // Kubernetes injects this ConfigMap into every namespace; it is not
        // something the user created or wired up.
        if meta_name(&config_map.metadata) == "kube-root-ca.crt" {
            continue;
        }
        nodes.push(config_map_node(config_map));
    }
    for secret in &secrets {
        nodes.push(secret_node(secret));
    }
    for pvc in &pvcs {
        nodes.push(pvc_node(pvc));
    }
    for account in &service_accounts {
        // The default ServiceAccount exists in every namespace and is used
        // implicitly when a Pod names none; it adds noise, not insight.
        if meta_name(&account.metadata) == "default" {
            continue;
        }
        nodes.push(service_account_node(account));
    }
    for hpa in &hpas {
        nodes.push(hpa_node(hpa));
    }
    for policy in &network_policies {
        nodes.push(network_policy_node(policy));
    }
    nodes.retain(|node| !node.name.is_empty());
    nodes.sort_by(|a, b| {
        (&a.namespace, kind_rank(&a.kind), &a.name).cmp(&(
            &b.namespace,
            kind_rank(&b.kind),
            &b.name,
        ))
    });

    let ids: HashMap<(String, String, String), String> = nodes
        .iter()
        .map(|node| {
            (
                (node.kind.clone(), node.namespace.clone(), node.name.clone()),
                node.id.clone(),
            )
        })
        .collect();
    let id = |kind: &str, namespace: &str, name: &str| {
        ids.get(&(kind.to_string(), namespace.to_string(), name.to_string()))
            .cloned()
    };

    let mut edges = Vec::new();
    let mut seen = BTreeSet::new();

    // Ownership: Pods point at their controller. A Deployment owns the Pod
    // through a ReplicaSet whose name is not rendered, so collapse that hop.
    let replica_set_owner: HashMap<(String, String), (String, String)> = replica_sets
        .iter()
        .filter_map(|replica_set| {
            let meta = &replica_set.metadata;
            let owner = controller_owner(meta.owner_references.as_ref())?;
            Some((
                (meta_namespace(meta), meta_name(meta)),
                (owner.kind.clone(), owner.name.clone()),
            ))
        })
        .collect();
    for pod in &pods {
        let meta = &pod.metadata;
        let Some(owner) = controller_owner(meta.owner_references.as_ref()) else {
            continue;
        };
        let namespace = meta_namespace(meta);
        let (owner_kind, owner_name, mechanism) = if owner.kind == "ReplicaSet" {
            match replica_set_owner.get(&(namespace.clone(), owner.name.clone())) {
                Some((kind, name)) => (kind.clone(), name.clone(), "via ReplicaSet"),
                // No controller above the ReplicaSet: it is rendered as its
                // own workload. (A denied ReplicaSet list leaves the Pod
                // unowned in the snapshot.)
                None => (
                    "ReplicaSet".to_string(),
                    owner.name.clone(),
                    "ownerReference",
                ),
            }
        } else {
            (owner.kind.clone(), owner.name.clone(), "ownerReference")
        };
        let from = id(&owner_kind, &namespace, &owner_name);
        let to = id("Pod", &namespace, &meta_name(meta));
        if let (Some(from), Some(to)) = (from, to) {
            push_edge(
                &mut edges,
                &mut seen,
                from,
                to,
                KubeEdgeFamily::Own,
                mechanism,
            );
        }
    }

    for job in &jobs {
        let meta = &job.metadata;
        let Some(owner) = controller_owner(meta.owner_references.as_ref()) else {
            continue;
        };
        let namespace = meta_namespace(meta);
        let from = id(&owner.kind, &namespace, &owner.name);
        let to = id("Job", &namespace, &meta_name(meta));
        if let (Some(from), Some(to)) = (from, to) {
            push_edge(
                &mut edges,
                &mut seen,
                from,
                to,
                KubeEdgeFamily::Own,
                "ownerReference",
            );
        }
    }

    for ingress in &ingresses {
        let namespace = meta_namespace(&ingress.metadata);
        for service in ingress_backends(ingress) {
            if let Some(to) = id("Service", &namespace, &service) {
                push_edge(
                    &mut edges,
                    &mut seen,
                    ingress_node_id(ingress),
                    to,
                    KubeEdgeFamily::Target,
                    "backend service",
                );
            }
        }
    }

    for service in &services {
        let namespace = meta_namespace(&service.metadata);
        let selector = service
            .spec
            .as_ref()
            .and_then(|spec| spec.selector.clone())
            .unwrap_or_default();
        if selector.is_empty() {
            continue;
        }
        for pod in target_pods(&pods, &namespace, &selector) {
            if let Some(to) = id("Pod", &namespace, &meta_name(&pod.metadata)) {
                push_edge(
                    &mut edges,
                    &mut seen,
                    service_node_id(service),
                    to,
                    KubeEdgeFamily::Target,
                    "label selector",
                );
            }
        }
    }

    for hpa in &hpas {
        let namespace = meta_namespace(&hpa.metadata);
        let target = &hpa.spec.scale_target_ref;
        if let Some(to) = id(&target.kind, &namespace, &target.name) {
            push_edge(
                &mut edges,
                &mut seen,
                hpa_node_id(hpa),
                to,
                KubeEdgeFamily::Target,
                "scaleTargetRef",
            );
        }
    }

    for policy in &network_policies {
        let namespace = meta_namespace(&policy.metadata);
        let selector = policy
            .spec
            .as_ref()
            .and_then(|spec| spec.pod_selector.clone())
            .unwrap_or_default();
        for pod in &pods {
            if meta_namespace(&pod.metadata) != namespace {
                continue;
            }
            if !label_selector_matches(&meta_labels(&pod.metadata), &selector) {
                continue;
            }
            if let Some(to) = id("Pod", &namespace, &meta_name(&pod.metadata)) {
                push_edge(
                    &mut edges,
                    &mut seen,
                    network_policy_node_id(policy),
                    to,
                    KubeEdgeFamily::Target,
                    "podSelector",
                );
            }
        }
    }

    for pod in &pods {
        let namespace = meta_namespace(&pod.metadata);
        let Some(spec) = pod.spec.as_ref() else {
            continue;
        };
        let from = pod_node_id(pod);
        let mut pod_refs: Vec<(&'static str, String, &'static str)> = Vec::new();
        if let Some(account) = spec.service_account_name.as_deref()
            && account != "default"
        {
            pod_refs.push(("ServiceAccount", account.to_string(), "serviceAccountName"));
        }
        for volume in &spec.volumes.clone().unwrap_or_default() {
            if let Some(source) = volume.config_map.as_ref()
                && !source.name.is_empty()
            {
                pod_refs.push(("ConfigMap", source.name.clone(), "volume mount"));
            }
            if let Some(source) = volume.secret.as_ref()
                && let Some(name) = source.secret_name.as_deref()
            {
                pod_refs.push(("Secret", name.to_string(), "volume mount"));
            }
            if let Some(source) = volume.persistent_volume_claim.as_ref() {
                pod_refs.push(("PVC", source.claim_name.clone(), "volume mount"));
            }
            for projection in volume
                .projected
                .as_ref()
                .and_then(|projected| projected.sources.clone())
                .unwrap_or_default()
            {
                if let Some(source) = projection.config_map.as_ref()
                    && !source.name.is_empty()
                {
                    pod_refs.push(("ConfigMap", source.name.clone(), "projected volume"));
                }
                if let Some(source) = projection.secret.as_ref() {
                    pod_refs.push(("Secret", source.name.clone(), "projected volume"));
                }
            }
        }
        for container in &spec.containers {
            container_use_refs(container, &mut pod_refs);
        }
        if let Some(init_containers) = spec.init_containers.as_ref() {
            for container in init_containers {
                container_use_refs(container, &mut pod_refs);
            }
        }
        for (kind, name, mechanism) in pod_refs {
            if let Some(to) = id(kind, &namespace, &name) {
                push_edge(
                    &mut edges,
                    &mut seen,
                    from.clone(),
                    to,
                    KubeEdgeFamily::Use,
                    mechanism,
                );
            }
        }
    }

    let mut namespaces = namespaces
        .into_iter()
        .filter(|name| !name.is_empty())
        .chain(nodes.iter().map(|node| node.namespace.clone()))
        .collect::<Vec<_>>();
    namespaces.sort();
    namespaces.dedup();

    KubeSnapshotDto {
        namespaces,
        nodes,
        edges,
        warnings,
    }
}

fn meta_name(meta: &ObjectMeta) -> String {
    meta.name.clone().unwrap_or_default()
}

fn meta_namespace(meta: &ObjectMeta) -> String {
    meta.namespace.clone().unwrap_or_default()
}

fn meta_labels(meta: &ObjectMeta) -> BTreeMap<String, String> {
    meta.labels.clone().unwrap_or_default()
}

fn created_at(meta: &ObjectMeta) -> Option<String> {
    meta.creation_timestamp
        .as_ref()
        .map(|time| time.0.to_string())
}

fn controller_owner(references: Option<&Vec<OwnerReference>>) -> Option<&OwnerReference> {
    references.and_then(|list| {
        list.iter()
            .find(|reference| reference.controller.unwrap_or(false))
    })
}

fn node_id(kind: &str, namespace: &str, name: &str) -> String {
    format!("{kind}/{namespace}/{name}")
}

fn ingress_node_id(ingress: &Ingress) -> String {
    node_id(
        "Ingress",
        &meta_namespace(&ingress.metadata),
        &meta_name(&ingress.metadata),
    )
}

fn service_node_id(service: &Service) -> String {
    node_id(
        "Service",
        &meta_namespace(&service.metadata),
        &meta_name(&service.metadata),
    )
}

fn pod_node_id(pod: &Pod) -> String {
    node_id(
        "Pod",
        &meta_namespace(&pod.metadata),
        &meta_name(&pod.metadata),
    )
}

fn hpa_node_id(hpa: &HorizontalPodAutoscaler) -> String {
    node_id(
        "HPA",
        &meta_namespace(&hpa.metadata),
        &meta_name(&hpa.metadata),
    )
}

fn network_policy_node_id(policy: &NetworkPolicy) -> String {
    node_id(
        "NetworkPolicy",
        &meta_namespace(&policy.metadata),
        &meta_name(&policy.metadata),
    )
}

/// Rank kinds in the order the tree reads them: entry, routing, control,
/// runtime, dependency. Namespaces come from the backend but are not nodes.
fn kind_rank(kind: &str) -> u8 {
    match kind {
        "Ingress" => 0,
        "Service" => 1,
        "Deployment" | "StatefulSet" | "DaemonSet" | "ReplicaSet" | "CronJob" | "Job" => 2,
        "HPA" => 3,
        "Pod" => 4,
        "ConfigMap" | "Secret" | "PVC" | "ServiceAccount" | "NetworkPolicy" => 5,
        _ => 9,
    }
}

fn push_edge(
    edges: &mut Vec<KubeEdgeDto>,
    seen: &mut BTreeSet<String>,
    from: String,
    to: String,
    family: KubeEdgeFamily,
    mechanism: &str,
) {
    let key = format!("{from}->{to}:{family:?}");
    if !seen.insert(key) {
        return;
    }
    edges.push(KubeEdgeDto {
        from,
        to,
        family,
        mechanism: mechanism.to_string(),
    });
}

fn detail(label: &str, value: impl Into<String>) -> KubeDetailDto {
    KubeDetailDto {
        label: label.to_string(),
        value: value.into(),
        mono: false,
    }
}

fn mono_detail(label: &str, value: impl Into<String>) -> KubeDetailDto {
    KubeDetailDto {
        label: label.to_string(),
        value: value.into(),
        mono: true,
    }
}

fn format_selector(map: &BTreeMap<String, String>) -> String {
    if map.is_empty() {
        return "—".to_string();
    }
    map.iter()
        .map(|(key, value)| format!("{key}={value}"))
        .collect::<Vec<_>>()
        .join(", ")
}

fn label_selector_text(selector: &LabelSelector) -> String {
    let mut parts = selector
        .match_labels
        .clone()
        .unwrap_or_default()
        .iter()
        .map(|(key, value)| format!("{key}={value}"))
        .collect::<Vec<_>>();
    for expression in selector.match_expressions.clone().unwrap_or_default() {
        let values = expression.values.unwrap_or_default();
        let value = match expression.operator.as_str() {
            "In" => values.join(","),
            "NotIn" => format!("!{}", values.join(",")),
            "Exists" => "".to_string(),
            "DoesNotExist" => "!".to_string(),
            _ => values.join(","),
        };
        parts.push(format!(
            "{} {}{}",
            expression.key, expression.operator, value
        ));
    }
    if parts.is_empty() {
        "all pods".to_string()
    } else {
        parts.join(", ")
    }
}

fn selector_matches(
    labels: &BTreeMap<String, String>,
    selector: &BTreeMap<String, String>,
) -> bool {
    !selector.is_empty()
        && selector
            .iter()
            .all(|(key, value)| labels.get(key) == Some(value))
}

fn label_selector_matches(labels: &BTreeMap<String, String>, selector: &LabelSelector) -> bool {
    let match_labels = selector.match_labels.clone().unwrap_or_default();
    if !match_labels
        .iter()
        .all(|(key, value)| labels.get(key) == Some(value))
    {
        return false;
    }
    for expression in selector.match_expressions.clone().unwrap_or_default() {
        let values = expression.values.unwrap_or_default();
        let matched = match expression.operator.as_str() {
            "In" => values
                .iter()
                .any(|value| labels.get(&expression.key) == Some(value)),
            "NotIn" => !values
                .iter()
                .any(|value| labels.get(&expression.key) == Some(value)),
            "Exists" => labels.contains_key(&expression.key),
            "DoesNotExist" => !labels.contains_key(&expression.key),
            // An operator this code does not know selects nothing rather
            // than everything.
            _ => false,
        };
        if !matched {
            return false;
        }
    }
    true
}

fn target_pods<'a>(
    pods: &'a [Pod],
    namespace: &str,
    selector: &BTreeMap<String, String>,
) -> Vec<&'a Pod> {
    pods.iter()
        .filter(|pod| {
            meta_namespace(&pod.metadata) == namespace
                && selector_matches(&meta_labels(&pod.metadata), selector)
        })
        .collect()
}

fn pod_is_ready(pod: &Pod) -> bool {
    pod.status
        .as_ref()
        .and_then(|status| status.container_statuses.as_ref())
        .is_some_and(|statuses| !statuses.is_empty() && statuses.iter().all(|status| status.ready))
}

fn first_image(containers: &[Container]) -> String {
    containers
        .first()
        .and_then(|container| container.image.clone())
        .unwrap_or_default()
}

fn container_state(status: Option<&ContainerStatus>) -> String {
    let Some(state) = status.and_then(|status| status.state.as_ref()) else {
        return "Waiting".to_string();
    };
    if state.running.is_some() {
        "Running".to_string()
    } else if let Some(terminated) = state.terminated.as_ref() {
        if terminated.exit_code == 0 {
            "Succeeded".to_string()
        } else {
            "Terminated".to_string()
        }
    } else {
        "Waiting".to_string()
    }
}

fn pod_containers(pod: &Pod) -> Vec<KubeContainerDto> {
    let statuses: HashMap<&str, &ContainerStatus> = pod
        .status
        .as_ref()
        .and_then(|status| status.container_statuses.as_ref())
        .map(|list| {
            list.iter()
                .map(|status| (status.name.as_str(), status))
                .collect()
        })
        .unwrap_or_default();
    pod.spec
        .as_ref()
        .map(|spec| {
            spec.containers
                .iter()
                .map(|container| {
                    let status = statuses.get(container.name.as_str()).copied();
                    KubeContainerDto {
                        name: container.name.clone(),
                        image: status
                            .map(|status| status.image.clone())
                            .or_else(|| container.image.clone())
                            .unwrap_or_default(),
                        ready: status.is_some_and(|status| status.ready),
                        restarts: status.map(|status| status.restart_count).unwrap_or(0),
                        last_restart_at: status
                            .and_then(|status| status.last_state.as_ref())
                            .and_then(|state| state.terminated.as_ref())
                            .and_then(|terminated| terminated.finished_at.as_ref())
                            .map(|time| time.0.to_string()),
                        state: container_state(status),
                    }
                })
                .collect()
        })
        .unwrap_or_default()
}

fn service_ports(ports: &[ServicePort]) -> String {
    ports
        .iter()
        .map(|port| match &port.target_port {
            Some(IntOrString::Int(target)) if *target != port.port => {
                format!("{} → {}", port.port, target)
            }
            Some(IntOrString::String(target)) => format!("{} → {}", port.port, target),
            _ => format!("{}", port.port),
        })
        .collect::<Vec<_>>()
        .join(", ")
}

fn ingress_port(port: Option<&k8s_openapi::api::networking::v1::ServiceBackendPort>) -> String {
    match port {
        Some(port) => port
            .number
            .map(|number| number.to_string())
            .or_else(|| port.name.clone())
            .unwrap_or_default(),
        None => String::new(),
    }
}

fn ingress_backends(ingress: &Ingress) -> Vec<String> {
    let Some(spec) = ingress.spec.as_ref() else {
        return Vec::new();
    };
    let mut backends = Vec::new();
    if let Some(service) = spec
        .default_backend
        .as_ref()
        .and_then(|backend| backend.service.as_ref())
    {
        backends.push(service.name.clone());
    }
    for rule in spec.rules.clone().unwrap_or_default() {
        for path in rule
            .http
            .as_ref()
            .map(|http| http.paths.clone())
            .unwrap_or_default()
        {
            if let Some(service) = path.backend.service.as_ref() {
                backends.push(service.name.clone());
            }
        }
    }
    backends.sort();
    backends.dedup();
    backends
}

fn first_backend(ingress: &Ingress) -> String {
    let Some(spec) = ingress.spec.as_ref() else {
        return "—".to_string();
    };
    if let Some(service) = spec
        .default_backend
        .as_ref()
        .and_then(|backend| backend.service.as_ref())
    {
        return format!("{}:{}", service.name, ingress_port(service.port.as_ref()));
    }
    for rule in spec.rules.clone().unwrap_or_default() {
        for path in rule
            .http
            .as_ref()
            .map(|http| http.paths.clone())
            .unwrap_or_default()
        {
            if let Some(service) = path.backend.service.as_ref() {
                return format!("{}:{}", service.name, ingress_port(service.port.as_ref()));
            }
        }
    }
    "—".to_string()
}

fn ingress_host(ingress: &Ingress) -> String {
    ingress
        .spec
        .as_ref()
        .and_then(|spec| spec.rules.clone())
        .and_then(|rules| rules.first().and_then(|rule| rule.host.clone()))
        .unwrap_or_else(|| "—".to_string())
}

fn ingress_node(ingress: &Ingress) -> KubeNodeDto {
    let meta = &ingress.metadata;
    let class = ingress
        .spec
        .as_ref()
        .and_then(|spec| spec.ingress_class_name.clone())
        .or_else(|| {
            meta.annotations
                .as_ref()
                .and_then(|annotations| annotations.get("kubernetes.io/ingress.class").cloned())
        })
        .unwrap_or_else(|| "—".to_string());
    let host = ingress_host(ingress);
    KubeNodeDto {
        id: ingress_node_id(ingress),
        namespace: meta_namespace(meta),
        kind: "Ingress".to_string(),
        name: meta_name(meta),
        created_at: created_at(meta),
        state: None,
        ready: None,
        desired: None,
        restarts: None,
        node: None,
        subtitle: Some(format!("{class} · {host}")),
        details: vec![
            detail("Class", class),
            mono_detail("Host", host),
            mono_detail("Backend", first_backend(ingress)),
        ],
        containers: Vec::new(),
    }
}

fn service_node(service: &Service, pods: &[Pod]) -> KubeNodeDto {
    let meta = &service.metadata;
    let namespace = meta_namespace(meta);
    let spec = service.spec.as_ref();
    let type_ = spec
        .and_then(|spec| spec.type_.clone())
        .unwrap_or_else(|| "ClusterIP".to_string());
    let cluster_ip = spec
        .and_then(|spec| spec.cluster_ip.clone())
        .unwrap_or_else(|| "—".to_string());
    let headless = cluster_ip == "None";
    let ports = spec
        .and_then(|spec| spec.ports.as_ref())
        .map(|ports| service_ports(ports))
        .unwrap_or_else(|| "—".to_string());
    let selector = spec
        .and_then(|spec| spec.selector.clone())
        .unwrap_or_default();
    let targeted = target_pods(pods, &namespace, &selector);
    let ready = targeted.iter().filter(|pod| pod_is_ready(pod)).count();
    let total = targeted.len();
    KubeNodeDto {
        id: service_node_id(service),
        namespace,
        kind: "Service".to_string(),
        name: meta_name(meta),
        created_at: created_at(meta),
        state: None,
        ready: None,
        desired: None,
        restarts: None,
        node: None,
        subtitle: Some(if headless {
            "Headless · None".to_string()
        } else {
            format!("{type_} · {cluster_ip}")
        }),
        details: vec![
            detail(
                "Type",
                if headless {
                    "ClusterIP (headless)"
                } else {
                    &type_
                },
            ),
            mono_detail("Cluster IP", cluster_ip),
            detail("Ports", ports),
            mono_detail("Selector", format_selector(&selector)),
            detail("Endpoints", format!("{ready}/{total}")),
        ],
        containers: Vec::new(),
    }
}

fn workload_details(
    ready: i32,
    desired: i32,
    strategy: String,
    selector: String,
    image: String,
) -> Vec<KubeDetailDto> {
    vec![
        detail("Ready", format!("{ready}/{desired}")),
        detail("Strategy", strategy),
        mono_detail("Selector", selector),
        mono_detail("Image", image),
    ]
}

fn deployment_node(deployment: &Deployment) -> KubeNodeDto {
    let meta = &deployment.metadata;
    let spec = &deployment.spec;
    let desired = spec.replicas.unwrap_or(1);
    let ready = deployment
        .status
        .as_ref()
        .and_then(|status| status.ready_replicas)
        .unwrap_or(0);
    let strategy = spec
        .strategy
        .as_ref()
        .and_then(|strategy| strategy.type_.clone())
        .unwrap_or_else(|| "RollingUpdate".to_string());
    let selector = spec.selector.match_labels.clone().unwrap_or_default();
    let image = spec
        .template
        .spec
        .as_ref()
        .map(|pod| first_image(&pod.containers))
        .unwrap_or_default();
    KubeNodeDto {
        id: node_id("Deployment", &meta_namespace(meta), &meta_name(meta)),
        namespace: meta_namespace(meta),
        kind: "Deployment".to_string(),
        name: meta_name(meta),
        created_at: created_at(meta),
        state: None,
        ready: Some(ready),
        desired: Some(desired),
        restarts: None,
        node: None,
        subtitle: Some(format!("Deployment · {ready}/{desired} ready")),
        details: workload_details(ready, desired, strategy, format_selector(&selector), image),
        containers: Vec::new(),
    }
}

fn stateful_set_node(stateful_set: &StatefulSet) -> KubeNodeDto {
    let meta = &stateful_set.metadata;
    let spec = &stateful_set.spec;
    let desired = spec.replicas.unwrap_or(1);
    let ready = stateful_set
        .status
        .as_ref()
        .and_then(|status| status.ready_replicas)
        .unwrap_or(0);
    let strategy = spec
        .update_strategy
        .as_ref()
        .and_then(|strategy| strategy.type_.clone())
        .unwrap_or_else(|| "RollingUpdate".to_string());
    let selector = spec.selector.match_labels.clone().unwrap_or_default();
    let image = spec
        .template
        .spec
        .as_ref()
        .map(|pod| first_image(&pod.containers))
        .unwrap_or_default();
    KubeNodeDto {
        id: node_id("StatefulSet", &meta_namespace(meta), &meta_name(meta)),
        namespace: meta_namespace(meta),
        kind: "StatefulSet".to_string(),
        name: meta_name(meta),
        created_at: created_at(meta),
        state: None,
        ready: Some(ready),
        desired: Some(desired),
        restarts: None,
        node: None,
        subtitle: Some(format!("StatefulSet · {ready}/{desired} ready")),
        details: workload_details(ready, desired, strategy, format_selector(&selector), image),
        containers: Vec::new(),
    }
}

fn daemon_set_node(daemon_set: &DaemonSet) -> KubeNodeDto {
    let meta = &daemon_set.metadata;
    let spec = &daemon_set.spec;
    let desired = daemon_set
        .status
        .as_ref()
        .map(|status| status.desired_number_scheduled)
        .unwrap_or(0);
    let ready = daemon_set
        .status
        .as_ref()
        .map(|status| status.number_ready)
        .unwrap_or(0);
    let strategy = spec
        .update_strategy
        .as_ref()
        .and_then(|strategy| strategy.type_.clone())
        .unwrap_or_else(|| "RollingUpdate".to_string());
    let selector = spec.selector.match_labels.clone().unwrap_or_default();
    let image = spec
        .template
        .spec
        .as_ref()
        .map(|pod| first_image(&pod.containers))
        .unwrap_or_default();
    KubeNodeDto {
        id: node_id("DaemonSet", &meta_namespace(meta), &meta_name(meta)),
        namespace: meta_namespace(meta),
        kind: "DaemonSet".to_string(),
        name: meta_name(meta),
        created_at: created_at(meta),
        state: None,
        ready: Some(ready),
        desired: Some(desired),
        restarts: None,
        node: None,
        subtitle: Some(format!("DaemonSet · {ready}/{desired} ready")),
        details: workload_details(ready, desired, strategy, format_selector(&selector), image),
        containers: Vec::new(),
    }
}

fn job_node(job: &Job) -> KubeNodeDto {
    let meta = &job.metadata;
    let spec = job.spec.as_ref();
    let desired = spec.and_then(|spec| spec.completions).unwrap_or(1);
    let ready = job
        .status
        .as_ref()
        .and_then(|status| status.succeeded)
        .unwrap_or(0);
    let strategy = spec
        .and_then(|spec| spec.backoff_limit)
        .map(|limit| format!("BackoffLimit {limit}"))
        .unwrap_or_else(|| "BackoffLimit 6".to_string());
    let selector = spec
        .and_then(|spec| spec.selector.as_ref())
        .and_then(|selector| selector.match_labels.clone())
        .unwrap_or_default();
    let image = spec
        .and_then(|spec| spec.template.spec.as_ref())
        .map(|pod| first_image(&pod.containers))
        .unwrap_or_default();
    KubeNodeDto {
        id: node_id("Job", &meta_namespace(meta), &meta_name(meta)),
        namespace: meta_namespace(meta),
        kind: "Job".to_string(),
        name: meta_name(meta),
        created_at: created_at(meta),
        state: None,
        ready: Some(ready),
        desired: Some(desired),
        restarts: None,
        node: None,
        subtitle: Some(format!("Job · {ready}/{desired} complete")),
        details: workload_details(ready, desired, strategy, format_selector(&selector), image),
        containers: Vec::new(),
    }
}

/// Waiting reasons that mean a container cannot run, as opposed to the
/// ordinary `ContainerCreating`/`PodInitializing` start-up.
const FAILING_WAIT_REASONS: &[&str] = &[
    "CrashLoopBackOff",
    "ImagePullBackOff",
    "ErrImagePull",
    "InvalidImageName",
    "CreateContainerConfigError",
    "CreateContainerError",
    "RunContainerError",
];

/// Why a Pod's containers cannot run: a failing waiting reason, or a
/// container that just exited non-zero (a crash loop sits in that state
/// between back-offs, with the phase still Running).
fn pod_failure_reason(pod: &Pod) -> Option<String> {
    let status = pod.status.as_ref()?;
    status
        .init_container_statuses
        .iter()
        .flatten()
        .chain(status.container_statuses.iter().flatten())
        .find_map(|status| {
            let state = status.state.as_ref()?;
            if let Some(reason) = state
                .waiting
                .as_ref()
                .and_then(|waiting| waiting.reason.as_deref())
                && FAILING_WAIT_REASONS.contains(&reason)
            {
                return Some(reason.to_string());
            }
            let terminated = state.terminated.as_ref()?;
            (terminated.exit_code != 0).then(|| {
                terminated
                    .reason
                    .clone()
                    .unwrap_or_else(|| "Error".to_string())
            })
        })
}

fn replica_set_node(replica_set: &ReplicaSet) -> KubeNodeDto {
    let meta = &replica_set.metadata;
    let spec = &replica_set.spec;
    let desired = spec.replicas.unwrap_or(1);
    let ready = replica_set
        .status
        .as_ref()
        .and_then(|status| status.ready_replicas)
        .unwrap_or(0);
    let selector = spec.selector.match_labels.clone().unwrap_or_default();
    let image = spec
        .template
        .as_ref()
        .and_then(|template| template.spec.as_ref())
        .map(|pod| first_image(&pod.containers))
        .unwrap_or_default();
    KubeNodeDto {
        id: node_id("ReplicaSet", &meta_namespace(meta), &meta_name(meta)),
        namespace: meta_namespace(meta),
        kind: "ReplicaSet".to_string(),
        name: meta_name(meta),
        created_at: created_at(meta),
        state: None,
        ready: Some(ready),
        desired: Some(desired),
        restarts: None,
        node: None,
        subtitle: Some(format!("ReplicaSet · {ready}/{desired} ready")),
        details: workload_details(
            ready,
            desired,
            "—".to_string(),
            format_selector(&selector),
            image,
        ),
        containers: Vec::new(),
    }
}

fn cron_job_node(cron_job: &CronJob) -> KubeNodeDto {
    let meta = &cron_job.metadata;
    let spec = &cron_job.spec;
    let schedule = spec.schedule.clone();
    let suspended = spec.suspend.unwrap_or(false);
    let status = cron_job.status.as_ref();
    let active = status
        .and_then(|status| status.active.as_ref())
        .map_or(0, Vec::len);
    let last = status
        .and_then(|status| status.last_schedule_time.as_ref())
        .map(|time| time.0.to_string())
        .unwrap_or_else(|| "never".to_string());
    KubeNodeDto {
        id: node_id("CronJob", &meta_namespace(meta), &meta_name(meta)),
        namespace: meta_namespace(meta),
        kind: "CronJob".to_string(),
        name: meta_name(meta),
        created_at: created_at(meta),
        state: suspended.then(|| "Suspended".to_string()),
        ready: None,
        desired: None,
        restarts: None,
        node: None,
        subtitle: Some(format!(
            "{schedule}{}",
            if suspended { " · suspended" } else { "" }
        )),
        details: vec![
            mono_detail("Schedule", schedule),
            detail("Suspended", if suspended { "true" } else { "false" }),
            detail("Active jobs", active.to_string()),
            mono_detail("Last scheduled", last),
        ],
        containers: Vec::new(),
    }
}

fn pod_node(pod: &Pod) -> KubeNodeDto {
    let meta = &pod.metadata;
    let containers = pod_containers(pod);
    let ready = containers
        .iter()
        .filter(|container| container.ready)
        .count() as i32;
    let total = containers.len() as i32;
    let restarts: i32 = containers.iter().map(|container| container.restarts).sum();
    let node_name = pod
        .spec
        .as_ref()
        .and_then(|spec| spec.node_name.clone())
        .unwrap_or_else(|| "unscheduled".to_string());
    let phase = pod
        .status
        .as_ref()
        .and_then(|status| status.phase.clone())
        .unwrap_or_else(|| "Unknown".to_string());
    // The phase stays Running through a crash loop; the container state
    // (CrashLoopBackOff, ImagePullBackOff, a non-zero exit) is the real health.
    // A Failed Pod already says so.
    let phase = if phase == "Failed" {
        phase
    } else {
        pod_failure_reason(pod).unwrap_or(phase)
    };
    KubeNodeDto {
        id: pod_node_id(pod),
        namespace: meta_namespace(meta),
        kind: "Pod".to_string(),
        name: meta_name(meta),
        created_at: created_at(meta),
        state: Some(phase.clone()),
        ready: Some(ready),
        desired: Some(total),
        restarts: Some(restarts),
        node: Some(node_name.clone()),
        subtitle: Some(format!("{node_name} · ↻ {restarts}")),
        details: vec![
            detail("State", phase),
            detail("Ready", format!("{ready}/{total}")),
            detail("Restarts", restarts.to_string()),
            mono_detail("Node", node_name),
        ],
        containers,
    }
}

fn config_map_node(config_map: &ConfigMap) -> KubeNodeDto {
    let meta = &config_map.metadata;
    let keys = config_map.data.as_ref().map_or(0, |data| data.len())
        + config_map.binary_data.as_ref().map_or(0, |data| data.len());
    KubeNodeDto {
        id: node_id("ConfigMap", &meta_namespace(meta), &meta_name(meta)),
        namespace: meta_namespace(meta),
        kind: "ConfigMap".to_string(),
        name: meta_name(meta),
        created_at: created_at(meta),
        state: None,
        ready: None,
        desired: None,
        restarts: None,
        node: None,
        subtitle: Some(format!("{keys} key{}", if keys == 1 { "" } else { "s" })),
        details: vec![detail("Keys", keys.to_string())],
        containers: Vec::new(),
    }
}

fn secret_node(secret: &PartialObjectMeta<Secret>) -> KubeNodeDto {
    let meta = &secret.metadata;
    KubeNodeDto {
        id: node_id("Secret", &meta_namespace(meta), &meta_name(meta)),
        namespace: meta_namespace(meta),
        kind: "Secret".to_string(),
        name: meta_name(meta),
        created_at: created_at(meta),
        state: None,
        ready: None,
        desired: None,
        restarts: None,
        node: None,
        subtitle: None,
        details: Vec::new(),
        containers: Vec::new(),
    }
}

fn pvc_node(pvc: &PersistentVolumeClaim) -> KubeNodeDto {
    let meta = &pvc.metadata;
    let spec = pvc.spec.as_ref();
    let capacity = spec
        .and_then(|spec| spec.resources.as_ref())
        .and_then(|resources| resources.requests.as_ref())
        .and_then(|requests| requests.get("storage"))
        .map(|quantity| quantity.0.clone())
        .unwrap_or_else(|| "—".to_string());
    let access = spec
        .and_then(|spec| spec.access_modes.clone())
        .unwrap_or_default()
        .join(", ");
    let storage_class = spec
        .and_then(|spec| spec.storage_class_name.clone())
        .unwrap_or_else(|| "—".to_string());
    let phase = pvc
        .status
        .as_ref()
        .and_then(|status| status.phase.clone())
        .unwrap_or_else(|| "Pending".to_string());
    KubeNodeDto {
        id: node_id("PVC", &meta_namespace(meta), &meta_name(meta)),
        namespace: meta_namespace(meta),
        kind: "PVC".to_string(),
        name: meta_name(meta),
        created_at: created_at(meta),
        state: Some(phase.clone()),
        ready: None,
        desired: None,
        restarts: None,
        node: None,
        subtitle: Some(format!("{capacity} · {phase}")),
        details: vec![
            detail("Capacity", capacity),
            detail("Access", access),
            mono_detail("StorageClass", storage_class),
            detail("Status", phase),
        ],
        containers: Vec::new(),
    }
}

fn service_account_node(account: &ServiceAccount) -> KubeNodeDto {
    let meta = &account.metadata;
    let automount = account.automount_service_account_token.unwrap_or(true);
    KubeNodeDto {
        id: node_id("ServiceAccount", &meta_namespace(meta), &meta_name(meta)),
        namespace: meta_namespace(meta),
        kind: "ServiceAccount".to_string(),
        name: meta_name(meta),
        created_at: created_at(meta),
        state: None,
        ready: None,
        desired: None,
        restarts: None,
        node: None,
        subtitle: Some(if automount {
            "token automount".to_string()
        } else {
            "no automount".to_string()
        }),
        details: vec![detail(
            "Automount",
            if automount { "true" } else { "false" },
        )],
        containers: Vec::new(),
    }
}

fn hpa_node(hpa: &HorizontalPodAutoscaler) -> KubeNodeDto {
    let meta = &hpa.metadata;
    let spec = &hpa.spec;
    let min = spec.min_replicas.unwrap_or(1);
    let max = spec.max_replicas;
    let current = hpa
        .status
        .as_ref()
        .and_then(|status| status.current_replicas)
        .unwrap_or(0);
    let target = format!(
        "{}/{}",
        spec.scale_target_ref.kind, spec.scale_target_ref.name
    );
    let metric = spec
        .metrics
        .as_ref()
        .map(|metrics| {
            metrics
                .iter()
                .map(|metric| {
                    let name = metric
                        .resource
                        .as_ref()
                        .map(|resource| resource.name.clone());
                    match name {
                        Some(name) => format!("{} {}", metric.type_, name),
                        None => metric.type_.clone(),
                    }
                })
                .collect::<Vec<_>>()
                .join(", ")
        })
        .unwrap_or_else(|| "—".to_string());
    KubeNodeDto {
        id: hpa_node_id(hpa),
        namespace: meta_namespace(meta),
        kind: "HPA".to_string(),
        name: meta_name(meta),
        created_at: created_at(meta),
        state: None,
        ready: Some(current),
        desired: Some(max),
        restarts: None,
        node: None,
        subtitle: Some(format!("{min}–{max} · {current} current")),
        details: vec![
            detail("Replicas", format!("{current} ({min}–{max})")),
            mono_detail("Target", target),
            detail("Metric", metric),
        ],
        containers: Vec::new(),
    }
}

fn network_policy_node(policy: &NetworkPolicy) -> KubeNodeDto {
    let meta = &policy.metadata;
    let spec = policy.spec.as_ref();
    let selector = spec
        .and_then(|spec| spec.pod_selector.clone())
        .unwrap_or_default();
    let rules = spec
        .and_then(|spec| spec.ingress.as_ref())
        .map(|rules| {
            format!(
                "ingress {} rule{}",
                rules.len(),
                if rules.len() == 1 { "" } else { "s" }
            )
        })
        .unwrap_or_else(|| "no ingress rules".to_string());
    let types = spec
        .and_then(|spec| spec.policy_types.clone())
        .unwrap_or_default()
        .join(", ");
    KubeNodeDto {
        id: network_policy_node_id(policy),
        namespace: meta_namespace(meta),
        kind: "NetworkPolicy".to_string(),
        name: meta_name(meta),
        created_at: created_at(meta),
        state: None,
        ready: None,
        desired: None,
        restarts: None,
        node: None,
        subtitle: Some(label_selector_text(&selector)),
        details: vec![
            mono_detail("Selects", label_selector_text(&selector)),
            detail("Rules", rules),
            detail("Types", types),
        ],
        containers: Vec::new(),
    }
}

fn container_use_refs(container: &Container, refs: &mut Vec<(&'static str, String, &'static str)>) {
    for source in container.env_from.clone().unwrap_or_default() {
        if let Some(config_map) = source.config_map_ref {
            refs.push(("ConfigMap", config_map.name, "envFrom"));
        }
        if let Some(secret) = source.secret_ref {
            refs.push(("Secret", secret.name, "envFrom"));
        }
    }
    for env in container.env.clone().unwrap_or_default() {
        let Some(value_from) = env.value_from else {
            continue;
        };
        if let Some(config_map) = value_from.config_map_key_ref {
            refs.push(("ConfigMap", config_map.name, "env"));
        }
        if let Some(secret) = value_from.secret_key_ref {
            refs.push(("Secret", secret.name, "env"));
        }
    }
}

/// Backend has no clock-relative text: the UI renders age from
/// `created_at`, so details never go stale between snapshots.
#[cfg(test)]
mod tests {
    use super::*;

    fn labels(pairs: &[(&str, &str)]) -> BTreeMap<String, String> {
        pairs
            .iter()
            .map(|(key, value)| (key.to_string(), value.to_string()))
            .collect()
    }

    fn selector(pairs: &[(&str, &str)]) -> LabelSelector {
        LabelSelector {
            match_labels: Some(labels(pairs)),
            match_expressions: None,
        }
    }

    #[test]
    fn pod_containers_report_when_they_last_restarted() {
        let pod: Pod = serde_json::from_value(serde_json::json!({
            "spec": { "containers": [{ "name": "web" }, { "name": "sidecar" }] },
            "status": { "containerStatuses": [{
                "name": "web",
                "image": "nginx",
                "imageID": "",
                "ready": true,
                "restartCount": 1,
                "lastState": { "terminated": {
                    "exitCode": 255,
                    "finishedAt": "2026-12-22T09:29:50Z"
                } }
            }] }
        }))
        .unwrap();

        let containers = pod_containers(&pod);

        assert_eq!(
            containers[0].last_restart_at.as_deref(),
            Some("2026-12-22T09:29:50Z")
        );
        assert_eq!(containers[1].last_restart_at, None);
    }

    #[test]
    fn service_selectors_require_every_label() {
        let pod = labels(&[("app", "web"), ("tier", "frontend")]);
        assert!(selector_matches(&pod, &labels(&[("app", "web")])));
        assert!(selector_matches(
            &pod,
            &labels(&[("app", "web"), ("tier", "frontend")])
        ));
        assert!(!selector_matches(&pod, &labels(&[("app", "api")])));
        // An empty selector does not select anything (unlike NetworkPolicy).
        assert!(!selector_matches(&pod, &BTreeMap::new()));
    }

    #[test]
    fn label_selectors_honor_expressions_and_empty_selectors() {
        let pod = labels(&[("app", "api"), ("tier", "backend")]);
        assert!(label_selector_matches(&pod, &LabelSelector::default()));
        assert!(label_selector_matches(&pod, &selector(&[("app", "api")])));
        assert!(!label_selector_matches(&pod, &selector(&[("app", "web")])));
        let exists = LabelSelector {
            match_labels: None,
            match_expressions: Some(vec![
                k8s_openapi::apimachinery::pkg::apis::meta::v1::LabelSelectorRequirement {
                    key: "tier".to_string(),
                    operator: "Exists".to_string(),
                    values: None,
                },
            ]),
        };
        assert!(label_selector_matches(&pod, &exists));
    }

    #[test]
    fn crash_looping_pod_reports_its_waiting_reason() {
        let pod: Pod = serde_json::from_value(serde_json::json!({
            "metadata": { "name": "crash", "namespace": "shop" },
            "spec": { "containers": [{ "name": "app" }] },
            "status": { "phase": "Running", "containerStatuses": [{
                "name": "app", "image": "busybox", "imageID": "",
                "ready": false, "restartCount": 4,
                "state": { "waiting": { "reason": "CrashLoopBackOff" } }
            }] }
        }))
        .unwrap();
        assert_eq!(pod_node(&pod).state.as_deref(), Some("CrashLoopBackOff"));

        let starting: Pod = serde_json::from_value(serde_json::json!({
            "metadata": { "name": "new", "namespace": "shop" },
            "spec": { "containers": [{ "name": "app" }] },
            "status": { "phase": "Pending", "containerStatuses": [{
                "name": "app", "image": "busybox", "imageID": "",
                "ready": false, "restartCount": 0,
                "state": { "waiting": { "reason": "ContainerCreating" } }
            }] }
        }))
        .unwrap();
        assert_eq!(pod_node(&starting).state.as_deref(), Some("Pending"));

        // Between back-offs the crashed container is terminated, not waiting.
        let between: Pod = serde_json::from_value(serde_json::json!({
            "metadata": { "name": "crash", "namespace": "shop" },
            "spec": { "containers": [{ "name": "app" }] },
            "status": { "phase": "Running", "containerStatuses": [{
                "name": "app", "image": "busybox", "imageID": "",
                "ready": false, "restartCount": 5,
                "state": { "terminated": { "exitCode": 1, "reason": "Error" } }
            }] }
        }))
        .unwrap();
        assert_eq!(pod_node(&between).state.as_deref(), Some("Error"));
    }

    #[test]
    fn unknown_selector_operators_select_nothing() {
        let pod = labels(&[("app", "api")]);
        let odd = LabelSelector {
            match_labels: None,
            match_expressions: Some(vec![
                k8s_openapi::apimachinery::pkg::apis::meta::v1::LabelSelectorRequirement {
                    key: "app".to_string(),
                    operator: "Gt".to_string(),
                    values: Some(vec!["1".to_string()]),
                },
            ]),
        };
        assert!(!label_selector_matches(&pod, &odd));
    }

    #[test]
    fn ingress_backends_include_default_and_rule_services() {
        let json = r#"{
            "apiVersion": "networking.k8s.io/v1",
            "kind": "Ingress",
            "metadata": { "name": "web", "namespace": "shop" },
            "spec": {
                "defaultBackend": { "service": { "name": "default", "port": { "number": 80 } } },
                "rules": [{
                    "host": "shop.acme.dev",
                    "http": { "paths": [{
                        "path": "/",
                        "pathType": "Prefix",
                        "backend": { "service": { "name": "web", "port": { "number": 80 } } }
                    }] }
                }]
            }
        }"#;
        let ingress: Ingress = serde_json::from_str(json).expect("ingress");
        assert_eq!(ingress_backends(&ingress), vec!["default", "web"]);
        assert_eq!(first_backend(&ingress), "default:80");
        assert_eq!(ingress_host(&ingress), "shop.acme.dev");
    }
}
