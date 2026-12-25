//! On-demand Kubernetes object detail, live mutation actions, and manifest
//! apply. Unlike `watch.rs` / `kube_api.rs` (which mirror workspace summaries
//! without Secret values), this module talks directly to the API server for a
//! single inspected object, returning its live manifest with Secret values
//! redacted, targeting Events, kind-specific companion data, and a local
//! neighborhood graph. Secret data is only returned by `reveal_secret` on an
//! explicit user action.

pub(crate) use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
pub(crate) use std::sync::Mutex;
pub(crate) use std::time::{SystemTime, UNIX_EPOCH};

pub(crate) use k8s_openapi::api::apps::v1::{DaemonSet, Deployment, ReplicaSet, StatefulSet};
pub(crate) use k8s_openapi::api::autoscaling::v2::HorizontalPodAutoscaler;
pub(crate) use k8s_openapi::api::batch::v1::{CronJob, Job, JobSpec};
pub(crate) use k8s_openapi::api::core::v1::{
    ConfigMap, Event, LimitRange, Namespace, Node, PersistentVolume, PersistentVolumeClaim, Pod,
    PodSpec, PodTemplateSpec, ResourceQuota, Secret, Service, ServiceAccount, ServicePort,
};
pub(crate) use k8s_openapi::api::discovery::v1::{EndpointPort, EndpointSlice};
pub(crate) use k8s_openapi::api::networking::v1::{Ingress, NetworkPolicy};
pub(crate) use k8s_openapi::api::policy::v1::PodDisruptionBudget;
pub(crate) use k8s_openapi::api::rbac::v1::{
    ClusterRole, ClusterRoleBinding, PolicyRule, Role, RoleBinding, Subject,
};
pub(crate) use k8s_openapi::api::storage::v1::StorageClass;
pub(crate) use k8s_openapi::apimachinery::pkg::apis::meta::v1::{
    LabelSelector, ObjectMeta, OwnerReference,
};
pub(crate) use k8s_openapi::apimachinery::pkg::util::intstr::IntOrString;
pub(crate) use kube::Client;
pub(crate) use kube::api::{
    Api, ApiResource, DeleteParams, DynamicObject, ListParams, Patch, PatchParams, PostParams,
};
pub(crate) use kube::discovery::{Discovery, Scope};
pub(crate) use serde::de::DeserializeOwned;

pub(crate) use super::common::{controller_owner, label_selector_matches, node_id, pod_containers};
pub(crate) use crate::error::{AppError, AppResult};
pub(crate) use crate::models::dto::{
    KubeApplyRequest, KubeBackendHealthDto, KubeConsumerDto, KubeDetailDto, KubeEdgeDto,
    KubeEdgeFamily, KubeEventDto, KubeNamespaceKindCountDto, KubeNodeDto, KubeObjectAction,
    KubeObjectActionRequest, KubeObjectDetailDto, KubeObjectRelatedDto, KubeObjectRequest,
    KubeRbacRuleDto, KubeRbacSubjectDto, KubeRelatedEndpointDto, KubeRelatedJobDto,
    KubeRelatedNodeDto, KubeRelatedPodDto, KubeRelatedPvcDto, KubeRelatedReplicaSetDto,
    KubeRelatedRoleBindingDto,
};

mod actions;
mod apply;
mod events;
mod graph;
mod related;
mod resolve;

pub(crate) use actions::*;
pub(crate) use apply::*;
pub(crate) use events::*;
pub(crate) use graph::*;
pub(crate) use related::*;
pub(crate) use resolve::*;

/// Upper bound on neighbor nodes added to the detail mini-graph for high
/// fan-out objects (e.g. a Node hosting 100 Pods). Full tables stay complete.
pub(super) const MAX_GRAPH_NEIGHBORS: usize = 40;
/// Maximum number of sample object names included per kind in a Namespace
/// inventory row.
pub(super) const INVENTORY_SAMPLE_LIMIT: usize = 5;

/// Waiting reasons that mean a container cannot run, matching `kube_api.rs`.
pub(super) const FAILING_WAIT_REASONS: &[&str] = &[
    "CrashLoopBackOff",
    "ImagePullBackOff",
    "ErrImagePull",
    "InvalidImageName",
    "CreateContainerConfigError",
    "CreateContainerError",
    "RunContainerError",
];

/// System-managed Job labels stripped when cloning a Job for rerun.
pub(super) const JOB_SYSTEM_LABELS: &[&str] = &[
    "controller-uid",
    "batch.kubernetes.io/controller-uid",
    "job-name",
    "batch.kubernetes.io/job-name",
];

#[derive(Debug, Clone)]
pub(crate) struct ResolvedResource {
    pub(crate) api_resource: ApiResource,
    pub(crate) namespaced: bool,
    pub(crate) canonical_kind: String,
}

/// Process-lifetime cache of resolved API resources, cleared when the active
/// cluster changes so unknown/CRD kinds do not trigger full discovery each time.
#[derive(Default)]
pub(super) struct DiscoveryCache {
    entries: Mutex<HashMap<String, ResolvedResource>>,
}

impl DiscoveryCache {
    pub(super) fn clear(&self) {
        self.entries
            .lock()
            .unwrap_or_else(|err| err.into_inner())
            .clear();
    }

    pub(super) fn get(&self, kind: &str, api_version: Option<&str>) -> Option<ResolvedResource> {
        let key = format!(
            "{}|{}",
            kind.to_ascii_lowercase(),
            api_version.unwrap_or_default()
        );
        self.entries
            .lock()
            .unwrap_or_else(|err| err.into_inner())
            .get(&key)
            .cloned()
    }

    pub(super) fn insert(
        &self,
        kind: &str,
        api_version: Option<&str>,
        resolved: &ResolvedResource,
    ) {
        let key = format!(
            "{}|{}",
            kind.to_ascii_lowercase(),
            api_version.unwrap_or_default()
        );
        self.entries
            .lock()
            .unwrap_or_else(|err| err.into_inner())
            .insert(key, resolved.clone());
    }
}

/* ----------------------------- Entry points ------------------------------ */

pub(super) async fn fetch_object_detail(
    client: Client,
    request: &KubeObjectRequest,
    discovery: &DiscoveryCache,
) -> AppResult<KubeObjectDetailDto> {
    let resolved = resolve_resource(
        &client,
        &request.kind,
        request.api_version.as_deref(),
        discovery,
    )
    .await?;
    let api = dynamic_api(
        client.clone(),
        &resolved.api_resource,
        resolved.namespaced,
        request.namespace.as_deref(),
        &request.name,
    )?;

    let dyn_obj = api.get(&request.name).await.map_err(|err| {
        AppError::Message(format!(
            "Failed to get {} '{}': {err}",
            resolved.canonical_kind, request.name
        ))
    })?;

    let mut object = normalize_object_json(&dyn_obj, &resolved.api_resource)?;
    redact_secret_object(&mut object, &resolved.canonical_kind);
    let api_version = object
        .get("apiVersion")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| resolved.api_resource.api_version.clone());

    let namespace = if resolved.namespaced {
        dyn_obj
            .metadata
            .namespace
            .clone()
            .or_else(|| request.namespace.clone())
    } else {
        None
    };
    let ns_str = namespace.as_deref().unwrap_or("");
    let uid = dyn_obj.metadata.uid.as_deref();

    let mut related = KubeObjectRelatedDto::default();
    let mut events = fetch_events_for_object(
        &client,
        namespace.as_deref(),
        resolved.namespaced,
        &resolved.canonical_kind,
        uid,
        &request.name,
        &mut related.warnings,
    )
    .await;
    sort_events_newest_first(&mut events);

    let mut child_events = Vec::new();
    let mut owned_pods_for_graph: Vec<Pod> = Vec::new();

    match resolved.canonical_kind.as_str() {
        "Deployment" => {
            if let Some(ns) = namespace.as_deref() {
                let (pods, ce) = populate_deployment_related(
                    &client,
                    ns,
                    &request.name,
                    uid,
                    &object,
                    &mut related,
                )
                .await;
                owned_pods_for_graph = pods;
                child_events = ce;
            }
        }
        "StatefulSet" => {
            if let Some(ns) = namespace.as_deref() {
                let (pods, ce) = populate_stateful_set_related(
                    &client,
                    ns,
                    &request.name,
                    uid,
                    &object,
                    &mut related,
                )
                .await;
                owned_pods_for_graph = pods;
                child_events = ce;
            }
        }
        "DaemonSet" => {
            if let Some(ns) = namespace.as_deref() {
                let (pods, ce) = populate_daemon_set_related(
                    &client,
                    ns,
                    &request.name,
                    uid,
                    &object,
                    &mut related,
                )
                .await;
                owned_pods_for_graph = pods;
                child_events = ce;
            }
        }
        "ReplicaSet" => {
            if let Some(ns) = namespace.as_deref() {
                let (pods, ce) = populate_replica_set_related(
                    &client,
                    ns,
                    &request.name,
                    uid,
                    &object,
                    &mut related,
                )
                .await;
                owned_pods_for_graph = pods;
                child_events = ce;
            }
        }
        "Job" => {
            if let Some(ns) = namespace.as_deref() {
                let (pods, ce) =
                    populate_job_related(&client, ns, &request.name, uid, &object, &mut related)
                        .await;
                owned_pods_for_graph = pods;
                child_events = ce;
            }
        }
        "CronJob" => {
            if let Some(ns) = namespace.as_deref() {
                populate_cron_job_related(&client, ns, &request.name, uid, &mut related).await;
            }
        }
        "Service" => {
            if let Some(ns) = namespace.as_deref() {
                populate_service_related(&client, ns, &request.name, &mut related).await;
            }
        }
        "Ingress" => {
            if let Some(ns) = namespace.as_deref() {
                populate_ingress_related(&client, ns, &object, &mut related).await;
            }
        }
        "NetworkPolicy" => {
            if let Some(ns) = namespace.as_deref() {
                owned_pods_for_graph =
                    populate_network_policy_related(&client, ns, &object, &mut related).await;
            }
        }
        "PDB" => {
            if let Some(ns) = namespace.as_deref() {
                owned_pods_for_graph =
                    populate_pdb_related(&client, ns, &object, &mut related).await;
            }
        }
        "ConfigMap" | "Secret" => {
            if let Some(ns) = namespace.as_deref() {
                populate_consumers(
                    &client,
                    ns,
                    &resolved.canonical_kind,
                    &request.name,
                    &mut related,
                )
                .await;
            }
        }
        "PVC" => {
            if let Some(ns) = namespace.as_deref() {
                populate_pvc_related(&client, ns, &request.name, &object, &mut related).await;
            }
        }
        "PV" => {
            populate_pv_related(&client, &object, &mut related).await;
        }
        "StorageClass" => {
            populate_storage_class_related(&client, &request.name, &mut related).await;
        }
        "ServiceAccount" => {
            if let Some(ns) = namespace.as_deref() {
                populate_service_account_related(&client, ns, &request.name, &mut related).await;
            }
        }
        "Role" => {
            if let Some(ns) = namespace.as_deref() {
                populate_role_related(&client, ns, &request.name, &object, &mut related).await;
            }
        }
        "ClusterRole" => {
            populate_cluster_role_related(&client, &request.name, &object, &mut related).await;
        }
        "RoleBinding" => {
            if let Some(ns) = namespace.as_deref() {
                populate_role_binding_related(&client, ns, &object, &mut related).await;
            }
        }
        "ClusterRoleBinding" => {
            populate_cluster_role_binding_related(&client, &object, &mut related).await;
        }
        "Namespace" => {
            populate_namespace_related(&client, &request.name, &mut related).await;
        }
        "Node" => {
            owned_pods_for_graph =
                populate_node_related(&client, &request.name, &mut related).await;
        }
        _ => {}
    }

    sort_events_newest_first(&mut child_events);

    build_neighborhood_graph(
        &resolved.canonical_kind,
        ns_str,
        &request.name,
        &dyn_obj,
        &object,
        &owned_pods_for_graph,
        &mut related,
    );

    let id = node_id(&resolved.canonical_kind, ns_str, &request.name);
    Ok(KubeObjectDetailDto {
        id,
        kind: resolved.canonical_kind,
        api_version,
        namespace,
        name: request.name.clone(),
        object,
        events,
        child_events,
        related,
    })
}

/* -------------------------- Resource resolution -------------------------- */

/* -------------------------------- Events --------------------------------- */

/* --------------------- Kind-specific companion data ---------------------- */

/* -------------------------- Neighborhood graph --------------------------- */

/* --------------------------- Consumer helpers ---------------------------- */

/* ---------------------------- Action helpers ----------------------------- */

/* -------------------------- Shared DTO helpers --------------------------- */

/* --------------------------------- Tests --------------------------------- */

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use k8s_openapi::apimachinery::pkg::apis::meta::v1::LabelSelectorRequirement;

    use super::*;

    fn labels(pairs: &[(&str, &str)]) -> BTreeMap<String, String> {
        pairs
            .iter()
            .map(|(k, v)| ((*k).to_string(), (*v).to_string()))
            .collect()
    }

    #[test]
    fn builtin_resolution_covers_all_kinds_and_aliases() {
        let cases = [
            ("Pod", "v1", "pods", true, "Pod", "Pod"),
            ("Service", "v1", "services", true, "Service", "Service"),
            (
                "ConfigMap",
                "v1",
                "configmaps",
                true,
                "ConfigMap",
                "ConfigMap",
            ),
            ("Secret", "v1", "secrets", true, "Secret", "Secret"),
            (
                "PVC",
                "v1",
                "persistentvolumeclaims",
                true,
                "PersistentVolumeClaim",
                "PVC",
            ),
            (
                "PersistentVolumeClaim",
                "v1",
                "persistentvolumeclaims",
                true,
                "PersistentVolumeClaim",
                "PVC",
            ),
            (
                "PV",
                "v1",
                "persistentvolumes",
                false,
                "PersistentVolume",
                "PV",
            ),
            (
                "PersistentVolume",
                "v1",
                "persistentvolumes",
                false,
                "PersistentVolume",
                "PV",
            ),
            (
                "ServiceAccount",
                "v1",
                "serviceaccounts",
                true,
                "ServiceAccount",
                "ServiceAccount",
            ),
            (
                "Namespace",
                "v1",
                "namespaces",
                false,
                "Namespace",
                "Namespace",
            ),
            ("Node", "v1", "nodes", false, "Node", "Node"),
            (
                "ResourceQuota",
                "v1",
                "resourcequotas",
                true,
                "ResourceQuota",
                "ResourceQuota",
            ),
            (
                "LimitRange",
                "v1",
                "limitranges",
                true,
                "LimitRange",
                "LimitRange",
            ),
            (
                "Deployment",
                "apps/v1",
                "deployments",
                true,
                "Deployment",
                "Deployment",
            ),
            (
                "StatefulSet",
                "apps/v1",
                "statefulsets",
                true,
                "StatefulSet",
                "StatefulSet",
            ),
            (
                "DaemonSet",
                "apps/v1",
                "daemonsets",
                true,
                "DaemonSet",
                "DaemonSet",
            ),
            (
                "ReplicaSet",
                "apps/v1",
                "replicasets",
                true,
                "ReplicaSet",
                "ReplicaSet",
            ),
            ("Job", "batch/v1", "jobs", true, "Job", "Job"),
            (
                "CronJob", "batch/v1", "cronjobs", true, "CronJob", "CronJob",
            ),
            (
                "Ingress",
                "networking.k8s.io/v1",
                "ingresses",
                true,
                "Ingress",
                "Ingress",
            ),
            (
                "NetworkPolicy",
                "networking.k8s.io/v1",
                "networkpolicies",
                true,
                "NetworkPolicy",
                "NetworkPolicy",
            ),
            (
                "HPA",
                "autoscaling/v2",
                "horizontalpodautoscalers",
                true,
                "HorizontalPodAutoscaler",
                "HPA",
            ),
            (
                "HorizontalPodAutoscaler",
                "autoscaling/v2",
                "horizontalpodautoscalers",
                true,
                "HorizontalPodAutoscaler",
                "HPA",
            ),
            (
                "PDB",
                "policy/v1",
                "poddisruptionbudgets",
                true,
                "PodDisruptionBudget",
                "PDB",
            ),
            (
                "PodDisruptionBudget",
                "policy/v1",
                "poddisruptionbudgets",
                true,
                "PodDisruptionBudget",
                "PDB",
            ),
            (
                "StorageClass",
                "storage.k8s.io/v1",
                "storageclasses",
                false,
                "StorageClass",
                "StorageClass",
            ),
            (
                "Role",
                "rbac.authorization.k8s.io/v1",
                "roles",
                true,
                "Role",
                "Role",
            ),
            (
                "ClusterRole",
                "rbac.authorization.k8s.io/v1",
                "clusterroles",
                false,
                "ClusterRole",
                "ClusterRole",
            ),
            (
                "RoleBinding",
                "rbac.authorization.k8s.io/v1",
                "rolebindings",
                true,
                "RoleBinding",
                "RoleBinding",
            ),
            (
                "ClusterRoleBinding",
                "rbac.authorization.k8s.io/v1",
                "clusterrolebindings",
                false,
                "ClusterRoleBinding",
                "ClusterRoleBinding",
            ),
        ];

        for (input, av, plural, namespaced, real_kind, canonical) in cases {
            let resolved = resolve_builtin_resource(input, None)
                .unwrap_or_else(|| panic!("expected built-in resolution for {input}"));
            assert_eq!(resolved.api_resource.api_version, av, "for {input}");
            assert_eq!(resolved.api_resource.plural, plural, "for {input}");
            assert_eq!(resolved.api_resource.kind, real_kind, "for {input}");
            assert_eq!(resolved.namespaced, namespaced, "for {input}");
            assert_eq!(resolved.canonical_kind, canonical, "for {input}");
        }

        // Case-insensitive alias check
        assert_eq!(
            resolve_builtin_resource("pvc", None)
                .unwrap()
                .canonical_kind,
            "PVC"
        );
        assert_eq!(
            resolve_builtin_resource("hpa", Some("autoscaling/v2"))
                .unwrap()
                .canonical_kind,
            "HPA"
        );

        // Non-matching explicit apiVersion defers to dynamic discovery
        assert!(resolve_builtin_resource("Certificate", None).is_none());
        assert!(resolve_builtin_resource("Deployment", Some("custom.io/v1alpha1")).is_none());
    }

    #[test]
    fn format_rfc3339_utc_handles_epoch_leap_years_and_dates() {
        assert_eq!(format_rfc3339_utc(UNIX_EPOCH), "1970-01-01T00:00:00Z");
        // 2024-02-29T12:34:56Z = 1709210096
        assert_eq!(
            format_rfc3339_utc(UNIX_EPOCH + Duration::from_secs(1_709_210_096)),
            "2024-02-29T12:34:56Z"
        );
        // 2026-12-25T00:00:00Z = 1798156800
        assert_eq!(
            format_rfc3339_utc(UNIX_EPOCH + Duration::from_secs(1_798_156_800)),
            "2026-12-25T00:00:00Z"
        );
        // Non-leap century boundary: 2100-03-01T00:00:00Z = 4107542400
        assert_eq!(
            format_rfc3339_utc(UNIX_EPOCH + Duration::from_secs(4_107_542_400)),
            "2100-03-01T00:00:00Z"
        );
    }

    #[test]
    fn events_sort_newest_first_including_fractional_seconds() {
        let make = |reason: &str, first: Option<&str>, last: Option<&str>| KubeEventDto {
            r#type: "Normal".to_string(),
            reason: reason.to_string(),
            message: String::new(),
            source: "kubelet".to_string(),
            count: 1,
            first_seen: first.map(str::to_string),
            last_seen: last.map(str::to_string),
            involved_kind: "Pod".to_string(),
            involved_name: "web-0".to_string(),
        };

        let mut events = vec![
            make(
                "Old",
                Some("2026-12-25T09:00:00Z"),
                Some("2026-12-25T09:00:00Z"),
            ),
            make("NoneTs", None, None),
            make(
                "WholeSec",
                Some("2026-12-25T10:00:00Z"),
                Some("2026-12-25T10:00:00Z"),
            ),
            make(
                "FracSec",
                Some("2026-12-25T10:00:00.250Z"),
                Some("2026-12-25T10:00:00.250Z"),
            ),
            make("FirstOnly", Some("2026-12-25T11:00:00Z"), None),
        ];

        sort_events_newest_first(&mut events);
        let order: Vec<&str> = events.iter().map(|e| e.reason.as_str()).collect();
        assert_eq!(
            order,
            vec!["FirstOnly", "FracSec", "WholeSec", "Old", "NoneTs"]
        );
    }

    #[test]
    fn label_selector_matches_labels_and_expressions() {
        let pod_labels = labels(&[("app", "api"), ("env", "prod"), ("tier", "backend")]);

        assert!(label_selector_matches(
            &pod_labels,
            &LabelSelector::default()
        ));
        assert!(label_selector_matches(
            &pod_labels,
            &LabelSelector {
                match_labels: Some(labels(&[("app", "api")])),
                match_expressions: Some(vec![
                    LabelSelectorRequirement {
                        key: "env".to_string(),
                        operator: "In".to_string(),
                        values: Some(vec!["staging".to_string(), "prod".to_string()]),
                    },
                    LabelSelectorRequirement {
                        key: "tier".to_string(),
                        operator: "Exists".to_string(),
                        values: None,
                    },
                    LabelSelectorRequirement {
                        key: "canary".to_string(),
                        operator: "DoesNotExist".to_string(),
                        values: None,
                    },
                ]),
            }
        ));
        assert!(!label_selector_matches(
            &pod_labels,
            &LabelSelector {
                match_labels: None,
                match_expressions: Some(vec![LabelSelectorRequirement {
                    key: "env".to_string(),
                    operator: "NotIn".to_string(),
                    values: Some(vec!["prod".to_string()]),
                }]),
            }
        ));
        assert!(!label_selector_matches(
            &pod_labels,
            &LabelSelector {
                match_labels: None,
                match_expressions: Some(vec![LabelSelectorRequirement {
                    key: "app".to_string(),
                    operator: "UnknownOp".to_string(),
                    values: None,
                }]),
            }
        ));
    }

    #[test]
    fn consumer_extraction_covers_all_mechanisms() {
        let pod: Pod = serde_json::from_value(serde_json::json!({
            "metadata": { "name": "api-0", "namespace": "shop" },
            "spec": {
                "serviceAccountName": "api-sa",
                "imagePullSecrets": [{ "name": "reg-cred" }],
                "volumes": [
                    { "name": "cfg-vol", "configMap": { "name": "app-cfg" } },
                    { "name": "sec-vol", "secret": { "secretName": "app-secret" } },
                    { "name": "data-vol", "persistentVolumeClaim": { "claimName": "pg-data" } },
                    {
                        "name": "proj-vol",
                        "projected": {
                            "sources": [
                                { "configMap": { "name": "app-cfg" } },
                                { "secret": { "name": "app-secret" } }
                            ]
                        }
                    }
                ],
                "containers": [{
                    "name": "api",
                    "image": "acme/api:1.0",
                    "envFrom": [
                        { "configMapRef": { "name": "app-cfg" }, "prefix": "CFG_" },
                        { "secretRef": { "name": "app-secret" } }
                    ],
                    "env": [
                        {
                            "name": "DB_HOST",
                            "valueFrom": { "configMapKeyRef": { "name": "app-cfg", "key": "host" } }
                        },
                        {
                            "name": "DB_PASS",
                            "valueFrom": { "secretKeyRef": { "name": "app-secret", "key": "password" } }
                        }
                    ],
                    "volumeMounts": [
                        { "name": "cfg-vol", "mountPath": "/etc/cfg" },
                        { "name": "data-vol", "mountPath": "/var/lib/pg" }
                    ]
                }]
            }
        }))
        .unwrap();
        let spec = pod.spec.as_ref().unwrap();

        let mut cm_consumers = Vec::new();
        extract_pod_spec_consumers(
            "Pod",
            "shop",
            "api-0",
            spec,
            "ConfigMap",
            "app-cfg",
            &mut cm_consumers,
        );
        let cm_mechs: Vec<&str> = cm_consumers.iter().map(|c| c.mechanism.as_str()).collect();
        assert!(cm_mechs.contains(&"volume mount"));
        assert!(cm_mechs.contains(&"projected volume"));
        assert!(cm_mechs.contains(&"envFrom"));
        assert!(cm_mechs.contains(&"env"));
        assert!(cm_consumers.iter().any(|c| c.detail.contains("/etc/cfg")));

        let mut sec_consumers = Vec::new();
        extract_pod_spec_consumers(
            "Pod",
            "shop",
            "api-0",
            spec,
            "Secret",
            "app-secret",
            &mut sec_consumers,
        );
        let sec_mechs: Vec<&str> = sec_consumers.iter().map(|c| c.mechanism.as_str()).collect();
        assert!(sec_mechs.contains(&"volume mount"));
        assert!(sec_mechs.contains(&"projected volume"));
        assert!(sec_mechs.contains(&"envFrom"));
        assert!(sec_mechs.contains(&"env"));

        let mut pull_consumers = Vec::new();
        extract_pod_spec_consumers(
            "Pod",
            "shop",
            "api-0",
            spec,
            "Secret",
            "reg-cred",
            &mut pull_consumers,
        );
        assert_eq!(pull_consumers.len(), 1);
        assert_eq!(pull_consumers[0].mechanism, "imagePullSecrets");

        let mut pvc_consumers = Vec::new();
        extract_pod_spec_consumers(
            "Pod",
            "shop",
            "api-0",
            spec,
            "PVC",
            "pg-data",
            &mut pvc_consumers,
        );
        assert_eq!(pvc_consumers.len(), 1);
        assert_eq!(pvc_consumers[0].mechanism, "volume mount");
        assert_eq!(pvc_consumers[0].container.as_deref(), Some("api"));

        let mut sa_consumers = Vec::new();
        extract_pod_spec_consumers(
            "Pod",
            "shop",
            "api-0",
            spec,
            "ServiceAccount",
            "api-sa",
            &mut sa_consumers,
        );
        assert_eq!(sa_consumers.len(), 1);
        assert_eq!(sa_consumers[0].mechanism, "serviceAccountName");

        // Ingress TLS & ServiceAccount imagePullSecrets
        let ingress: Ingress = serde_json::from_value(serde_json::json!({
            "metadata": { "name": "shop-ing", "namespace": "shop" },
            "spec": { "tls": [{ "hosts": ["shop.example.com"], "secretName": "tls-cert" }] }
        }))
        .unwrap();
        let mut tls_consumers = Vec::new();
        extract_ingress_secret_consumers(&ingress, "tls-cert", &mut tls_consumers);
        assert_eq!(tls_consumers.len(), 1);
        assert_eq!(tls_consumers[0].mechanism, "TLS termination");
        assert_eq!(tls_consumers[0].detail, "shop.example.com");

        let sa: ServiceAccount = serde_json::from_value(serde_json::json!({
            "metadata": { "name": "api-sa", "namespace": "shop" },
            "imagePullSecrets": [{ "name": "reg-cred" }]
        }))
        .unwrap();
        let mut sa_sec = Vec::new();
        extract_sa_secret_consumers(&sa, "reg-cred", &mut sa_sec);
        assert_eq!(sa_sec.len(), 1);
        assert_eq!(sa_sec[0].mechanism, "imagePullSecrets");
    }

    #[test]
    fn manual_job_name_stays_within_63_chars_and_valid_dns_label() {
        let short = manual_job_name("nightly-backup", "manual", 1_798_156_800);
        assert_eq!(short, "nightly-backup-manual-1798156800");
        assert!(short.len() <= 63);

        let long_base = "a-very-long-cronjob-name-that-would-exceed-sixty-three-characters-easily";
        let truncated = manual_job_name(long_base, "manual", 1_798_156_800);
        assert!(truncated.len() <= 63);
        assert!(truncated.ends_with("-manual-1798156800"));
        assert!(!truncated.contains("--"));

        // Ensure trailing hyphen right at the truncation boundary is trimmed.
        let hyphen_boundary = format!("{}-{}", "a".repeat(44), "b".repeat(20));
        let rerun = manual_job_name(&hyphen_boundary, "rerun", 1_798_156_800);
        assert!(rerun.len() <= 63);
        assert!(!rerun.contains("--"));
        assert!(rerun.chars().all(|c| c.is_ascii_alphanumeric() || c == '-'));
        assert!(
            rerun
                .chars()
                .next()
                .is_some_and(|c| c.is_ascii_alphanumeric())
        );
        assert!(
            rerun
                .chars()
                .last()
                .is_some_and(|c| c.is_ascii_alphanumeric())
        );
    }

    #[test]
    fn prepare_rerun_job_spec_clears_selector_and_system_labels() {
        let old_job: Job = serde_json::from_value(serde_json::json!({
            "metadata": { "name": "migrate-1", "namespace": "shop" },
            "spec": {
                "manualSelector": true,
                "selector": { "matchLabels": { "controller-uid": "abc-123" } },
                "template": {
                    "metadata": {
                        "labels": {
                            "app": "migrate",
                            "controller-uid": "abc-123",
                            "batch.kubernetes.io/controller-uid": "abc-123",
                            "job-name": "migrate-1",
                            "batch.kubernetes.io/job-name": "migrate-1"
                        }
                    },
                    "spec": {
                        "restartPolicy": "Never",
                        "containers": [{ "name": "run", "image": "alpine" }]
                    }
                }
            }
        }))
        .unwrap();

        let rerun = prepare_rerun_job_spec(old_job.spec.as_ref().unwrap());
        assert!(rerun.selector.is_none());
        assert!(rerun.manual_selector.is_none());
        assert_eq!(rerun.suspend, Some(false));
        let tpl_labels = rerun.template.metadata.unwrap().labels.unwrap();
        assert_eq!(tpl_labels.len(), 1);
        assert_eq!(tpl_labels.get("app").map(String::as_str), Some("migrate"));
    }

    #[test]
    fn rerun_annotations_drop_system_annotations() {
        let annotations = BTreeMap::from([
            (
                "kubectl.kubernetes.io/last-applied-configuration".to_string(),
                "{}".to_string(),
            ),
            (
                "batch.kubernetes.io/job-tracking".to_string(),
                String::new(),
            ),
            (
                "cronjob.kubernetes.io/instantiate".to_string(),
                "manual".to_string(),
            ),
            ("team".to_string(), "payments".to_string()),
        ]);
        let kept = rerun_annotations(Some(&annotations)).unwrap();
        assert_eq!(kept.len(), 1);
        assert_eq!(kept.get("team").map(String::as_str), Some("payments"));
        assert!(rerun_annotations(None).is_none());
        let mut only_system = annotations.clone();
        only_system.retain(|key, _| key != "team");
        assert!(rerun_annotations(Some(&only_system)).is_none());
    }

    #[test]
    fn prepare_apply_payload_strips_status_and_managed_fields_and_validates_name() {
        let resolved = resolve_builtin_resource("Deployment", None).unwrap();
        let req = KubeApplyRequest {
            endpoint: "https://127.0.0.1:6443".to_string(),
            context: None,
            distro: None,
            kind: "Deployment".to_string(),
            api_version: None,
            namespace: Some("shop".to_string()),
            name: "web".to_string(),
            object: serde_json::json!({
                "metadata": {
                    "name": "web",
                    "resourceVersion": "42",
                    "managedFields": [{ "manager": "kubectl" }]
                },
                "spec": { "replicas": 3 },
                "status": { "readyReplicas": 2 }
            }),
        };

        let cleaned = prepare_apply_payload(&req, &resolved).unwrap();
        assert!(cleaned.get("status").is_none());
        assert!(cleaned["metadata"].get("managedFields").is_none());
        assert_eq!(cleaned["apiVersion"], "apps/v1");
        assert_eq!(cleaned["kind"], "Deployment");
        assert_eq!(cleaned["metadata"]["name"], "web");
        assert_eq!(cleaned["metadata"]["namespace"], "shop");
        assert_eq!(cleaned["metadata"]["resourceVersion"], "42");

        // Mismatched metadata.name must error
        let bad = KubeApplyRequest {
            object: serde_json::json!({ "metadata": { "name": "other" } }),
            ..req
        };
        assert!(prepare_apply_payload(&bad, &resolved).is_err());
    }

    #[test]
    fn replica_set_revisions_mark_highest_active_as_current() {
        let rs1: ReplicaSet = serde_json::from_value(serde_json::json!({
            "metadata": {
                "name": "web-aaa",
                "annotations": {
                    "deployment.kubernetes.io/revision": "1",
                    "kubernetes.io/change-cause": "initial"
                }
            },
            "spec": {
                "replicas": 0,
                "selector": {},
                "template": { "spec": { "containers": [{ "name": "web", "image": "nginx:1.24" }] } }
            }
        }))
        .unwrap();
        let rs2: ReplicaSet = serde_json::from_value(serde_json::json!({
            "metadata": {
                "name": "web-bbb",
                "annotations": {
                    "deployment.kubernetes.io/revision": "2",
                    "kubernetes.io/change-cause": "bump nginx"
                }
            },
            "spec": {
                "replicas": 2,
                "selector": {},
                "template": { "spec": { "containers": [{ "name": "web", "image": "nginx:1.25" }] } }
            }
        }))
        .unwrap();

        let rows = build_related_replica_sets(&[rs1, rs2], Some(2));
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0].revision, 2);
        assert!(rows[0].current);
        assert_eq!(rows[0].images, vec!["nginx:1.25"]);
        assert_eq!(rows[0].change_cause.as_deref(), Some("bump nginx"));
        assert_eq!(rows[1].revision, 1);
        assert!(!rows[1].current);
    }

    #[test]
    fn clean_rollback_template_strips_pod_template_hash_only() {
        let mut template: PodTemplateSpec = serde_json::from_value(serde_json::json!({
            "metadata": {
                "labels": { "app": "web", "pod-template-hash": "abc123" },
                "annotations": { "kubectl.kubernetes.io/restartedAt": "2026-12-25T00:00:00Z" }
            },
            "spec": { "containers": [{ "name": "web", "image": "nginx" }] }
        }))
        .unwrap();
        clean_rollback_template(&mut template);
        let labels = template.metadata.as_ref().unwrap().labels.as_ref().unwrap();
        assert_eq!(labels.get("app").map(String::as_str), Some("web"));
        assert!(!labels.contains_key("pod-template-hash"));
        assert!(template.metadata.as_ref().unwrap().annotations.is_some());
    }

    #[test]
    fn secret_redaction_clears_values_and_last_applied_annotation() {
        let mut object = serde_json::json!({
            "apiVersion": "v1",
            "kind": "Secret",
            "metadata": {
                "name": "creds",
                "namespace": "shop",
                "annotations": {
                    "kubectl.kubernetes.io/last-applied-configuration": "{\"data\":{}}",
                    "owner": "team"
                }
            },
            "data": { "password": "c2VjcmV0", "user": "YWRtaW4=" },
            "stringData": { "token": "raw" }
        });
        redact_secret_object(&mut object, "Secret");
        assert_eq!(object["data"]["password"], "");
        assert_eq!(object["data"]["user"], "");
        assert_eq!(object["stringData"]["token"], "");
        assert!(
            object["metadata"]["annotations"]
                .get("kubectl.kubernetes.io/last-applied-configuration")
                .is_none()
        );
        assert_eq!(object["metadata"]["annotations"]["owner"], "team");

        let mut config_map = serde_json::json!({ "data": { "key": "value" } });
        redact_secret_object(&mut config_map, "ConfigMap");
        assert_eq!(config_map["data"]["key"], "value");
    }

    #[test]
    fn prepare_apply_payload_requires_resource_version() {
        let resolved = resolve_builtin_resource("ConfigMap", None).unwrap();
        let request = KubeApplyRequest {
            endpoint: "https://127.0.0.1:6443".to_string(),
            context: None,
            distro: None,
            kind: "ConfigMap".to_string(),
            api_version: None,
            namespace: Some("shop".to_string()),
            name: "cfg".to_string(),
            object: serde_json::json!({ "metadata": { "name": "cfg" }, "data": {} }),
        };
        let err = prepare_apply_payload(&request, &resolved).unwrap_err();
        assert!(err.to_string().contains("resourceVersion"));
    }

    #[test]
    fn neighborhood_graph_links_pod_spec_references_and_owners() {
        let pod_json = serde_json::json!({
            "apiVersion": "v1",
            "kind": "Pod",
            "metadata": {
                "name": "api-0",
                "namespace": "shop",
                "uid": "pod-uid",
                "ownerReferences": [{
                    "apiVersion": "apps/v1",
                    "kind": "ReplicaSet",
                    "name": "api-rs",
                    "uid": "rs-uid",
                    "controller": true
                }]
            },
            "spec": {
                "serviceAccountName": "api-sa",
                "volumes": [
                    { "name": "cfg", "configMap": { "name": "app-cfg" } },
                    { "name": "creds", "secret": { "secretName": "pg-creds" } }
                ],
                "containers": [{
                    "name": "api",
                    "image": "nginx",
                    "envFrom": [{ "secretRef": { "name": "env-sec" } }]
                }]
            }
        });
        let pod: Pod = serde_json::from_value(pod_json.clone()).unwrap();
        let dyn_obj: DynamicObject = serde_json::from_value(pod_json.clone()).unwrap();
        let mut related = KubeObjectRelatedDto::default();
        build_neighborhood_graph(
            "Pod",
            "shop",
            "api-0",
            &dyn_obj,
            &pod_json,
            &[pod],
            &mut related,
        );
        let ids: HashSet<&str> = related.graph_nodes.iter().map(|n| n.id.as_str()).collect();
        assert!(ids.contains("Pod/shop/api-0"));
        assert!(ids.contains("ReplicaSet/shop/api-rs"));
        assert!(ids.contains("ConfigMap/shop/app-cfg"));
        assert!(ids.contains("Secret/shop/pg-creds"));
        assert!(ids.contains("Secret/shop/env-sec"));
        assert!(ids.contains("ServiceAccount/shop/api-sa"));
        assert!(
            related
                .graph_edges
                .iter()
                .any(|e| e.from == "ReplicaSet/shop/api-rs"
                    && e.to == "Pod/shop/api-0"
                    && matches!(e.family, KubeEdgeFamily::Own))
        );
    }

    async fn test_client() -> Client {
        use kube::config::{Config, KubeConfigOptions, Kubeconfig};
        let yaml = "apiVersion: v1\nkind: Config\nclusters:\n- name: test\n  cluster:\n    server: http://127.0.0.1:1\ncontexts:\n- name: test\n  context:\n    cluster: test\ncurrent-context: test\n";
        let kubeconfig = Kubeconfig::from_yaml(yaml).unwrap();
        let config = Config::from_custom_kubeconfig(kubeconfig, &KubeConfigOptions::default())
            .await
            .unwrap();
        Client::try_from(config).unwrap()
    }

    #[tokio::test]
    async fn run_object_action_rejects_invalid_requests_before_network() {
        let client = test_client().await;
        let discovery = DiscoveryCache::default();
        let request = |kind: &str, action: KubeObjectAction| KubeObjectActionRequest {
            endpoint: "http://127.0.0.1:1".to_string(),
            context: None,
            distro: None,
            kind: kind.to_string(),
            api_version: None,
            namespace: Some("shop".to_string()),
            name: "obj".to_string(),
            action,
        };
        let cases = [
            ("Deployment", KubeObjectAction::Scale { replicas: -1 }),
            ("Deployment", KubeObjectAction::Rollback { revision: 0 }),
            ("Deployment", KubeObjectAction::Rollback { revision: -2 }),
            ("Pod", KubeObjectAction::Restart),
            ("Deployment", KubeObjectAction::Trigger),
            ("Deployment", KubeObjectAction::Rerun),
            (
                "Deployment",
                KubeObjectAction::Cordon {
                    unschedulable: true,
                },
            ),
            ("Pod", KubeObjectAction::Suspend { suspend: true }),
        ];
        for (kind, action) in cases {
            let err = run_object_action(client.clone(), &request(kind, action), &discovery)
                .await
                .unwrap_err();
            assert!(matches!(err, AppError::Message(_)));
        }
    }

    #[test]
    fn extract_node_roles_reads_standard_and_legacy_labels() {
        let meta = ObjectMeta {
            labels: Some(labels(&[
                ("node-role.kubernetes.io/control-plane", ""),
                ("node-role.kubernetes.io/worker", ""),
                ("kubernetes.io/os", "linux"),
            ])),
            ..Default::default()
        };
        assert_eq!(extract_node_roles(&meta), vec!["control-plane", "worker"]);

        let legacy = ObjectMeta {
            labels: Some(labels(&[("kubernetes.io/role", "agent")])),
            ..Default::default()
        };
        assert_eq!(extract_node_roles(&legacy), vec!["agent"]);
    }
}
