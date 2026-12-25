//! On-demand Kubernetes object detail, live mutation actions, and manifest
//! apply. Unlike `watch.rs` / `kube_api.rs` (which mirror workspace summaries
//! without Secret values), this module talks directly to the API server for a
//! single inspected object, returning its full live manifest, targeting Events,
//! kind-specific companion data, and a local neighborhood graph.

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::time::{SystemTime, UNIX_EPOCH};

use k8s_openapi::api::apps::v1::{DaemonSet, Deployment, ReplicaSet, StatefulSet};
use k8s_openapi::api::autoscaling::v2::HorizontalPodAutoscaler;
use k8s_openapi::api::batch::v1::{CronJob, Job, JobSpec};
use k8s_openapi::api::core::v1::{
    ConfigMap, Container, ContainerStatus, Event, LimitRange, Namespace, Node, PersistentVolume,
    PersistentVolumeClaim, Pod, PodSpec, PodTemplateSpec, ResourceQuota, Secret, Service,
    ServiceAccount, ServicePort,
};
use k8s_openapi::api::discovery::v1::{EndpointPort, EndpointSlice};
use k8s_openapi::api::networking::v1::{Ingress, NetworkPolicy};
use k8s_openapi::api::policy::v1::PodDisruptionBudget;
use k8s_openapi::api::rbac::v1::{
    ClusterRole, ClusterRoleBinding, PolicyRule, Role, RoleBinding, Subject,
};
use k8s_openapi::api::storage::v1::StorageClass;
use k8s_openapi::apimachinery::pkg::apis::meta::v1::{LabelSelector, ObjectMeta, OwnerReference};
use k8s_openapi::apimachinery::pkg::util::intstr::IntOrString;
use kube::Client;
use kube::api::{
    Api, ApiResource, DeleteParams, DynamicObject, ListParams, Patch, PatchParams, PostParams,
};
use kube::discovery::{Discovery, Scope};
use serde::de::DeserializeOwned;

use crate::error::{AppError, AppResult};
use crate::models::dto::{
    KubeApplyRequest, KubeBackendHealthDto, KubeConsumerDto, KubeContainerDto, KubeDetailDto,
    KubeEdgeDto, KubeEdgeFamily, KubeEventDto, KubeNamespaceKindCountDto, KubeNodeDto,
    KubeObjectAction, KubeObjectActionRequest, KubeObjectDetailDto, KubeObjectRelatedDto,
    KubeObjectRequest, KubeRbacRuleDto, KubeRbacSubjectDto, KubeRelatedEndpointDto,
    KubeRelatedJobDto, KubeRelatedNodeDto, KubeRelatedPodDto, KubeRelatedPvcDto,
    KubeRelatedReplicaSetDto, KubeRelatedRoleBindingDto,
};

/// Upper bound on neighbor nodes added to the detail mini-graph for high
/// fan-out objects (e.g. a Node hosting 100 Pods). Full tables stay complete.
const MAX_GRAPH_NEIGHBORS: usize = 40;
/// Maximum number of sample object names included per kind in a Namespace
/// inventory row.
const INVENTORY_SAMPLE_LIMIT: usize = 5;

/// Waiting reasons that mean a container cannot run, matching `kube_api.rs`.
const FAILING_WAIT_REASONS: &[&str] = &[
    "CrashLoopBackOff",
    "ImagePullBackOff",
    "ErrImagePull",
    "InvalidImageName",
    "CreateContainerConfigError",
    "CreateContainerError",
    "RunContainerError",
];

/// System-managed Job labels stripped when cloning a Job for rerun.
const JOB_SYSTEM_LABELS: &[&str] = &[
    "controller-uid",
    "batch.kubernetes.io/controller-uid",
    "job-name",
    "batch.kubernetes.io/job-name",
];

#[derive(Debug, Clone)]
struct ResolvedResource {
    api_resource: ApiResource,
    namespaced: bool,
    canonical_kind: String,
}

/* ----------------------------- Entry points ------------------------------ */

pub(super) async fn fetch_object_detail(
    client: Client,
    request: &KubeObjectRequest,
) -> AppResult<KubeObjectDetailDto> {
    let resolved = resolve_resource(&client, &request.kind, request.api_version.as_deref()).await?;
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

    let object = normalize_object_json(&dyn_obj, &resolved.api_resource)?;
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
                let (pods, ce) =
                    populate_daemon_set_related(&client, ns, &request.name, uid, &mut related)
                        .await;
                owned_pods_for_graph = pods;
                child_events = ce;
            }
        }
        "ReplicaSet" => {
            if let Some(ns) = namespace.as_deref() {
                let (pods, ce) =
                    populate_replica_set_related(&client, ns, &request.name, uid, &mut related)
                        .await;
                owned_pods_for_graph = pods;
                child_events = ce;
            }
        }
        "Job" => {
            if let Some(ns) = namespace.as_deref() {
                let (pods, ce) =
                    populate_job_related(&client, ns, &request.name, uid, &mut related).await;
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

pub(super) async fn run_object_action(
    client: Client,
    request: &KubeObjectActionRequest,
) -> AppResult<String> {
    let resolved = resolve_resource(&client, &request.kind, request.api_version.as_deref()).await?;

    match &request.action {
        KubeObjectAction::Scale { replicas } => {
            if *replicas < 0 {
                return Err(AppError::Message(
                    "Replica count cannot be negative.".to_string(),
                ));
            }
            if !matches!(
                resolved.canonical_kind.as_str(),
                "Deployment" | "StatefulSet" | "ReplicaSet"
            ) {
                return Err(AppError::Message(format!(
                    "Scale is not supported for {}.",
                    resolved.canonical_kind
                )));
            }
            let api = dynamic_api(
                client,
                &resolved.api_resource,
                resolved.namespaced,
                request.namespace.as_deref(),
                &request.name,
            )?;
            let patch = serde_json::json!({ "spec": { "replicas": replicas } });
            api.patch(
                &request.name,
                &PatchParams::default(),
                &Patch::Merge(&patch),
            )
            .await
            .map_err(|err| {
                AppError::Message(format!(
                    "Failed to scale {} '{}': {err}",
                    resolved.canonical_kind, request.name
                ))
            })?;
            Ok(format!(
                "Scaled {} '{}' to {} replica{}.",
                resolved.canonical_kind,
                request.name,
                replicas,
                if *replicas == 1 { "" } else { "s" }
            ))
        }

        KubeObjectAction::Restart => {
            if !matches!(
                resolved.canonical_kind.as_str(),
                "Deployment" | "StatefulSet" | "DaemonSet"
            ) {
                return Err(AppError::Message(format!(
                    "Restart is not supported for {}.",
                    resolved.canonical_kind
                )));
            }
            let api = dynamic_api(
                client,
                &resolved.api_resource,
                resolved.namespaced,
                request.namespace.as_deref(),
                &request.name,
            )?;
            let restarted_at = format_rfc3339_utc(SystemTime::now());
            let patch = serde_json::json!({
                "spec": {
                    "template": {
                        "metadata": {
                            "annotations": {
                                "kubectl.kubernetes.io/restartedAt": restarted_at
                            }
                        }
                    }
                }
            });
            api.patch(
                &request.name,
                &PatchParams::default(),
                &Patch::Merge(&patch),
            )
            .await
            .map_err(|err| {
                AppError::Message(format!(
                    "Failed to restart {} '{}': {err}",
                    resolved.canonical_kind, request.name
                ))
            })?;
            Ok(format!(
                "Triggered rolling restart for {} '{}'.",
                resolved.canonical_kind, request.name
            ))
        }

        KubeObjectAction::Rollback { revision } => {
            if resolved.canonical_kind != "Deployment" {
                return Err(AppError::Message(format!(
                    "Rollback is only supported for Deployment (got {}).",
                    resolved.canonical_kind
                )));
            }
            let ns = require_namespace(
                request.namespace.as_deref(),
                &resolved.canonical_kind,
                &request.name,
            )?;
            let deploy_api: Api<Deployment> = Api::namespaced(client.clone(), ns);
            let deployment = deploy_api.get(&request.name).await.map_err(|err| {
                AppError::Message(format!(
                    "Failed to get Deployment '{}': {err}",
                    request.name
                ))
            })?;
            let deploy_uid = deployment.metadata.uid.as_deref();

            let rs_api: Api<ReplicaSet> = Api::namespaced(client, ns);
            let rs_list = rs_api
                .list(&ListParams::default())
                .await
                .map_err(|err| AppError::Message(format!("Failed to list ReplicaSets: {err}")))?;

            let target_rs = rs_list
                .items
                .into_iter()
                .find(|rs| {
                    is_owned_by(&rs.metadata, "Deployment", &request.name, deploy_uid)
                        && replica_set_revision(rs) == *revision
                })
                .ok_or_else(|| {
                    AppError::Message(format!(
                        "Revision {revision} not found for Deployment '{}'.",
                        request.name
                    ))
                })?;

            let mut template = target_rs.spec.template.ok_or_else(|| {
                AppError::Message(format!(
                    "ReplicaSet '{}' has no pod template to roll back to.",
                    meta_name(&target_rs.metadata)
                ))
            })?;
            clean_rollback_template(&mut template);

            let template_value = serde_json::to_value(&template)?;
            let patch = serde_json::json!({
                "spec": {
                    "template": template_value
                }
            });
            deploy_api
                .patch(
                    &request.name,
                    &PatchParams::default(),
                    &Patch::Merge(&patch),
                )
                .await
                .map_err(|err| {
                    AppError::Message(format!(
                        "Failed to roll back Deployment '{}' to revision {revision}: {err}",
                        request.name
                    ))
                })?;
            Ok(format!(
                "Rolled back Deployment '{}' to revision {revision}.",
                request.name
            ))
        }

        KubeObjectAction::Trigger => {
            if resolved.canonical_kind != "CronJob" {
                return Err(AppError::Message(format!(
                    "Trigger is only supported for CronJob (got {}).",
                    resolved.canonical_kind
                )));
            }
            let ns = require_namespace(
                request.namespace.as_deref(),
                &resolved.canonical_kind,
                &request.name,
            )?;
            let cj_api: Api<CronJob> = Api::namespaced(client.clone(), ns);
            let cron_job = cj_api.get(&request.name).await.map_err(|err| {
                AppError::Message(format!("Failed to get CronJob '{}': {err}", request.name))
            })?;

            let job_name = manual_job_name(&request.name, "manual", unix_seconds_now());
            let mut job_meta = cron_job
                .spec
                .job_template
                .metadata
                .clone()
                .unwrap_or_default();
            job_meta.name = Some(job_name.clone());
            job_meta.namespace = Some(ns.to_string());
            job_meta.uid = None;
            job_meta.resource_version = None;
            job_meta.creation_timestamp = None;
            job_meta.generation = None;
            job_meta.managed_fields = None;
            job_meta
                .annotations
                .get_or_insert_with(BTreeMap::new)
                .insert(
                    "cronjob.kubernetes.io/instantiate".to_string(),
                    "manual".to_string(),
                );
            if let Some(cj_uid) = cron_job.metadata.uid.clone() {
                job_meta.owner_references = Some(vec![OwnerReference {
                    api_version: "batch/v1".to_string(),
                    kind: "CronJob".to_string(),
                    name: request.name.clone(),
                    uid: cj_uid,
                    controller: Some(false),
                    block_owner_deletion: None,
                }]);
            }

            let job = Job {
                metadata: job_meta,
                spec: cron_job.spec.job_template.spec.clone(),
                status: None,
            };
            let job_api: Api<Job> = Api::namespaced(client, ns);
            job_api
                .create(&PostParams::default(), &job)
                .await
                .map_err(|err| {
                    AppError::Message(format!(
                        "Failed to trigger Job from CronJob '{}': {err}",
                        request.name
                    ))
                })?;
            Ok(format!(
                "Triggered Job '{job_name}' from CronJob '{}'.",
                request.name
            ))
        }

        KubeObjectAction::Suspend { suspend } => {
            if !matches!(resolved.canonical_kind.as_str(), "CronJob" | "Job") {
                return Err(AppError::Message(format!(
                    "Suspend is not supported for {}.",
                    resolved.canonical_kind
                )));
            }
            let api = dynamic_api(
                client,
                &resolved.api_resource,
                resolved.namespaced,
                request.namespace.as_deref(),
                &request.name,
            )?;
            let patch = serde_json::json!({ "spec": { "suspend": suspend } });
            api.patch(
                &request.name,
                &PatchParams::default(),
                &Patch::Merge(&patch),
            )
            .await
            .map_err(|err| {
                AppError::Message(format!(
                    "Failed to update suspend on {} '{}': {err}",
                    resolved.canonical_kind, request.name
                ))
            })?;
            Ok(format!(
                "{} {} '{}'.",
                if *suspend { "Suspended" } else { "Resumed" },
                resolved.canonical_kind,
                request.name
            ))
        }

        KubeObjectAction::Rerun => {
            if resolved.canonical_kind != "Job" {
                return Err(AppError::Message(format!(
                    "Rerun is only supported for Job (got {}).",
                    resolved.canonical_kind
                )));
            }
            let ns = require_namespace(
                request.namespace.as_deref(),
                &resolved.canonical_kind,
                &request.name,
            )?;
            let job_api: Api<Job> = Api::namespaced(client, ns);
            let old_job = job_api.get(&request.name).await.map_err(|err| {
                AppError::Message(format!("Failed to get Job '{}': {err}", request.name))
            })?;
            let old_spec = old_job.spec.as_ref().ok_or_else(|| {
                AppError::Message(format!("Job '{}' has no spec to rerun.", request.name))
            })?;

            let new_spec = prepare_rerun_job_spec(old_spec);
            let new_name = manual_job_name(&request.name, "rerun", unix_seconds_now());

            let mut new_labels = old_job.metadata.labels.clone().unwrap_or_default();
            for key in JOB_SYSTEM_LABELS {
                new_labels.remove(*key);
            }
            let new_job = Job {
                metadata: ObjectMeta {
                    name: Some(new_name.clone()),
                    namespace: Some(ns.to_string()),
                    labels: (!new_labels.is_empty()).then_some(new_labels),
                    annotations: old_job.metadata.annotations.clone(),
                    ..Default::default()
                },
                spec: Some(new_spec),
                status: None,
            };

            job_api
                .create(&PostParams::default(), &new_job)
                .await
                .map_err(|err| {
                    AppError::Message(format!("Failed to rerun Job '{}': {err}", request.name))
                })?;
            Ok(format!(
                "Created rerun Job '{new_name}' from Job '{}'.",
                request.name
            ))
        }

        KubeObjectAction::Cordon { unschedulable } => {
            if resolved.canonical_kind != "Node" {
                return Err(AppError::Message(format!(
                    "Cordon is only supported for Node (got {}).",
                    resolved.canonical_kind
                )));
            }
            let api: Api<DynamicObject> = Api::all_with(client, &resolved.api_resource);
            let patch = serde_json::json!({ "spec": { "unschedulable": unschedulable } });
            api.patch(
                &request.name,
                &PatchParams::default(),
                &Patch::Merge(&patch),
            )
            .await
            .map_err(|err| {
                AppError::Message(format!(
                    "Failed to {} Node '{}': {err}",
                    if *unschedulable { "cordon" } else { "uncordon" },
                    request.name
                ))
            })?;
            Ok(format!(
                "{} Node '{}'.",
                if *unschedulable {
                    "Cordoned"
                } else {
                    "Uncordoned"
                },
                request.name
            ))
        }

        KubeObjectAction::Delete => {
            let api = dynamic_api(
                client,
                &resolved.api_resource,
                resolved.namespaced,
                request.namespace.as_deref(),
                &request.name,
            )?;
            api.delete(&request.name, &DeleteParams::default())
                .await
                .map_err(|err| {
                    AppError::Message(format!(
                        "Failed to delete {} '{}': {err}",
                        resolved.canonical_kind, request.name
                    ))
                })?;
            Ok(format!(
                "Deleted {} '{}'.",
                resolved.canonical_kind, request.name
            ))
        }
    }
}

pub(super) async fn apply_object(
    client: Client,
    request: &KubeApplyRequest,
) -> AppResult<serde_json::Value> {
    let resolved = resolve_resource(&client, &request.kind, request.api_version.as_deref()).await?;
    let api = dynamic_api(
        client,
        &resolved.api_resource,
        resolved.namespaced,
        request.namespace.as_deref(),
        &request.name,
    )?;

    let payload = prepare_apply_payload(request, &resolved)?;
    let obj: DynamicObject = serde_json::from_value(payload)
        .map_err(|err| AppError::Message(format!("Invalid Kubernetes manifest: {err}")))?;

    let updated = api
        .replace(&request.name, &PostParams::default(), &obj)
        .await
        .map_err(|err| {
            AppError::Message(format!(
                "Failed to apply {} '{}': {err}",
                resolved.canonical_kind, request.name
            ))
        })?;

    normalize_object_json(&updated, &resolved.api_resource)
}

/* -------------------------- Resource resolution -------------------------- */

fn short_kind(kind: &str) -> String {
    match kind {
        "PersistentVolumeClaim" => "PVC".to_string(),
        "PersistentVolume" => "PV".to_string(),
        "HorizontalPodAutoscaler" => "HPA".to_string(),
        "PodDisruptionBudget" => "PDB".to_string(),
        other => other.to_string(),
    }
}

fn resolve_builtin_resource(kind: &str, api_version: Option<&str>) -> Option<ResolvedResource> {
    // `(group, version, api_version, real_kind, plural, namespaced, canonical_kind)`
    let (group, version, builtin_av, real_kind, plural, namespaced, canonical) =
        match kind.to_ascii_lowercase().as_str() {
            "pod" => ("", "v1", "v1", "Pod", "pods", true, "Pod"),
            "service" => ("", "v1", "v1", "Service", "services", true, "Service"),
            "configmap" => ("", "v1", "v1", "ConfigMap", "configmaps", true, "ConfigMap"),
            "secret" => ("", "v1", "v1", "Secret", "secrets", true, "Secret"),
            "pvc" | "persistentvolumeclaim" => (
                "",
                "v1",
                "v1",
                "PersistentVolumeClaim",
                "persistentvolumeclaims",
                true,
                "PVC",
            ),
            "pv" | "persistentvolume" => (
                "",
                "v1",
                "v1",
                "PersistentVolume",
                "persistentvolumes",
                false,
                "PV",
            ),
            "serviceaccount" => (
                "",
                "v1",
                "v1",
                "ServiceAccount",
                "serviceaccounts",
                true,
                "ServiceAccount",
            ),
            "namespace" => (
                "",
                "v1",
                "v1",
                "Namespace",
                "namespaces",
                false,
                "Namespace",
            ),
            "node" => ("", "v1", "v1", "Node", "nodes", false, "Node"),
            "resourcequota" => (
                "",
                "v1",
                "v1",
                "ResourceQuota",
                "resourcequotas",
                true,
                "ResourceQuota",
            ),
            "limitrange" => (
                "",
                "v1",
                "v1",
                "LimitRange",
                "limitranges",
                true,
                "LimitRange",
            ),
            "deployment" => (
                "apps",
                "v1",
                "apps/v1",
                "Deployment",
                "deployments",
                true,
                "Deployment",
            ),
            "statefulset" => (
                "apps",
                "v1",
                "apps/v1",
                "StatefulSet",
                "statefulsets",
                true,
                "StatefulSet",
            ),
            "daemonset" => (
                "apps",
                "v1",
                "apps/v1",
                "DaemonSet",
                "daemonsets",
                true,
                "DaemonSet",
            ),
            "replicaset" => (
                "apps",
                "v1",
                "apps/v1",
                "ReplicaSet",
                "replicasets",
                true,
                "ReplicaSet",
            ),
            "job" => ("batch", "v1", "batch/v1", "Job", "jobs", true, "Job"),
            "cronjob" => (
                "batch", "v1", "batch/v1", "CronJob", "cronjobs", true, "CronJob",
            ),
            "ingress" => (
                "networking.k8s.io",
                "v1",
                "networking.k8s.io/v1",
                "Ingress",
                "ingresses",
                true,
                "Ingress",
            ),
            "networkpolicy" => (
                "networking.k8s.io",
                "v1",
                "networking.k8s.io/v1",
                "NetworkPolicy",
                "networkpolicies",
                true,
                "NetworkPolicy",
            ),
            "hpa" | "horizontalpodautoscaler" => (
                "autoscaling",
                "v2",
                "autoscaling/v2",
                "HorizontalPodAutoscaler",
                "horizontalpodautoscalers",
                true,
                "HPA",
            ),
            "pdb" | "poddisruptionbudget" => (
                "policy",
                "v1",
                "policy/v1",
                "PodDisruptionBudget",
                "poddisruptionbudgets",
                true,
                "PDB",
            ),
            "storageclass" => (
                "storage.k8s.io",
                "v1",
                "storage.k8s.io/v1",
                "StorageClass",
                "storageclasses",
                false,
                "StorageClass",
            ),
            "role" => (
                "rbac.authorization.k8s.io",
                "v1",
                "rbac.authorization.k8s.io/v1",
                "Role",
                "roles",
                true,
                "Role",
            ),
            "clusterrole" => (
                "rbac.authorization.k8s.io",
                "v1",
                "rbac.authorization.k8s.io/v1",
                "ClusterRole",
                "clusterroles",
                false,
                "ClusterRole",
            ),
            "rolebinding" => (
                "rbac.authorization.k8s.io",
                "v1",
                "rbac.authorization.k8s.io/v1",
                "RoleBinding",
                "rolebindings",
                true,
                "RoleBinding",
            ),
            "clusterrolebinding" => (
                "rbac.authorization.k8s.io",
                "v1",
                "rbac.authorization.k8s.io/v1",
                "ClusterRoleBinding",
                "clusterrolebindings",
                false,
                "ClusterRoleBinding",
            ),
            _ => return None,
        };

    // If caller explicitly specified a different apiVersion (e.g., a CRD or
    // older API version), defer to cluster discovery instead of the fast path.
    if let Some(requested_av) = api_version.filter(|av| !av.is_empty())
        && requested_av != builtin_av
    {
        return None;
    }

    Some(ResolvedResource {
        api_resource: ApiResource {
            group: group.to_string(),
            version: version.to_string(),
            api_version: builtin_av.to_string(),
            kind: real_kind.to_string(),
            plural: plural.to_string(),
        },
        namespaced,
        canonical_kind: canonical.to_string(),
    })
}

async fn resolve_resource(
    client: &Client,
    kind: &str,
    api_version: Option<&str>,
) -> AppResult<ResolvedResource> {
    if let Some(resolved) = resolve_builtin_resource(kind, api_version) {
        return Ok(resolved);
    }

    let requested_av = api_version.filter(|av| !av.is_empty());

    // Fast filtered discovery when caller provided an explicit apiVersion.
    if let Some(av) = requested_av {
        let (group, version) = match av.split_once('/') {
            Some((g, v)) => (g, v),
            None => ("", av),
        };
        if let Ok(discovery) = Discovery::new(client.clone()).filter(&[group]).run().await
            && let Some(api_group) = discovery.get(group)
        {
            for (ar, caps) in api_group.versioned_resources(version) {
                if ar.kind.eq_ignore_ascii_case(kind) {
                    return Ok(ResolvedResource {
                        canonical_kind: short_kind(&ar.kind),
                        namespaced: caps.scope == Scope::Namespaced,
                        api_resource: ar,
                    });
                }
            }
        }
    }

    let discovery = Discovery::new(client.clone())
        .run()
        .await
        .map_err(|err| AppError::Message(format!("API discovery failed for '{kind}': {err}")))?;

    // Prefer recommended (preferred/most-stable) version across groups first.
    for group in discovery.groups() {
        for (ar, caps) in group.recommended_resources() {
            if ar.kind.eq_ignore_ascii_case(kind)
                && requested_av.is_none_or(|av| ar.api_version == av)
            {
                return Ok(ResolvedResource {
                    canonical_kind: short_kind(&ar.kind),
                    namespaced: caps.scope == Scope::Namespaced,
                    api_resource: ar,
                });
            }
        }
    }

    // Fall back to scanning every served version in every group.
    for group in discovery.groups() {
        for version in group.versions() {
            for (ar, caps) in group.versioned_resources(version) {
                if ar.kind.eq_ignore_ascii_case(kind)
                    && requested_av.is_none_or(|av| ar.api_version == av)
                {
                    return Ok(ResolvedResource {
                        canonical_kind: short_kind(&ar.kind),
                        namespaced: caps.scope == Scope::Namespaced,
                        api_resource: ar,
                    });
                }
            }
        }
    }

    Err(AppError::Message(match requested_av {
        Some(av) => format!("Kubernetes resource '{kind}' ({av}) was not found on this cluster."),
        None => format!("Kubernetes resource kind '{kind}' was not found on this cluster."),
    }))
}

fn require_namespace<'a>(namespace: Option<&'a str>, kind: &str, name: &str) -> AppResult<&'a str> {
    namespace
        .filter(|ns| !ns.is_empty())
        .ok_or_else(|| AppError::Message(format!("Namespace is required for {kind} '{name}'.")))
}

fn dynamic_api(
    client: Client,
    ar: &ApiResource,
    namespaced: bool,
    namespace: Option<&str>,
    name: &str,
) -> AppResult<Api<DynamicObject>> {
    if namespaced {
        let ns = require_namespace(namespace, &ar.kind, name)?;
        Ok(Api::namespaced_with(client, ns, ar))
    } else {
        Ok(Api::all_with(client, ar))
    }
}

fn normalize_object_json(
    dyn_obj: &DynamicObject,
    ar: &ApiResource,
) -> AppResult<serde_json::Value> {
    let mut value = serde_json::to_value(dyn_obj)?;
    if let Some(map) = value.as_object_mut() {
        if !map
            .get("apiVersion")
            .and_then(|v| v.as_str())
            .is_some_and(|s| !s.is_empty())
        {
            map.insert(
                "apiVersion".to_string(),
                serde_json::Value::String(ar.api_version.clone()),
            );
        }
        if !map
            .get("kind")
            .and_then(|v| v.as_str())
            .is_some_and(|s| !s.is_empty())
        {
            map.insert(
                "kind".to_string(),
                serde_json::Value::String(ar.kind.clone()),
            );
        }
    }
    Ok(value)
}

fn prepare_apply_payload(
    request: &KubeApplyRequest,
    resolved: &ResolvedResource,
) -> AppResult<serde_json::Value> {
    let mut payload = request.object.clone();
    let map = payload
        .as_object_mut()
        .ok_or_else(|| AppError::Message("Manifest payload must be a JSON object.".to_string()))?;

    map.remove("status");

    if !map
        .get("apiVersion")
        .and_then(|v| v.as_str())
        .is_some_and(|s| !s.is_empty())
    {
        map.insert(
            "apiVersion".to_string(),
            serde_json::Value::String(resolved.api_resource.api_version.clone()),
        );
    }
    if !map
        .get("kind")
        .and_then(|v| v.as_str())
        .is_some_and(|s| !s.is_empty())
    {
        map.insert(
            "kind".to_string(),
            serde_json::Value::String(resolved.api_resource.kind.clone()),
        );
    }

    let meta_value = map
        .entry("metadata".to_string())
        .or_insert_with(|| serde_json::Value::Object(serde_json::Map::new()));
    let meta = meta_value
        .as_object_mut()
        .ok_or_else(|| AppError::Message("Manifest metadata must be a JSON object.".to_string()))?;

    meta.remove("managedFields");

    match meta.get("name").and_then(|v| v.as_str()) {
        Some(existing) if !existing.is_empty() && existing != request.name => {
            return Err(AppError::Message(format!(
                "Manifest metadata.name '{existing}' does not match target '{}'.",
                request.name
            )));
        }
        _ => {
            meta.insert(
                "name".to_string(),
                serde_json::Value::String(request.name.clone()),
            );
        }
    }

    if resolved.namespaced
        && let Some(ns) = request.namespace.as_deref().filter(|s| !s.is_empty())
    {
        match meta.get("namespace").and_then(|v| v.as_str()) {
            Some(existing) if !existing.is_empty() && existing != ns => {
                return Err(AppError::Message(format!(
                    "Manifest metadata.namespace '{existing}' does not match target namespace '{ns}'."
                )));
            }
            _ => {
                meta.insert(
                    "namespace".to_string(),
                    serde_json::Value::String(ns.to_string()),
                );
            }
        }
    }

    Ok(payload)
}

/* -------------------------------- Events --------------------------------- */

async fn fetch_events_for_object(
    client: &Client,
    namespace: Option<&str>,
    namespaced: bool,
    canonical_kind: &str,
    uid: Option<&str>,
    name: &str,
    warnings: &mut Vec<String>,
) -> Vec<KubeEventDto> {
    let api: Api<Event> = if namespaced {
        match namespace.filter(|ns| !ns.is_empty()) {
            Some(ns) => Api::namespaced(client.clone(), ns),
            None => Api::all(client.clone()),
        }
    } else {
        Api::all(client.clone())
    };

    let field_selector = match uid.filter(|u| !u.is_empty()) {
        Some(uid) => format!("involvedObject.uid={uid}"),
        None => format!("involvedObject.name={name}"),
    };

    match api
        .list(&ListParams::default().fields(&field_selector))
        .await
    {
        Ok(list) => {
            let mut events: Vec<KubeEventDto> = list.items.iter().map(event_to_dto).collect();
            // Kubelet historically records Node events with `involvedObject.uid`
            // set to the Node name rather than its metadata UID; fall back to
            // kind+name when the UID query returns nothing for a Node.
            if events.is_empty() && canonical_kind == "Node" && uid.is_some() {
                let fallback_selector =
                    format!("involvedObject.kind=Node,involvedObject.name={name}");
                if let Ok(fallback) = api
                    .list(&ListParams::default().fields(&fallback_selector))
                    .await
                {
                    events = fallback.items.iter().map(event_to_dto).collect();
                }
            }
            events
        }
        Err(err) => {
            warnings.push(format!("Events unavailable: {err}"));
            Vec::new()
        }
    }
}

async fn fetch_child_pod_events(
    client: &Client,
    namespace: &str,
    pods: &[Pod],
    warnings: &mut Vec<String>,
) -> Vec<KubeEventDto> {
    if pods.is_empty() {
        return Vec::new();
    }
    let pod_uids: HashSet<&str> = pods
        .iter()
        .filter_map(|p| p.metadata.uid.as_deref().filter(|u| !u.is_empty()))
        .collect();
    let pod_names: HashSet<String> = pods.iter().map(|p| meta_name(&p.metadata)).collect();

    let api: Api<Event> = Api::namespaced(client.clone(), namespace);
    match api
        .list(&ListParams::default().fields("involvedObject.kind=Pod"))
        .await
    {
        Ok(list) => list
            .items
            .iter()
            .filter(|ev| {
                let uid_match = ev
                    .involved_object
                    .uid
                    .as_deref()
                    .is_some_and(|u| pod_uids.contains(u));
                let name_match = ev.involved_object.uid.is_none()
                    && ev
                        .involved_object
                        .name
                        .as_deref()
                        .is_some_and(|n| pod_names.contains(n));
                uid_match || name_match
            })
            .map(event_to_dto)
            .collect(),
        Err(err) => {
            warnings.push(format!("Pod events unavailable: {err}"));
            Vec::new()
        }
    }
}

fn event_to_dto(event: &Event) -> KubeEventDto {
    let source = event
        .source
        .as_ref()
        .and_then(|src| {
            let comp = src.component.as_deref().unwrap_or("").trim();
            let host = src.host.as_deref().unwrap_or("").trim();
            match (comp.is_empty(), host.is_empty()) {
                (false, false) => Some(format!("{comp}/{host}")),
                (false, true) => Some(comp.to_string()),
                (true, false) => Some(host.to_string()),
                (true, true) => None,
            }
        })
        .or_else(|| {
            let comp = event.reporting_component.as_deref().unwrap_or("").trim();
            let inst = event.reporting_instance.as_deref().unwrap_or("").trim();
            match (comp.is_empty(), inst.is_empty()) {
                (false, false) if inst != comp => Some(format!("{comp}/{inst}")),
                (false, _) => Some(comp.to_string()),
                (true, false) => Some(inst.to_string()),
                (true, true) => None,
            }
        })
        .unwrap_or_default();

    let count = event
        .count
        .or_else(|| event.series.as_ref().and_then(|s| s.count))
        .unwrap_or(1);

    let first_seen = event
        .first_timestamp
        .as_ref()
        .map(|t| t.0.to_string())
        .or_else(|| event.event_time.as_ref().map(|t| t.0.to_string()))
        .or_else(|| created_at(&event.metadata));

    let last_seen = event
        .last_timestamp
        .as_ref()
        .map(|t| t.0.to_string())
        .or_else(|| {
            event
                .series
                .as_ref()
                .and_then(|s| s.last_observed_time.as_ref())
                .map(|t| t.0.to_string())
        })
        .or_else(|| event.event_time.as_ref().map(|t| t.0.to_string()))
        .or_else(|| created_at(&event.metadata));

    KubeEventDto {
        r#type: event.type_.clone().unwrap_or_else(|| "Normal".to_string()),
        reason: event.reason.clone().unwrap_or_default(),
        message: event.message.clone().unwrap_or_default(),
        source,
        count,
        first_seen,
        last_seen,
        involved_kind: event.involved_object.kind.clone().unwrap_or_default(),
        involved_name: event.involved_object.name.clone().unwrap_or_default(),
    }
}

/// Split an RFC 3339 UTC timestamp into `(whole_seconds, fractional_digits)`
/// so `"2026-12-25T10:00:00.5Z"` sorts AFTER `"2026-12-25T10:00:00Z"` despite
/// `'.'` < `'Z'` in ASCII.
fn timestamp_sort_key(ts: Option<&str>) -> (&str, &str) {
    let Some(raw) = ts else {
        return ("", "");
    };
    let trimmed = raw.strip_suffix('Z').unwrap_or(raw);
    match trimmed.split_once('.') {
        Some((secs, frac)) => (secs, frac),
        None => (trimmed, ""),
    }
}

fn sort_events_newest_first(events: &mut [KubeEventDto]) {
    events.sort_by(|a, b| {
        let a_ts = a.last_seen.as_deref().or(a.first_seen.as_deref());
        let b_ts = b.last_seen.as_deref().or(b.first_seen.as_deref());
        timestamp_sort_key(b_ts)
            .cmp(&timestamp_sort_key(a_ts))
            .then_with(|| a.involved_name.cmp(&b.involved_name))
            .then_with(|| a.reason.cmp(&b.reason))
            .then_with(|| a.message.cmp(&b.message))
    });
}

/* --------------------- Kind-specific companion data ---------------------- */

async fn populate_deployment_related(
    client: &Client,
    ns: &str,
    name: &str,
    uid: Option<&str>,
    object: &serde_json::Value,
    related: &mut KubeObjectRelatedDto,
) -> (Vec<Pod>, Vec<KubeEventDto>) {
    let rs_api: Api<ReplicaSet> = Api::namespaced(client.clone(), ns);
    let pod_api: Api<Pod> = Api::namespaced(client.clone(), ns);
    let lp = ListParams::default();

    let (rs_res, pod_res) = tokio::join!(rs_api.list(&lp), pod_api.list(&lp));

    let owned_rs: Vec<ReplicaSet> = match rs_res {
        Ok(list) => list
            .items
            .into_iter()
            .filter(|rs| is_owned_by(&rs.metadata, "Deployment", name, uid))
            .collect(),
        Err(err) => {
            related
                .warnings
                .push(format!("ReplicaSets unavailable: {err}"));
            Vec::new()
        }
    };

    let deploy_rev = object
        .get("metadata")
        .and_then(|m| m.get("annotations"))
        .and_then(|a| a.get("deployment.kubernetes.io/revision"))
        .and_then(|v| v.as_str())
        .and_then(|s| s.parse::<i64>().ok());
    related.replica_sets = build_related_replica_sets(&owned_rs, deploy_rev);

    let rs_map: HashMap<String, Option<String>> = owned_rs
        .iter()
        .map(|rs| (meta_name(&rs.metadata), rs.metadata.uid.clone()))
        .collect();
    let rs_revs: HashMap<String, i64> = owned_rs
        .iter()
        .map(|rs| (meta_name(&rs.metadata), replica_set_revision(rs)))
        .collect();

    let owned_pods: Vec<Pod> = match pod_res {
        Ok(list) => list
            .items
            .into_iter()
            .filter(|pod| {
                controller_owner(pod.metadata.owner_references.as_ref()).is_some_and(|owner| {
                    owner.kind == "ReplicaSet"
                        && rs_map.get(&owner.name).is_some_and(|rs_uid| {
                            rs_uid
                                .as_deref()
                                .is_none_or(|u| owner.uid.is_empty() || owner.uid == u)
                        })
                })
            })
            .collect(),
        Err(err) => {
            related.warnings.push(format!("Pods unavailable: {err}"));
            Vec::new()
        }
    };

    let mut pod_rows: Vec<KubeRelatedPodDto> =
        owned_pods
            .iter()
            .map(|pod| {
                let note = controller_owner(pod.metadata.owner_references.as_ref()).map(|owner| {
                    match rs_revs.get(&owner.name).copied().filter(|&rev| rev > 0) {
                        Some(rev) => format!("rev #{rev} ({})", owner.name),
                        None => format!("RS {}", owner.name),
                    }
                });
                pod_to_related(pod, None, note)
            })
            .collect();
    pod_rows.sort_by(|a, b| a.name.cmp(&b.name));
    related.pods = pod_rows;

    let child_events = fetch_child_pod_events(client, ns, &owned_pods, &mut related.warnings).await;
    (owned_pods, child_events)
}

async fn populate_stateful_set_related(
    client: &Client,
    ns: &str,
    name: &str,
    uid: Option<&str>,
    object: &serde_json::Value,
    related: &mut KubeObjectRelatedDto,
) -> (Vec<Pod>, Vec<KubeEventDto>) {
    let sts: Option<StatefulSet> = serde_json::from_value(object.clone()).ok();
    let template_names: Vec<String> = sts
        .as_ref()
        .and_then(|s| s.spec.volume_claim_templates.as_ref())
        .map(|templates| {
            templates
                .iter()
                .map(|tpl| meta_name(&tpl.metadata))
                .filter(|n| !n.is_empty())
                .collect()
        })
        .unwrap_or_default();

    let pod_api: Api<Pod> = Api::namespaced(client.clone(), ns);
    let pvc_api: Api<PersistentVolumeClaim> = Api::namespaced(client.clone(), ns);
    let lp = ListParams::default();

    let (pod_res, pvc_res) = tokio::join!(pod_api.list(&lp), pvc_api.list(&lp));

    let mut owned_pods: Vec<Pod> = match pod_res {
        Ok(list) => list
            .items
            .into_iter()
            .filter(|pod| is_owned_by(&pod.metadata, "StatefulSet", name, uid))
            .collect(),
        Err(err) => {
            related.warnings.push(format!("Pods unavailable: {err}"));
            Vec::new()
        }
    };

    owned_pods.sort_by(|a, b| {
        let a_name = meta_name(&a.metadata);
        let b_name = meta_name(&b.metadata);
        let a_ord = stateful_set_ordinal(name, &a_name);
        let b_ord = stateful_set_ordinal(name, &b_name);
        a_ord.cmp(&b_ord).then_with(|| a_name.cmp(&b_name))
    });

    let mut mounted_pvcs: HashSet<String> = HashSet::new();
    related.pods = owned_pods
        .iter()
        .map(|pod| {
            let pod_name = meta_name(&pod.metadata);
            let index = stateful_set_ordinal(name, &pod_name).map(|ord| format!("#{ord}"));
            let pvcs = pod_mounted_pvcs(pod);
            for pvc_name in &pvcs {
                mounted_pvcs.insert(pvc_name.clone());
            }
            let note = (!pvcs.is_empty()).then(|| format!("PVC: {}", pvcs.join(", ")));
            pod_to_related(pod, index, note)
        })
        .collect();

    if let Ok(list) = pvc_res {
        let mut matched: Vec<KubeRelatedPvcDto> = list
            .items
            .iter()
            .filter(|pvc| {
                let pvc_name = meta_name(&pvc.metadata);
                mounted_pvcs.contains(&pvc_name)
                    || is_owned_by(&pvc.metadata, "StatefulSet", name, uid)
                    || template_names.iter().any(|tpl| {
                        let prefix = format!("{tpl}-{name}-");
                        pvc_name
                            .strip_prefix(&prefix)
                            .is_some_and(|suffix| suffix.parse::<u32>().is_ok())
                    })
            })
            .map(pvc_to_related)
            .collect();
        matched.sort_by(|a, b| a.name.cmp(&b.name));
        related.pvcs = matched;
    } else if let Err(err) = pvc_res {
        related
            .warnings
            .push(format!("PersistentVolumeClaims unavailable: {err}"));
    }

    let child_events = fetch_child_pod_events(client, ns, &owned_pods, &mut related.warnings).await;
    (owned_pods, child_events)
}

async fn populate_daemon_set_related(
    client: &Client,
    ns: &str,
    name: &str,
    uid: Option<&str>,
    related: &mut KubeObjectRelatedDto,
) -> (Vec<Pod>, Vec<KubeEventDto>) {
    let pod_api: Api<Pod> = Api::namespaced(client.clone(), ns);
    let node_api: Api<Node> = Api::all(client.clone());
    let lp = ListParams::default();

    let (pod_res, node_res) = tokio::join!(pod_api.list(&lp), node_api.list(&lp));

    let owned_pods: Vec<Pod> = match pod_res {
        Ok(list) => list
            .items
            .into_iter()
            .filter(|pod| is_owned_by(&pod.metadata, "DaemonSet", name, uid))
            .collect(),
        Err(err) => {
            related.warnings.push(format!("Pods unavailable: {err}"));
            Vec::new()
        }
    };

    let mut pod_rows: Vec<KubeRelatedPodDto> = owned_pods
        .iter()
        .map(|pod| pod_to_related(pod, None, None))
        .collect();
    pod_rows.sort_by(|a, b| a.name.cmp(&b.name));
    related.pods = pod_rows;

    let pod_by_node: HashMap<&str, &Pod> = owned_pods
        .iter()
        .filter_map(|pod| {
            pod.spec
                .as_ref()
                .and_then(|spec| spec.node_name.as_deref())
                .filter(|node| !node.is_empty())
                .map(|node| (node, pod))
        })
        .collect();

    match node_res {
        Ok(list) => {
            let mut nodes: Vec<KubeRelatedNodeDto> = list
                .items
                .iter()
                .map(|node| {
                    let node_name = meta_name(&node.metadata);
                    let ready = node_is_ready(node);
                    let roles = extract_node_roles(&node.metadata);
                    let os_arch = node_os_arch(node);
                    let cordoned = node
                        .spec
                        .as_ref()
                        .and_then(|s| s.unschedulable)
                        .unwrap_or(false);
                    let (pod_name, pod_state, pod_ready, note) =
                        match pod_by_node.get(node_name.as_str()) {
                            Some(pod) => {
                                let containers = pod_containers(pod);
                                let ready_count = containers.iter().filter(|c| c.ready).count();
                                let total = containers.len();
                                (
                                    Some(meta_name(&pod.metadata)),
                                    Some(pod_effective_state(pod)),
                                    Some(format!("{ready_count}/{total}")),
                                    cordoned.then(|| "Cordoned".to_string()),
                                )
                            }
                            None => {
                                let taint_count = node
                                    .spec
                                    .as_ref()
                                    .and_then(|s| s.taints.as_ref())
                                    .map_or(0, Vec::len);
                                let note = if cordoned {
                                    Some("Cordoned".to_string())
                                } else if taint_count > 0 {
                                    Some(format!(
                                        "Not scheduled ({taint_count} taint{})",
                                        if taint_count == 1 { "" } else { "s" }
                                    ))
                                } else {
                                    Some("Not scheduled".to_string())
                                };
                                (None, None, None, note)
                            }
                        };

                    KubeRelatedNodeDto {
                        name: node_name,
                        ready,
                        roles,
                        os_arch,
                        pod_name,
                        pod_state,
                        pod_ready,
                        note,
                    }
                })
                .collect();
            nodes.sort_by(|a, b| a.name.cmp(&b.name));
            related.nodes = nodes;
        }
        Err(err) => {
            related.warnings.push(format!("Nodes unavailable: {err}"));
        }
    }

    let child_events = fetch_child_pod_events(client, ns, &owned_pods, &mut related.warnings).await;
    (owned_pods, child_events)
}

async fn populate_replica_set_related(
    client: &Client,
    ns: &str,
    name: &str,
    uid: Option<&str>,
    related: &mut KubeObjectRelatedDto,
) -> (Vec<Pod>, Vec<KubeEventDto>) {
    let pod_api: Api<Pod> = Api::namespaced(client.clone(), ns);
    let owned_pods: Vec<Pod> = match pod_api.list(&ListParams::default()).await {
        Ok(list) => list
            .items
            .into_iter()
            .filter(|pod| is_owned_by(&pod.metadata, "ReplicaSet", name, uid))
            .collect(),
        Err(err) => {
            related.warnings.push(format!("Pods unavailable: {err}"));
            Vec::new()
        }
    };

    let mut rows: Vec<KubeRelatedPodDto> = owned_pods
        .iter()
        .map(|pod| pod_to_related(pod, None, None))
        .collect();
    rows.sort_by(|a, b| a.name.cmp(&b.name));
    related.pods = rows;

    let child_events = fetch_child_pod_events(client, ns, &owned_pods, &mut related.warnings).await;
    (owned_pods, child_events)
}

async fn populate_job_related(
    client: &Client,
    ns: &str,
    name: &str,
    uid: Option<&str>,
    related: &mut KubeObjectRelatedDto,
) -> (Vec<Pod>, Vec<KubeEventDto>) {
    let pod_api: Api<Pod> = Api::namespaced(client.clone(), ns);
    let owned_pods: Vec<Pod> = match pod_api.list(&ListParams::default()).await {
        Ok(list) => list
            .items
            .into_iter()
            .filter(|pod| is_owned_by(&pod.metadata, "Job", name, uid))
            .collect(),
        Err(err) => {
            related.warnings.push(format!("Pods unavailable: {err}"));
            Vec::new()
        }
    };

    let mut rows: Vec<KubeRelatedPodDto> = owned_pods
        .iter()
        .map(|pod| {
            let index = pod
                .metadata
                .annotations
                .as_ref()
                .and_then(|a| a.get("batch.kubernetes.io/job-completion-index"))
                .map(|idx| format!("#{idx}"));
            let note = pod_exit_summary(pod);
            pod_to_related(pod, index, note)
        })
        .collect();
    rows.sort_by(|a, b| a.index.cmp(&b.index).then_with(|| a.name.cmp(&b.name)));
    related.pods = rows;

    let child_events = fetch_child_pod_events(client, ns, &owned_pods, &mut related.warnings).await;
    (owned_pods, child_events)
}

async fn populate_cron_job_related(
    client: &Client,
    ns: &str,
    name: &str,
    uid: Option<&str>,
    related: &mut KubeObjectRelatedDto,
) {
    let job_api: Api<Job> = Api::namespaced(client.clone(), ns);
    match job_api.list(&ListParams::default()).await {
        Ok(list) => {
            let mut jobs: Vec<KubeRelatedJobDto> = list
                .items
                .iter()
                .filter(|job| is_owned_by(&job.metadata, "CronJob", name, uid))
                .map(job_to_related)
                .collect();
            jobs.sort_by(|a, b| {
                let a_ts = a.started_at.as_deref().or(a.completed_at.as_deref());
                let b_ts = b.started_at.as_deref().or(b.completed_at.as_deref());
                timestamp_sort_key(b_ts)
                    .cmp(&timestamp_sort_key(a_ts))
                    .then_with(|| a.name.cmp(&b.name))
            });
            related.jobs = jobs;
        }
        Err(err) => {
            related.warnings.push(format!("Jobs unavailable: {err}"));
        }
    }
}

async fn populate_service_related(
    client: &Client,
    ns: &str,
    name: &str,
    related: &mut KubeObjectRelatedDto,
) {
    let es_api: Api<EndpointSlice> = Api::namespaced(client.clone(), ns);
    let lp = ListParams::default().labels(&format!("kubernetes.io/service-name={name}"));
    match es_api.list(&lp).await {
        Ok(list) => {
            let mut endpoints = Vec::new();
            for slice in &list.items {
                let slice_name = meta_name(&slice.metadata);
                let ports = format_endpoint_ports(slice.ports.as_deref().unwrap_or(&[]));
                for ep in slice.endpoints.as_deref().unwrap_or(&[]) {
                    let ready = ep.conditions.as_ref().and_then(|c| c.ready).unwrap_or(true);
                    let serving = ep.conditions.as_ref().and_then(|c| c.serving);
                    let terminating = ep.conditions.as_ref().and_then(|c| c.terminating);
                    let target_kind = ep.target_ref.as_ref().and_then(|r| r.kind.clone());
                    let target_namespace = ep.target_ref.as_ref().and_then(|r| r.namespace.clone());
                    let target_name = ep.target_ref.as_ref().and_then(|r| r.name.clone());
                    for addr in &ep.addresses {
                        endpoints.push(KubeRelatedEndpointDto {
                            address: addr.clone(),
                            ports: ports.clone(),
                            ready,
                            serving,
                            terminating,
                            target_kind: target_kind.clone(),
                            target_namespace: target_namespace.clone(),
                            target_name: target_name.clone(),
                            node: ep.node_name.clone(),
                            zone: ep.zone.clone(),
                            slice: slice_name.clone(),
                        });
                    }
                }
            }
            endpoints.sort_by(|a, b| {
                a.address
                    .cmp(&b.address)
                    .then_with(|| a.slice.cmp(&b.slice))
            });
            related.endpoints = endpoints;
        }
        Err(err) => {
            related
                .warnings
                .push(format!("EndpointSlices unavailable: {err}"));
        }
    }
}

async fn populate_ingress_related(
    client: &Client,
    ns: &str,
    object: &serde_json::Value,
    related: &mut KubeObjectRelatedDto,
) {
    let Ok(ingress) = serde_json::from_value::<Ingress>(object.clone()) else {
        return;
    };
    let backends = ingress_backends(&ingress);
    if backends.is_empty() {
        return;
    }

    let svc_api: Api<Service> = Api::namespaced(client.clone(), ns);
    let es_api: Api<EndpointSlice> = Api::namespaced(client.clone(), ns);
    let lp = ListParams::default();

    let (svc_res, es_res) = tokio::join!(svc_api.list(&lp), es_api.list(&lp));

    let existing_services: HashSet<String> = match svc_res {
        Ok(list) => list.items.iter().map(|s| meta_name(&s.metadata)).collect(),
        Err(err) => {
            related
                .warnings
                .push(format!("Services unavailable: {err}"));
            HashSet::new()
        }
    };

    let slices: Vec<EndpointSlice> = match es_res {
        Ok(list) => list.items,
        Err(err) => {
            related
                .warnings
                .push(format!("EndpointSlices unavailable: {err}"));
            Vec::new()
        }
    };

    let mut counts: HashMap<String, (i32, i32)> = HashMap::new();
    for slice in &slices {
        let Some(svc_name) = slice
            .metadata
            .labels
            .as_ref()
            .and_then(|labels| labels.get("kubernetes.io/service-name"))
        else {
            continue;
        };
        let entry = counts.entry(svc_name.clone()).or_insert((0, 0));
        for ep in slice.endpoints.as_deref().unwrap_or(&[]) {
            let addr_count = ep.addresses.len() as i32;
            let is_ready = ep.conditions.as_ref().and_then(|c| c.ready).unwrap_or(true);
            entry.1 += addr_count;
            if is_ready {
                entry.0 += addr_count;
            }
        }
    }

    related.backend_health = backends
        .into_iter()
        .map(|service_name| {
            let exists = existing_services.contains(&service_name);
            let (ready_endpoints, total_endpoints) =
                counts.get(&service_name).copied().unwrap_or((0, 0));
            KubeBackendHealthDto {
                service_name,
                exists,
                ready_endpoints,
                total_endpoints,
            }
        })
        .collect();
}

async fn populate_network_policy_related(
    client: &Client,
    ns: &str,
    object: &serde_json::Value,
    related: &mut KubeObjectRelatedDto,
) -> Vec<Pod> {
    let Ok(policy) = serde_json::from_value::<NetworkPolicy>(object.clone()) else {
        return Vec::new();
    };
    let selector = policy
        .spec
        .as_ref()
        .and_then(|s| s.pod_selector.clone())
        .unwrap_or_default();
    let selector_desc = label_selector_text(&selector);

    let pod_api: Api<Pod> = Api::namespaced(client.clone(), ns);
    match pod_api.list(&ListParams::default()).await {
        Ok(list) => {
            let matched: Vec<Pod> = list
                .items
                .into_iter()
                .filter(|pod| label_selector_matches(&meta_labels(&pod.metadata), &selector))
                .collect();
            let mut rows: Vec<KubeRelatedPodDto> = matched
                .iter()
                .map(|pod| pod_to_related(pod, None, Some(format!("Matches: {selector_desc}"))))
                .collect();
            rows.sort_by(|a, b| a.name.cmp(&b.name));
            related.pods = rows;
            matched
        }
        Err(err) => {
            related.warnings.push(format!("Pods unavailable: {err}"));
            Vec::new()
        }
    }
}

async fn populate_pdb_related(
    client: &Client,
    ns: &str,
    object: &serde_json::Value,
    related: &mut KubeObjectRelatedDto,
) -> Vec<Pod> {
    let Ok(pdb) = serde_json::from_value::<PodDisruptionBudget>(object.clone()) else {
        return Vec::new();
    };
    // Per Kubernetes PDB semantics, a null selector matches no pods while `{}`
    // selects every pod in the namespace.
    let Some(selector) = pdb.spec.as_ref().and_then(|s| s.selector.as_ref()) else {
        return Vec::new();
    };
    let selector_desc = label_selector_text(selector);

    let pod_api: Api<Pod> = Api::namespaced(client.clone(), ns);
    match pod_api.list(&ListParams::default()).await {
        Ok(list) => {
            let matched: Vec<Pod> = list
                .items
                .into_iter()
                .filter(|pod| label_selector_matches(&meta_labels(&pod.metadata), selector))
                .collect();
            let mut rows: Vec<KubeRelatedPodDto> = matched
                .iter()
                .map(|pod| pod_to_related(pod, None, Some(format!("Matches: {selector_desc}"))))
                .collect();
            rows.sort_by(|a, b| a.name.cmp(&b.name));
            related.pods = rows;
            matched
        }
        Err(err) => {
            related.warnings.push(format!("Pods unavailable: {err}"));
            Vec::new()
        }
    }
}

async fn populate_consumers(
    client: &Client,
    ns: &str,
    target_kind: &str,
    target_name: &str,
    related: &mut KubeObjectRelatedDto,
) {
    let pod_api: Api<Pod> = Api::namespaced(client.clone(), ns);
    let deploy_api: Api<Deployment> = Api::namespaced(client.clone(), ns);
    let sts_api: Api<StatefulSet> = Api::namespaced(client.clone(), ns);
    let ds_api: Api<DaemonSet> = Api::namespaced(client.clone(), ns);
    let lp = ListParams::default();

    let (pod_res, deploy_res, sts_res, ds_res) = tokio::join!(
        pod_api.list(&lp),
        deploy_api.list(&lp),
        sts_api.list(&lp),
        ds_api.list(&lp),
    );

    let mut consumers = Vec::new();

    match pod_res {
        Ok(list) => {
            for pod in &list.items {
                if let Some(spec) = pod.spec.as_ref() {
                    extract_pod_spec_consumers(
                        "Pod",
                        ns,
                        &meta_name(&pod.metadata),
                        spec,
                        target_kind,
                        target_name,
                        &mut consumers,
                    );
                }
            }
        }
        Err(err) => related.warnings.push(format!("Pods unavailable: {err}")),
    }

    match deploy_res {
        Ok(list) => {
            for deploy in &list.items {
                if let Some(spec) = deploy.spec.template.spec.as_ref() {
                    extract_pod_spec_consumers(
                        "Deployment",
                        ns,
                        &meta_name(&deploy.metadata),
                        spec,
                        target_kind,
                        target_name,
                        &mut consumers,
                    );
                }
            }
        }
        Err(err) => related
            .warnings
            .push(format!("Deployments unavailable: {err}")),
    }

    match sts_res {
        Ok(list) => {
            for sts in &list.items {
                if let Some(spec) = sts.spec.template.spec.as_ref() {
                    extract_pod_spec_consumers(
                        "StatefulSet",
                        ns,
                        &meta_name(&sts.metadata),
                        spec,
                        target_kind,
                        target_name,
                        &mut consumers,
                    );
                }
            }
        }
        Err(err) => related
            .warnings
            .push(format!("StatefulSets unavailable: {err}")),
    }

    match ds_res {
        Ok(list) => {
            for ds in &list.items {
                if let Some(spec) = ds.spec.template.spec.as_ref() {
                    extract_pod_spec_consumers(
                        "DaemonSet",
                        ns,
                        &meta_name(&ds.metadata),
                        spec,
                        target_kind,
                        target_name,
                        &mut consumers,
                    );
                }
            }
        }
        Err(err) => related
            .warnings
            .push(format!("DaemonSets unavailable: {err}")),
    }

    if target_kind == "Secret" {
        let ing_api: Api<Ingress> = Api::namespaced(client.clone(), ns);
        let sa_api: Api<ServiceAccount> = Api::namespaced(client.clone(), ns);
        let (ing_res, sa_res) = tokio::join!(ing_api.list(&lp), sa_api.list(&lp));
        match ing_res {
            Ok(list) => {
                for ingress in &list.items {
                    extract_ingress_secret_consumers(ingress, target_name, &mut consumers);
                }
            }
            Err(err) => related
                .warnings
                .push(format!("Ingresses unavailable: {err}")),
        }
        match sa_res {
            Ok(list) => {
                for sa in &list.items {
                    extract_sa_secret_consumers(sa, target_name, &mut consumers);
                }
            }
            Err(err) => related
                .warnings
                .push(format!("ServiceAccounts unavailable: {err}")),
        }
    }

    dedup_and_sort_consumers(&mut consumers);
    related.consumers = consumers;
}

async fn populate_pvc_related(
    client: &Client,
    ns: &str,
    name: &str,
    object: &serde_json::Value,
    related: &mut KubeObjectRelatedDto,
) {
    let volume_name = serde_json::from_value::<PersistentVolumeClaim>(object.clone())
        .ok()
        .and_then(|pvc| pvc.spec)
        .and_then(|spec| spec.volume_name)
        .filter(|v| !v.is_empty());

    if let Some(pv_name) = volume_name {
        let pv_api: Api<PersistentVolume> = Api::all(client.clone());
        match pv_api.get(&pv_name).await {
            Ok(pv) => match serde_json::to_value(&pv) {
                Ok(val) => related.bound_pv = Some(val),
                Err(err) => related
                    .warnings
                    .push(format!("Failed to serialize PV '{pv_name}': {err}")),
            },
            Err(err) => related.warnings.push(format!(
                "Bound PersistentVolume '{pv_name}' unavailable: {err}"
            )),
        }
    }

    populate_consumers(client, ns, "PVC", name, related).await;
}

async fn populate_pv_related(
    client: &Client,
    object: &serde_json::Value,
    related: &mut KubeObjectRelatedDto,
) {
    let Ok(pv) = serde_json::from_value::<PersistentVolume>(object.clone()) else {
        return;
    };
    let Some(claim_ref) = pv.spec.and_then(|spec| spec.claim_ref) else {
        return;
    };
    let (Some(ns), Some(claim_name)) = (
        claim_ref.namespace.filter(|s| !s.is_empty()),
        claim_ref.name.filter(|s| !s.is_empty()),
    ) else {
        return;
    };

    let pvc_api: Api<PersistentVolumeClaim> = Api::namespaced(client.clone(), &ns);
    match pvc_api.get(&claim_name).await {
        Ok(pvc) => related.pvcs.push(pvc_to_related(&pvc)),
        Err(err) => related
            .warnings
            .push(format!("Bound PVC '{ns}/{claim_name}' unavailable: {err}")),
    }
}

async fn populate_storage_class_related(
    client: &Client,
    sc_name: &str,
    related: &mut KubeObjectRelatedDto,
) {
    let pvc_api: Api<PersistentVolumeClaim> = Api::all(client.clone());
    match pvc_api.list(&ListParams::default()).await {
        Ok(list) => {
            let mut pvcs: Vec<KubeRelatedPvcDto> = list
                .items
                .iter()
                .filter(|pvc| pvc_storage_class(pvc).as_deref() == Some(sc_name))
                .map(pvc_to_related)
                .collect();
            pvcs.sort_by(|a, b| (&a.namespace, &a.name).cmp(&(&b.namespace, &b.name)));
            related.pvcs = pvcs;
        }
        Err(err) => {
            related
                .warnings
                .push(format!("PersistentVolumeClaims unavailable: {err}"));
        }
    }
}

async fn populate_service_account_related(
    client: &Client,
    ns: &str,
    name: &str,
    related: &mut KubeObjectRelatedDto,
) {
    populate_consumers(client, ns, "ServiceAccount", name, related).await;

    let rb_api: Api<RoleBinding> = Api::namespaced(client.clone(), ns);
    let crb_api: Api<ClusterRoleBinding> = Api::all(client.clone());
    let lp = ListParams::default();

    let (rb_res, crb_res) = tokio::join!(rb_api.list(&lp), crb_api.list(&lp));

    let mut role_cache: HashMap<(String, String, String), Vec<KubeRbacRuleDto>> = HashMap::new();

    match rb_res {
        Ok(list) => {
            for rb in &list.items {
                let matches_sa = rb.subjects.as_deref().unwrap_or(&[]).iter().any(|subj| {
                    subj.kind == "ServiceAccount"
                        && subj.name == name
                        && subj.namespace.as_deref().unwrap_or(ns) == ns
                });
                if !matches_sa {
                    continue;
                }
                let rules = resolve_role_rules(
                    client,
                    &rb.role_ref.kind,
                    &rb.role_ref.name,
                    Some(ns),
                    &mut role_cache,
                    &mut related.warnings,
                )
                .await;
                related.role_bindings.push(KubeRelatedRoleBindingDto {
                    kind: "RoleBinding".to_string(),
                    namespace: Some(ns.to_string()),
                    name: meta_name(&rb.metadata),
                    role_kind: rb.role_ref.kind.clone(),
                    role_name: rb.role_ref.name.clone(),
                    subjects: rbac_subjects_to_dto(rb.subjects.as_deref().unwrap_or(&[])),
                    rules,
                });
            }
        }
        Err(err) => related
            .warnings
            .push(format!("RoleBindings unavailable: {err}")),
    }

    match crb_res {
        Ok(list) => {
            for crb in &list.items {
                let matches_sa = crb.subjects.as_deref().unwrap_or(&[]).iter().any(|subj| {
                    subj.kind == "ServiceAccount"
                        && subj.name == name
                        && subj.namespace.as_deref() == Some(ns)
                });
                if !matches_sa {
                    continue;
                }
                let rules = resolve_role_rules(
                    client,
                    &crb.role_ref.kind,
                    &crb.role_ref.name,
                    None,
                    &mut role_cache,
                    &mut related.warnings,
                )
                .await;
                related.role_bindings.push(KubeRelatedRoleBindingDto {
                    kind: "ClusterRoleBinding".to_string(),
                    namespace: None,
                    name: meta_name(&crb.metadata),
                    role_kind: crb.role_ref.kind.clone(),
                    role_name: crb.role_ref.name.clone(),
                    subjects: rbac_subjects_to_dto(crb.subjects.as_deref().unwrap_or(&[])),
                    rules,
                });
            }
        }
        Err(err) => related
            .warnings
            .push(format!("ClusterRoleBindings unavailable: {err}")),
    }

    related
        .role_bindings
        .sort_by(|a, b| (&a.kind, &a.namespace, &a.name).cmp(&(&b.kind, &b.namespace, &b.name)));
}

async fn populate_role_related(
    client: &Client,
    ns: &str,
    name: &str,
    object: &serde_json::Value,
    related: &mut KubeObjectRelatedDto,
) {
    let rules = serde_json::from_value::<Role>(object.clone())
        .ok()
        .and_then(|role| role.rules)
        .map(|r| rbac_rules_to_dto(&r))
        .unwrap_or_default();

    let rb_api: Api<RoleBinding> = Api::namespaced(client.clone(), ns);
    match rb_api.list(&ListParams::default()).await {
        Ok(list) => {
            for rb in &list.items {
                if rb.role_ref.kind == "Role" && rb.role_ref.name == name {
                    related.role_bindings.push(KubeRelatedRoleBindingDto {
                        kind: "RoleBinding".to_string(),
                        namespace: Some(ns.to_string()),
                        name: meta_name(&rb.metadata),
                        role_kind: rb.role_ref.kind.clone(),
                        role_name: rb.role_ref.name.clone(),
                        subjects: rbac_subjects_to_dto(rb.subjects.as_deref().unwrap_or(&[])),
                        rules: rules.clone(),
                    });
                }
            }
            related.role_bindings.sort_by(|a, b| a.name.cmp(&b.name));
        }
        Err(err) => related
            .warnings
            .push(format!("RoleBindings unavailable: {err}")),
    }
}

async fn populate_cluster_role_related(
    client: &Client,
    name: &str,
    object: &serde_json::Value,
    related: &mut KubeObjectRelatedDto,
) {
    let rules = serde_json::from_value::<ClusterRole>(object.clone())
        .ok()
        .and_then(|role| role.rules)
        .map(|r| rbac_rules_to_dto(&r))
        .unwrap_or_default();

    let crb_api: Api<ClusterRoleBinding> = Api::all(client.clone());
    let rb_api: Api<RoleBinding> = Api::all(client.clone());
    let lp = ListParams::default();

    let (crb_res, rb_res) = tokio::join!(crb_api.list(&lp), rb_api.list(&lp));

    match crb_res {
        Ok(list) => {
            for crb in &list.items {
                if crb.role_ref.kind == "ClusterRole" && crb.role_ref.name == name {
                    related.role_bindings.push(KubeRelatedRoleBindingDto {
                        kind: "ClusterRoleBinding".to_string(),
                        namespace: None,
                        name: meta_name(&crb.metadata),
                        role_kind: crb.role_ref.kind.clone(),
                        role_name: crb.role_ref.name.clone(),
                        subjects: rbac_subjects_to_dto(crb.subjects.as_deref().unwrap_or(&[])),
                        rules: rules.clone(),
                    });
                }
            }
        }
        Err(err) => related
            .warnings
            .push(format!("ClusterRoleBindings unavailable: {err}")),
    }

    match rb_res {
        Ok(list) => {
            for rb in &list.items {
                if rb.role_ref.kind == "ClusterRole" && rb.role_ref.name == name {
                    related.role_bindings.push(KubeRelatedRoleBindingDto {
                        kind: "RoleBinding".to_string(),
                        namespace: rb.metadata.namespace.clone(),
                        name: meta_name(&rb.metadata),
                        role_kind: rb.role_ref.kind.clone(),
                        role_name: rb.role_ref.name.clone(),
                        subjects: rbac_subjects_to_dto(rb.subjects.as_deref().unwrap_or(&[])),
                        rules: rules.clone(),
                    });
                }
            }
        }
        Err(err) => related
            .warnings
            .push(format!("RoleBindings unavailable: {err}")),
    }

    related
        .role_bindings
        .sort_by(|a, b| (&a.kind, &a.namespace, &a.name).cmp(&(&b.kind, &b.namespace, &b.name)));
}

async fn populate_role_binding_related(
    client: &Client,
    ns: &str,
    object: &serde_json::Value,
    related: &mut KubeObjectRelatedDto,
) {
    let Ok(rb) = serde_json::from_value::<RoleBinding>(object.clone()) else {
        return;
    };
    let mut cache = HashMap::new();
    let rules = resolve_role_rules(
        client,
        &rb.role_ref.kind,
        &rb.role_ref.name,
        Some(ns),
        &mut cache,
        &mut related.warnings,
    )
    .await;
    related.role_bindings.push(KubeRelatedRoleBindingDto {
        kind: "RoleBinding".to_string(),
        namespace: Some(ns.to_string()),
        name: meta_name(&rb.metadata),
        role_kind: rb.role_ref.kind,
        role_name: rb.role_ref.name,
        subjects: rbac_subjects_to_dto(rb.subjects.as_deref().unwrap_or(&[])),
        rules,
    });
}

async fn populate_cluster_role_binding_related(
    client: &Client,
    object: &serde_json::Value,
    related: &mut KubeObjectRelatedDto,
) {
    let Ok(crb) = serde_json::from_value::<ClusterRoleBinding>(object.clone()) else {
        return;
    };
    let mut cache = HashMap::new();
    let rules = resolve_role_rules(
        client,
        &crb.role_ref.kind,
        &crb.role_ref.name,
        None,
        &mut cache,
        &mut related.warnings,
    )
    .await;
    related.role_bindings.push(KubeRelatedRoleBindingDto {
        kind: "ClusterRoleBinding".to_string(),
        namespace: None,
        name: meta_name(&crb.metadata),
        role_kind: crb.role_ref.kind,
        role_name: crb.role_ref.name,
        subjects: rbac_subjects_to_dto(crb.subjects.as_deref().unwrap_or(&[])),
        rules,
    });
}

async fn resolve_role_rules(
    client: &Client,
    role_kind: &str,
    role_name: &str,
    binding_ns: Option<&str>,
    cache: &mut HashMap<(String, String, String), Vec<KubeRbacRuleDto>>,
    warnings: &mut Vec<String>,
) -> Vec<KubeRbacRuleDto> {
    let ns_key = if role_kind == "Role" {
        binding_ns.unwrap_or("").to_string()
    } else {
        String::new()
    };
    let key = (role_kind.to_string(), ns_key, role_name.to_string());
    if let Some(cached) = cache.get(&key) {
        return cached.clone();
    }

    let rules = match role_kind {
        "Role" => match binding_ns {
            Some(ns) => {
                let api: Api<Role> = Api::namespaced(client.clone(), ns);
                match api.get(role_name).await {
                    Ok(role) => rbac_rules_to_dto(role.rules.as_deref().unwrap_or(&[])),
                    Err(err) => {
                        warnings.push(format!("Role '{ns}/{role_name}' unavailable: {err}"));
                        Vec::new()
                    }
                }
            }
            None => Vec::new(),
        },
        "ClusterRole" => {
            let api: Api<ClusterRole> = Api::all(client.clone());
            match api.get(role_name).await {
                Ok(role) => rbac_rules_to_dto(role.rules.as_deref().unwrap_or(&[])),
                Err(err) => {
                    warnings.push(format!("ClusterRole '{role_name}' unavailable: {err}"));
                    Vec::new()
                }
            }
        }
        _ => Vec::new(),
    };

    cache.insert(key, rules.clone());
    rules
}

async fn list_kind_inventory<K>(
    client: &Client,
    ns: &str,
    canonical_kind: &'static str,
) -> Result<KubeNamespaceKindCountDto, String>
where
    K: kube::Resource<Scope = k8s_openapi::NamespaceResourceScope>
        + Clone
        + DeserializeOwned
        + std::fmt::Debug
        + 'static,
    K::DynamicType: Default,
{
    let api: Api<K> = Api::namespaced(client.clone(), ns);
    let list = api
        .list_metadata(&ListParams::default())
        .await
        .map_err(|err| format!("{canonical_kind} inventory unavailable: {err}"))?;
    let mut names: Vec<String> = list
        .items
        .iter()
        .map(|item| meta_name(&item.metadata))
        .filter(|name| !name.is_empty())
        .collect();
    names.sort();
    let count = names.len() as i32;
    let sample_names = names.into_iter().take(INVENTORY_SAMPLE_LIMIT).collect();
    Ok(KubeNamespaceKindCountDto {
        kind: canonical_kind.to_string(),
        count,
        sample_names,
    })
}

async fn populate_namespace_related(client: &Client, ns: &str, related: &mut KubeObjectRelatedDto) {
    let rq_api: Api<ResourceQuota> = Api::namespaced(client.clone(), ns);
    let lr_api: Api<LimitRange> = Api::namespaced(client.clone(), ns);
    let lp = ListParams::default();

    let (
        rq_res,
        lr_res,
        pods,
        deploys,
        stss,
        dss,
        jobs,
        cjs,
        svcs,
        ings,
        cms,
        secs,
        pvcs,
        nps,
        hpas,
        pdbs,
    ) = tokio::join!(
        rq_api.list(&lp),
        lr_api.list(&lp),
        list_kind_inventory::<Pod>(client, ns, "Pod"),
        list_kind_inventory::<Deployment>(client, ns, "Deployment"),
        list_kind_inventory::<StatefulSet>(client, ns, "StatefulSet"),
        list_kind_inventory::<DaemonSet>(client, ns, "DaemonSet"),
        list_kind_inventory::<Job>(client, ns, "Job"),
        list_kind_inventory::<CronJob>(client, ns, "CronJob"),
        list_kind_inventory::<Service>(client, ns, "Service"),
        list_kind_inventory::<Ingress>(client, ns, "Ingress"),
        list_kind_inventory::<ConfigMap>(client, ns, "ConfigMap"),
        list_kind_inventory::<Secret>(client, ns, "Secret"),
        list_kind_inventory::<PersistentVolumeClaim>(client, ns, "PVC"),
        list_kind_inventory::<NetworkPolicy>(client, ns, "NetworkPolicy"),
        list_kind_inventory::<HorizontalPodAutoscaler>(client, ns, "HPA"),
        list_kind_inventory::<PodDisruptionBudget>(client, ns, "PDB"),
    );

    match rq_res {
        Ok(list) => {
            related.quotas = list
                .items
                .iter()
                .filter_map(|rq| serde_json::to_value(rq).ok())
                .collect();
        }
        Err(err) => related
            .warnings
            .push(format!("ResourceQuotas unavailable: {err}")),
    }

    match lr_res {
        Ok(list) => {
            related.limit_ranges = list
                .items
                .iter()
                .filter_map(|lr| serde_json::to_value(lr).ok())
                .collect();
        }
        Err(err) => related
            .warnings
            .push(format!("LimitRanges unavailable: {err}")),
    }

    for entry in [
        pods, deploys, stss, dss, jobs, cjs, svcs, ings, cms, secs, pvcs, nps, hpas, pdbs,
    ] {
        match entry {
            Ok(row) if row.count > 0 => related.namespace_inventory.push(row),
            Ok(_) => {}
            Err(warning) => related.warnings.push(warning),
        }
    }
}

async fn populate_node_related(
    client: &Client,
    node_name: &str,
    related: &mut KubeObjectRelatedDto,
) -> Vec<Pod> {
    let pod_api: Api<Pod> = Api::all(client.clone());
    let lp = ListParams::default().fields(&format!("spec.nodeName={node_name}"));
    match pod_api.list(&lp).await {
        Ok(list) => {
            let mut rows: Vec<KubeRelatedPodDto> = list
                .items
                .iter()
                .map(|pod| pod_to_related(pod, None, None))
                .collect();
            rows.sort_by(|a, b| (&a.namespace, &a.name).cmp(&(&b.namespace, &b.name)));
            related.pods = rows;
            list.items
        }
        Err(err) => {
            related.warnings.push(format!("Pods unavailable: {err}"));
            Vec::new()
        }
    }
}

/* -------------------------- Neighborhood graph --------------------------- */

struct NeighborhoodGraph {
    nodes: Vec<KubeNodeDto>,
    node_ids: HashSet<String>,
    edges: Vec<KubeEdgeDto>,
    edge_keys: BTreeSet<String>,
}

impl NeighborhoodGraph {
    fn new() -> Self {
        Self {
            nodes: Vec::new(),
            node_ids: HashSet::new(),
            edges: Vec::new(),
            edge_keys: BTreeSet::new(),
        }
    }

    fn add_node(&mut self, node: KubeNodeDto) {
        if self.node_ids.insert(node.id.clone()) {
            self.nodes.push(node);
        }
    }

    fn add_stub(
        &mut self,
        kind: &str,
        namespace: &str,
        name: &str,
        subtitle: Option<String>,
        state: Option<String>,
    ) -> String {
        let id = node_id(kind, namespace, name);
        if self.node_ids.insert(id.clone()) {
            self.nodes.push(KubeNodeDto {
                id: id.clone(),
                namespace: namespace.to_string(),
                kind: kind.to_string(),
                name: name.to_string(),
                created_at: None,
                state,
                ready: None,
                desired: None,
                restarts: None,
                node: None,
                subtitle,
                details: Vec::new(),
                containers: Vec::new(),
            });
        }
        id
    }

    fn add_edge(&mut self, from: String, to: String, family: KubeEdgeFamily, mechanism: &str) {
        if from == to {
            return;
        }
        let key = format!("{from}->{to}:{family:?}");
        if self.edge_keys.insert(key) {
            self.edges.push(KubeEdgeDto {
                from,
                to,
                family,
                mechanism: mechanism.to_string(),
            });
        }
    }
}

fn build_neighborhood_graph(
    canonical_kind: &str,
    ns: &str,
    name: &str,
    dyn_obj: &DynamicObject,
    object: &serde_json::Value,
    related_pods: &[Pod],
    related: &mut KubeObjectRelatedDto,
) {
    let mut graph = NeighborhoodGraph::new();
    let center = build_center_node(canonical_kind, ns, name, dyn_obj, object);
    let center_id = center.id.clone();
    graph.add_node(center);

    // Direct ownerReferences for any kind.
    for owner in dyn_obj.metadata.owner_references.as_deref().unwrap_or(&[]) {
        let owner_kind = short_kind(&owner.kind);
        let owner_ns = if is_cluster_scoped_kind(&owner_kind) {
            ""
        } else {
            ns
        };
        let owner_id = graph.add_stub(&owner_kind, owner_ns, &owner.name, None, None);
        graph.add_edge(
            owner_id,
            center_id.clone(),
            KubeEdgeFamily::Own,
            "ownerReference",
        );
    }

    match canonical_kind {
        "Deployment" => {
            for pod in related_pods.iter().take(MAX_GRAPH_NEIGHBORS) {
                let pnode = pod_node(pod);
                let pid = pnode.id.clone();
                graph.add_node(pnode);
                graph.add_edge(
                    center_id.clone(),
                    pid,
                    KubeEdgeFamily::Own,
                    "via ReplicaSet",
                );
            }
            if let Ok(deploy) = serde_json::from_value::<Deployment>(object.clone())
                && let Some(spec) = deploy.spec.template.spec.as_ref()
            {
                add_pod_spec_graph_refs(&mut graph, &center_id, ns, spec);
            }
        }
        "StatefulSet" => {
            for pod in related_pods.iter().take(MAX_GRAPH_NEIGHBORS) {
                let pnode = pod_node(pod);
                let pid = pnode.id.clone();
                graph.add_node(pnode);
                graph.add_edge(
                    center_id.clone(),
                    pid,
                    KubeEdgeFamily::Own,
                    "ownerReference",
                );
            }
            for pvc in related.pvcs.iter().take(MAX_GRAPH_NEIGHBORS) {
                let pvc_id = graph.add_stub(
                    "PVC",
                    &pvc.namespace,
                    &pvc.name,
                    Some(format!("{} · {}", pvc.requested, pvc.phase)),
                    Some(pvc.phase.clone()),
                );
                graph.add_edge(
                    center_id.clone(),
                    pvc_id,
                    KubeEdgeFamily::Use,
                    "volumeClaimTemplates",
                );
            }
            if let Ok(sts) = serde_json::from_value::<StatefulSet>(object.clone()) {
                if let Some(svc_name) = sts.spec.service_name.as_deref().filter(|s| !s.is_empty()) {
                    let svc_id = graph.add_stub("Service", ns, svc_name, None, None);
                    graph.add_edge(
                        svc_id,
                        center_id.clone(),
                        KubeEdgeFamily::Target,
                        "serviceName",
                    );
                }
                if let Some(spec) = sts.spec.template.spec.as_ref() {
                    add_pod_spec_graph_refs(&mut graph, &center_id, ns, spec);
                }
            }
        }
        "DaemonSet" => {
            for pod in related_pods.iter().take(MAX_GRAPH_NEIGHBORS) {
                let pnode = pod_node(pod);
                let pid = pnode.id.clone();
                graph.add_node(pnode);
                graph.add_edge(
                    center_id.clone(),
                    pid,
                    KubeEdgeFamily::Own,
                    "ownerReference",
                );
            }
            if let Ok(ds) = serde_json::from_value::<DaemonSet>(object.clone())
                && let Some(spec) = ds.spec.template.spec.as_ref()
            {
                add_pod_spec_graph_refs(&mut graph, &center_id, ns, spec);
            }
        }
        "ReplicaSet" => {
            for pod in related_pods.iter().take(MAX_GRAPH_NEIGHBORS) {
                let pnode = pod_node(pod);
                let pid = pnode.id.clone();
                graph.add_node(pnode);
                graph.add_edge(
                    center_id.clone(),
                    pid,
                    KubeEdgeFamily::Own,
                    "ownerReference",
                );
            }
            if let Ok(rs) = serde_json::from_value::<ReplicaSet>(object.clone())
                && let Some(spec) = rs.spec.template.as_ref().and_then(|t| t.spec.as_ref())
            {
                add_pod_spec_graph_refs(&mut graph, &center_id, ns, spec);
            }
        }
        "Job" => {
            for pod in related_pods.iter().take(MAX_GRAPH_NEIGHBORS) {
                let pnode = pod_node(pod);
                let pid = pnode.id.clone();
                graph.add_node(pnode);
                graph.add_edge(
                    center_id.clone(),
                    pid,
                    KubeEdgeFamily::Own,
                    "ownerReference",
                );
            }
            if let Ok(job) = serde_json::from_value::<Job>(object.clone())
                && let Some(spec) = job.spec.as_ref().and_then(|s| s.template.spec.as_ref())
            {
                add_pod_spec_graph_refs(&mut graph, &center_id, ns, spec);
            }
        }
        "CronJob" => {
            for job in related.jobs.iter().take(MAX_GRAPH_NEIGHBORS) {
                let job_id = graph.add_stub(
                    "Job",
                    ns,
                    &job.name,
                    Some(format!("{}/{} complete", job.succeeded, job.desired)),
                    Some(job.status.clone()),
                );
                graph.add_edge(
                    center_id.clone(),
                    job_id,
                    KubeEdgeFamily::Own,
                    "ownerReference",
                );
            }
        }
        "Pod" => {
            if let Ok(pod) = serde_json::from_value::<Pod>(object.clone())
                && let Some(spec) = pod.spec.as_ref()
            {
                if let Some(node_name) = spec.node_name.as_deref().filter(|s| !s.is_empty()) {
                    let nid = graph.add_stub("Node", "", node_name, None, None);
                    graph.add_edge(center_id.clone(), nid, KubeEdgeFamily::Use, "nodeName");
                }
                add_pod_spec_graph_refs(&mut graph, &center_id, ns, spec);
            }
        }
        "Service" => {
            for ep in related.endpoints.iter().take(MAX_GRAPH_NEIGHBORS) {
                if let (Some(tk), Some(tn)) = (&ep.target_kind, &ep.target_name) {
                    let target_kind = short_kind(tk);
                    let target_ns = ep.target_namespace.as_deref().unwrap_or(ns);
                    let state = Some(if ep.ready { "Ready" } else { "NotReady" }.to_string());
                    let tid = graph.add_stub(
                        &target_kind,
                        target_ns,
                        tn,
                        Some(ep.address.clone()),
                        state,
                    );
                    graph.add_edge(center_id.clone(), tid, KubeEdgeFamily::Target, "endpoint");
                }
            }
        }
        "Ingress" => {
            for bh in &related.backend_health {
                let subtitle = if bh.exists {
                    format!("{}/{} ready", bh.ready_endpoints, bh.total_endpoints)
                } else {
                    "missing".to_string()
                };
                let state = (!bh.exists).then(|| "Missing".to_string());
                let sid = graph.add_stub("Service", ns, &bh.service_name, Some(subtitle), state);
                graph.add_edge(
                    center_id.clone(),
                    sid,
                    KubeEdgeFamily::Target,
                    "backend service",
                );
            }
            if let Ok(ingress) = serde_json::from_value::<Ingress>(object.clone()) {
                for tls in ingress
                    .spec
                    .as_ref()
                    .and_then(|s| s.tls.as_deref())
                    .unwrap_or(&[])
                {
                    if let Some(secret_name) = tls.secret_name.as_deref().filter(|s| !s.is_empty())
                    {
                        let sec_id = graph.add_stub("Secret", ns, secret_name, None, None);
                        graph.add_edge(
                            center_id.clone(),
                            sec_id,
                            KubeEdgeFamily::Use,
                            "TLS termination",
                        );
                    }
                }
            }
        }
        "NetworkPolicy" => {
            for pod in related_pods.iter().take(MAX_GRAPH_NEIGHBORS) {
                let pnode = pod_node(pod);
                let pid = pnode.id.clone();
                graph.add_node(pnode);
                graph.add_edge(
                    center_id.clone(),
                    pid,
                    KubeEdgeFamily::Target,
                    "podSelector",
                );
            }
        }
        "PDB" => {
            for pod in related_pods.iter().take(MAX_GRAPH_NEIGHBORS) {
                let pnode = pod_node(pod);
                let pid = pnode.id.clone();
                graph.add_node(pnode);
                graph.add_edge(center_id.clone(), pid, KubeEdgeFamily::Target, "selector");
            }
        }
        "HPA" => {
            if let Ok(hpa) = serde_json::from_value::<HorizontalPodAutoscaler>(object.clone()) {
                let target = &hpa.spec.scale_target_ref;
                let target_kind = short_kind(&target.kind);
                let tid = graph.add_stub(&target_kind, ns, &target.name, None, None);
                graph.add_edge(
                    center_id.clone(),
                    tid,
                    KubeEdgeFamily::Target,
                    "scaleTargetRef",
                );
            }
        }
        "ConfigMap" | "Secret" => {
            for consumer in related.consumers.iter().take(MAX_GRAPH_NEIGHBORS) {
                let cid = graph.add_stub(
                    &consumer.kind,
                    &consumer.namespace,
                    &consumer.name,
                    None,
                    None,
                );
                graph.add_edge(
                    cid,
                    center_id.clone(),
                    KubeEdgeFamily::Use,
                    &consumer.mechanism,
                );
            }
        }
        "PVC" => {
            for consumer in related.consumers.iter().take(MAX_GRAPH_NEIGHBORS) {
                let cid = graph.add_stub(
                    &consumer.kind,
                    &consumer.namespace,
                    &consumer.name,
                    None,
                    None,
                );
                graph.add_edge(
                    cid,
                    center_id.clone(),
                    KubeEdgeFamily::Use,
                    &consumer.mechanism,
                );
            }
            if let Ok(pvc) = serde_json::from_value::<PersistentVolumeClaim>(object.clone()) {
                if let Some(pv_name) = pvc
                    .spec
                    .as_ref()
                    .and_then(|s| s.volume_name.as_deref())
                    .filter(|s| !s.is_empty())
                {
                    let pvid = graph.add_stub("PV", "", pv_name, None, None);
                    graph.add_edge(center_id.clone(), pvid, KubeEdgeFamily::Use, "volumeName");
                }
                if let Some(sc_name) = pvc_storage_class(&pvc) {
                    let scid = graph.add_stub("StorageClass", "", &sc_name, None, None);
                    graph.add_edge(
                        center_id.clone(),
                        scid,
                        KubeEdgeFamily::Use,
                        "storageClassName",
                    );
                }
            }
        }
        "PV" => {
            if let Ok(pv) = serde_json::from_value::<PersistentVolume>(object.clone())
                && let Some(spec) = pv.spec.as_ref()
            {
                if let Some(claim) = spec.claim_ref.as_ref()
                    && let Some(claim_name) = claim.name.as_deref().filter(|s| !s.is_empty())
                {
                    let claim_ns = claim.namespace.as_deref().unwrap_or("");
                    let pvc_id = graph.add_stub("PVC", claim_ns, claim_name, None, None);
                    graph.add_edge(pvc_id, center_id.clone(), KubeEdgeFamily::Use, "claimRef");
                }
                if let Some(sc_name) = spec.storage_class_name.as_deref().filter(|s| !s.is_empty())
                {
                    let scid = graph.add_stub("StorageClass", "", sc_name, None, None);
                    graph.add_edge(
                        center_id.clone(),
                        scid,
                        KubeEdgeFamily::Use,
                        "storageClassName",
                    );
                }
            }
        }
        "StorageClass" => {
            for pvc in related.pvcs.iter().take(MAX_GRAPH_NEIGHBORS) {
                let pvc_id = graph.add_stub(
                    "PVC",
                    &pvc.namespace,
                    &pvc.name,
                    Some(format!("{} · {}", pvc.requested, pvc.phase)),
                    Some(pvc.phase.clone()),
                );
                graph.add_edge(
                    pvc_id,
                    center_id.clone(),
                    KubeEdgeFamily::Use,
                    "storageClassName",
                );
            }
        }
        "ServiceAccount" => {
            for consumer in related.consumers.iter().take(MAX_GRAPH_NEIGHBORS) {
                let cid = graph.add_stub(
                    &consumer.kind,
                    &consumer.namespace,
                    &consumer.name,
                    None,
                    None,
                );
                graph.add_edge(
                    cid,
                    center_id.clone(),
                    KubeEdgeFamily::Use,
                    &consumer.mechanism,
                );
            }
            if let Ok(sa) = serde_json::from_value::<ServiceAccount>(object.clone()) {
                for pull in sa.image_pull_secrets.as_deref().unwrap_or(&[]) {
                    if !pull.name.is_empty() {
                        let sid = graph.add_stub("Secret", ns, &pull.name, None, None);
                        graph.add_edge(
                            center_id.clone(),
                            sid,
                            KubeEdgeFamily::Use,
                            "imagePullSecrets",
                        );
                    }
                }
            }
            for rb in related.role_bindings.iter().take(MAX_GRAPH_NEIGHBORS) {
                let rb_ns = rb.namespace.as_deref().unwrap_or("");
                let rbid = graph.add_stub(&rb.kind, rb_ns, &rb.name, None, None);
                graph.add_edge(
                    rbid.clone(),
                    center_id.clone(),
                    KubeEdgeFamily::Target,
                    "subject",
                );
                let role_ns = if rb.role_kind == "Role" { rb_ns } else { "" };
                let rid = graph.add_stub(&rb.role_kind, role_ns, &rb.role_name, None, None);
                graph.add_edge(rbid, rid, KubeEdgeFamily::Use, "roleRef");
            }
        }
        "Role" | "ClusterRole" => {
            for rb in related.role_bindings.iter().take(MAX_GRAPH_NEIGHBORS) {
                let rb_ns = rb.namespace.as_deref().unwrap_or("");
                let rbid = graph.add_stub(&rb.kind, rb_ns, &rb.name, None, None);
                graph.add_edge(rbid, center_id.clone(), KubeEdgeFamily::Use, "roleRef");
            }
        }
        "RoleBinding" | "ClusterRoleBinding" => {
            if let Some(rb) = related.role_bindings.first() {
                let rb_ns = rb.namespace.as_deref().unwrap_or("");
                let role_ns = if rb.role_kind == "Role" { rb_ns } else { "" };
                let rid = graph.add_stub(&rb.role_kind, role_ns, &rb.role_name, None, None);
                graph.add_edge(center_id.clone(), rid, KubeEdgeFamily::Use, "roleRef");
                for subj in rb.subjects.iter().take(MAX_GRAPH_NEIGHBORS) {
                    if subj.kind == "ServiceAccount" {
                        let subj_ns = subj.namespace.as_deref().unwrap_or(rb_ns);
                        let sid = graph.add_stub("ServiceAccount", subj_ns, &subj.name, None, None);
                        graph.add_edge(center_id.clone(), sid, KubeEdgeFamily::Target, "subject");
                    }
                }
            }
        }
        "Node" => {
            for pod in related_pods.iter().take(MAX_GRAPH_NEIGHBORS) {
                let pnode = pod_node(pod);
                let pid = pnode.id.clone();
                graph.add_node(pnode);
                graph.add_edge(pid, center_id.clone(), KubeEdgeFamily::Use, "nodeName");
            }
        }
        "Namespace" => {
            for rq in related.quotas.iter().take(MAX_GRAPH_NEIGHBORS / 2) {
                if let Some(qname) = rq
                    .get("metadata")
                    .and_then(|m| m.get("name"))
                    .and_then(|n| n.as_str())
                {
                    let qid = graph.add_stub("ResourceQuota", name, qname, None, None);
                    graph.add_edge(center_id.clone(), qid, KubeEdgeFamily::Own, "namespace");
                }
            }
            for lr in related.limit_ranges.iter().take(MAX_GRAPH_NEIGHBORS / 2) {
                if let Some(lname) = lr
                    .get("metadata")
                    .and_then(|m| m.get("name"))
                    .and_then(|n| n.as_str())
                {
                    let lid = graph.add_stub("LimitRange", name, lname, None, None);
                    graph.add_edge(center_id.clone(), lid, KubeEdgeFamily::Own, "namespace");
                }
            }
        }
        _ => {}
    }

    related.graph_nodes = graph.nodes;
    related.graph_edges = graph.edges;
}

fn add_pod_spec_graph_refs(graph: &mut NeighborhoodGraph, from_id: &str, ns: &str, spec: &PodSpec) {
    let mut refs: Vec<(&'static str, String, &'static str)> = Vec::new();
    if let Some(sa) = spec
        .service_account_name
        .as_deref()
        .or(spec.service_account.as_deref())
        && !sa.is_empty()
        && sa != "default"
    {
        refs.push(("ServiceAccount", sa.to_string(), "serviceAccountName"));
    }
    for pull in spec.image_pull_secrets.as_deref().unwrap_or(&[]) {
        if !pull.name.is_empty() {
            refs.push(("Secret", pull.name.clone(), "imagePullSecrets"));
        }
    }
    for vol in spec.volumes.as_deref().unwrap_or(&[]) {
        if let Some(cm) = vol.config_map.as_ref()
            && !cm.name.is_empty()
        {
            refs.push(("ConfigMap", cm.name.clone(), "volume mount"));
        }
        if let Some(sec) = vol.secret.as_ref()
            && let Some(sname) = sec.secret_name.as_deref().filter(|s| !s.is_empty())
        {
            refs.push(("Secret", sname.to_string(), "volume mount"));
        }
        if let Some(pvc) = vol.persistent_volume_claim.as_ref()
            && !pvc.claim_name.is_empty()
        {
            refs.push(("PVC", pvc.claim_name.clone(), "volume mount"));
        }
        for src in vol
            .projected
            .as_ref()
            .and_then(|p| p.sources.as_deref())
            .unwrap_or(&[])
        {
            if let Some(cm) = src.config_map.as_ref()
                && !cm.name.is_empty()
            {
                refs.push(("ConfigMap", cm.name.clone(), "projected volume"));
            }
            if let Some(sec) = src.secret.as_ref()
                && !sec.name.is_empty()
            {
                refs.push(("Secret", sec.name.clone(), "projected volume"));
            }
        }
    }
    for container in spec
        .containers
        .iter()
        .chain(spec.init_containers.as_deref().unwrap_or(&[]).iter())
    {
        for src in container.env_from.as_deref().unwrap_or(&[]) {
            if let Some(cm) = src.config_map_ref.as_ref()
                && !cm.name.is_empty()
            {
                refs.push(("ConfigMap", cm.name.clone(), "envFrom"));
            }
            if let Some(sec) = src.secret_ref.as_ref()
                && !sec.name.is_empty()
            {
                refs.push(("Secret", sec.name.clone(), "envFrom"));
            }
        }
        for env in container.env.as_deref().unwrap_or(&[]) {
            let Some(vf) = env.value_from.as_ref() else {
                continue;
            };
            if let Some(cm) = vf.config_map_key_ref.as_ref()
                && !cm.name.is_empty()
            {
                refs.push(("ConfigMap", cm.name.clone(), "env"));
            }
            if let Some(sec) = vf.secret_key_ref.as_ref()
                && !sec.name.is_empty()
            {
                refs.push(("Secret", sec.name.clone(), "env"));
            }
        }
    }

    for (ref_kind, ref_name, mechanism) in refs.into_iter().take(MAX_GRAPH_NEIGHBORS) {
        let to_id = graph.add_stub(ref_kind, ns, &ref_name, None, None);
        graph.add_edge(from_id.to_string(), to_id, KubeEdgeFamily::Use, mechanism);
    }
}

fn is_cluster_scoped_kind(kind: &str) -> bool {
    matches!(
        kind,
        "Node"
            | "Namespace"
            | "PV"
            | "PersistentVolume"
            | "StorageClass"
            | "ClusterRole"
            | "ClusterRoleBinding"
    )
}

fn build_center_node(
    canonical_kind: &str,
    ns: &str,
    name: &str,
    dyn_obj: &DynamicObject,
    object: &serde_json::Value,
) -> KubeNodeDto {
    match canonical_kind {
        "Pod" => {
            if let Ok(pod) = serde_json::from_value::<Pod>(object.clone()) {
                return pod_node(&pod);
            }
        }
        "Deployment" => {
            if let Ok(deploy) = serde_json::from_value::<Deployment>(object.clone()) {
                let desired = deploy.spec.replicas.unwrap_or(1);
                let ready = deploy
                    .status
                    .as_ref()
                    .and_then(|s| s.ready_replicas)
                    .unwrap_or(0);
                return KubeNodeDto {
                    id: node_id("Deployment", ns, name),
                    namespace: ns.to_string(),
                    kind: "Deployment".to_string(),
                    name: name.to_string(),
                    created_at: created_at(&deploy.metadata),
                    state: None,
                    ready: Some(ready),
                    desired: Some(desired),
                    restarts: None,
                    node: None,
                    subtitle: Some(format!("Deployment · {ready}/{desired} ready")),
                    details: vec![detail("Ready", format!("{ready}/{desired}"))],
                    containers: Vec::new(),
                };
            }
        }
        "StatefulSet" => {
            if let Ok(sts) = serde_json::from_value::<StatefulSet>(object.clone()) {
                let desired = sts.spec.replicas.unwrap_or(1);
                let ready = sts
                    .status
                    .as_ref()
                    .and_then(|s| s.ready_replicas)
                    .unwrap_or(0);
                return KubeNodeDto {
                    id: node_id("StatefulSet", ns, name),
                    namespace: ns.to_string(),
                    kind: "StatefulSet".to_string(),
                    name: name.to_string(),
                    created_at: created_at(&sts.metadata),
                    state: None,
                    ready: Some(ready),
                    desired: Some(desired),
                    restarts: None,
                    node: None,
                    subtitle: Some(format!("StatefulSet · {ready}/{desired} ready")),
                    details: vec![detail("Ready", format!("{ready}/{desired}"))],
                    containers: Vec::new(),
                };
            }
        }
        "DaemonSet" => {
            if let Ok(ds) = serde_json::from_value::<DaemonSet>(object.clone()) {
                let desired = ds
                    .status
                    .as_ref()
                    .map(|s| s.desired_number_scheduled)
                    .unwrap_or(0);
                let ready = ds.status.as_ref().map(|s| s.number_ready).unwrap_or(0);
                return KubeNodeDto {
                    id: node_id("DaemonSet", ns, name),
                    namespace: ns.to_string(),
                    kind: "DaemonSet".to_string(),
                    name: name.to_string(),
                    created_at: created_at(&ds.metadata),
                    state: None,
                    ready: Some(ready),
                    desired: Some(desired),
                    restarts: None,
                    node: None,
                    subtitle: Some(format!("DaemonSet · {ready}/{desired} ready")),
                    details: vec![detail("Ready", format!("{ready}/{desired}"))],
                    containers: Vec::new(),
                };
            }
        }
        "ReplicaSet" => {
            if let Ok(rs) = serde_json::from_value::<ReplicaSet>(object.clone()) {
                let desired = rs.spec.replicas.unwrap_or(1);
                let ready = rs
                    .status
                    .as_ref()
                    .and_then(|s| s.ready_replicas)
                    .unwrap_or(0);
                return KubeNodeDto {
                    id: node_id("ReplicaSet", ns, name),
                    namespace: ns.to_string(),
                    kind: "ReplicaSet".to_string(),
                    name: name.to_string(),
                    created_at: created_at(&rs.metadata),
                    state: None,
                    ready: Some(ready),
                    desired: Some(desired),
                    restarts: None,
                    node: None,
                    subtitle: Some(format!("ReplicaSet · {ready}/{desired} ready")),
                    details: vec![detail("Ready", format!("{ready}/{desired}"))],
                    containers: Vec::new(),
                };
            }
        }
        "Job" => {
            if let Ok(job) = serde_json::from_value::<Job>(object.clone()) {
                let desired = job.spec.as_ref().and_then(|s| s.completions).unwrap_or(1);
                let succeeded = job.status.as_ref().and_then(|s| s.succeeded).unwrap_or(0);
                let status = job_status_label(&job);
                return KubeNodeDto {
                    id: node_id("Job", ns, name),
                    namespace: ns.to_string(),
                    kind: "Job".to_string(),
                    name: name.to_string(),
                    created_at: created_at(&job.metadata),
                    state: Some(status),
                    ready: Some(succeeded),
                    desired: Some(desired),
                    restarts: None,
                    node: None,
                    subtitle: Some(format!("Job · {succeeded}/{desired} complete")),
                    details: vec![detail("Completed", format!("{succeeded}/{desired}"))],
                    containers: Vec::new(),
                };
            }
        }
        "CronJob" => {
            if let Ok(cj) = serde_json::from_value::<CronJob>(object.clone()) {
                let suspended = cj.spec.suspend.unwrap_or(false);
                return KubeNodeDto {
                    id: node_id("CronJob", ns, name),
                    namespace: ns.to_string(),
                    kind: "CronJob".to_string(),
                    name: name.to_string(),
                    created_at: created_at(&cj.metadata),
                    state: suspended.then(|| "Suspended".to_string()),
                    ready: None,
                    desired: None,
                    restarts: None,
                    node: None,
                    subtitle: Some(cj.spec.schedule.clone()),
                    details: vec![mono_detail("Schedule", cj.spec.schedule)],
                    containers: Vec::new(),
                };
            }
        }
        "Service" => {
            if let Ok(svc) = serde_json::from_value::<Service>(object.clone()) {
                let spec = svc.spec.as_ref();
                let svc_type = spec
                    .and_then(|s| s.type_.clone())
                    .unwrap_or_else(|| "ClusterIP".to_string());
                let cluster_ip = spec
                    .and_then(|s| s.cluster_ip.clone())
                    .unwrap_or_else(|| "—".to_string());
                let ports = spec
                    .and_then(|s| s.ports.as_deref())
                    .map(service_ports)
                    .unwrap_or_else(|| "—".to_string());
                return KubeNodeDto {
                    id: node_id("Service", ns, name),
                    namespace: ns.to_string(),
                    kind: "Service".to_string(),
                    name: name.to_string(),
                    created_at: created_at(&svc.metadata),
                    state: None,
                    ready: None,
                    desired: None,
                    restarts: None,
                    node: None,
                    subtitle: Some(format!("{svc_type} · {cluster_ip}")),
                    details: vec![
                        detail("Type", svc_type),
                        mono_detail("Cluster IP", cluster_ip),
                        detail("Ports", ports),
                    ],
                    containers: Vec::new(),
                };
            }
        }
        "Ingress" => {
            if let Ok(ing) = serde_json::from_value::<Ingress>(object.clone()) {
                let host = ing
                    .spec
                    .as_ref()
                    .and_then(|s| s.rules.as_ref())
                    .and_then(|r| r.first())
                    .and_then(|r| r.host.clone())
                    .unwrap_or_else(|| "—".to_string());
                return KubeNodeDto {
                    id: node_id("Ingress", ns, name),
                    namespace: ns.to_string(),
                    kind: "Ingress".to_string(),
                    name: name.to_string(),
                    created_at: created_at(&ing.metadata),
                    state: None,
                    ready: None,
                    desired: None,
                    restarts: None,
                    node: None,
                    subtitle: Some(host.clone()),
                    details: vec![mono_detail("Host", host)],
                    containers: Vec::new(),
                };
            }
        }
        "ConfigMap" => {
            if let Ok(cm) = serde_json::from_value::<ConfigMap>(object.clone()) {
                let keys = cm.data.as_ref().map_or(0, BTreeMap::len)
                    + cm.binary_data.as_ref().map_or(0, BTreeMap::len);
                return KubeNodeDto {
                    id: node_id("ConfigMap", ns, name),
                    namespace: ns.to_string(),
                    kind: "ConfigMap".to_string(),
                    name: name.to_string(),
                    created_at: created_at(&cm.metadata),
                    state: None,
                    ready: None,
                    desired: None,
                    restarts: None,
                    node: None,
                    subtitle: Some(format!("{keys} key{}", if keys == 1 { "" } else { "s" })),
                    details: vec![detail("Keys", keys.to_string())],
                    containers: Vec::new(),
                };
            }
        }
        "Secret" => {
            if let Ok(sec) = serde_json::from_value::<Secret>(object.clone()) {
                let keys = sec.data.as_ref().map_or(0, BTreeMap::len);
                let sec_type = sec.type_.unwrap_or_else(|| "Opaque".to_string());
                return KubeNodeDto {
                    id: node_id("Secret", ns, name),
                    namespace: ns.to_string(),
                    kind: "Secret".to_string(),
                    name: name.to_string(),
                    created_at: created_at(&sec.metadata),
                    state: None,
                    ready: None,
                    desired: None,
                    restarts: None,
                    node: None,
                    subtitle: Some(format!("{sec_type} · {keys} keys")),
                    details: vec![detail("Type", sec_type), detail("Keys", keys.to_string())],
                    containers: Vec::new(),
                };
            }
        }
        "PVC" => {
            if let Ok(pvc) = serde_json::from_value::<PersistentVolumeClaim>(object.clone()) {
                let row = pvc_to_related(&pvc);
                return KubeNodeDto {
                    id: node_id("PVC", ns, name),
                    namespace: ns.to_string(),
                    kind: "PVC".to_string(),
                    name: name.to_string(),
                    created_at: created_at(&pvc.metadata),
                    state: Some(row.phase.clone()),
                    ready: None,
                    desired: None,
                    restarts: None,
                    node: None,
                    subtitle: Some(format!("{} · {}", row.requested, row.phase)),
                    details: vec![
                        detail("Requested", row.requested),
                        detail("Capacity", row.capacity),
                        detail("Status", row.phase),
                    ],
                    containers: Vec::new(),
                };
            }
        }
        "PV" => {
            if let Ok(pv) = serde_json::from_value::<PersistentVolume>(object.clone()) {
                let phase = pv
                    .status
                    .as_ref()
                    .and_then(|s| s.phase.clone())
                    .unwrap_or_else(|| "Unknown".to_string());
                let cap = pv
                    .spec
                    .as_ref()
                    .and_then(|s| s.capacity.as_ref())
                    .and_then(|c| c.get("storage"))
                    .map(|q| q.0.clone())
                    .unwrap_or_else(|| "—".to_string());
                return KubeNodeDto {
                    id: node_id("PV", "", name),
                    namespace: String::new(),
                    kind: "PV".to_string(),
                    name: name.to_string(),
                    created_at: created_at(&pv.metadata),
                    state: Some(phase.clone()),
                    ready: None,
                    desired: None,
                    restarts: None,
                    node: None,
                    subtitle: Some(format!("{cap} · {phase}")),
                    details: vec![detail("Capacity", cap), detail("Status", phase)],
                    containers: Vec::new(),
                };
            }
        }
        "Node" => {
            if let Ok(node) = serde_json::from_value::<Node>(object.clone()) {
                let ready = node_is_ready(&node);
                let state = if ready { "Ready" } else { "NotReady" }.to_string();
                let os_arch = node_os_arch(&node);
                return KubeNodeDto {
                    id: node_id("Node", "", name),
                    namespace: String::new(),
                    kind: "Node".to_string(),
                    name: name.to_string(),
                    created_at: created_at(&node.metadata),
                    state: Some(state),
                    ready: None,
                    desired: None,
                    restarts: None,
                    node: None,
                    subtitle: Some(os_arch),
                    details: Vec::new(),
                    containers: Vec::new(),
                };
            }
        }
        "Namespace" => {
            if let Ok(ns_obj) = serde_json::from_value::<Namespace>(object.clone()) {
                let phase = ns_obj
                    .status
                    .as_ref()
                    .and_then(|s| s.phase.clone())
                    .unwrap_or_else(|| "Active".to_string());
                return KubeNodeDto {
                    id: node_id("Namespace", "", name),
                    namespace: String::new(),
                    kind: "Namespace".to_string(),
                    name: name.to_string(),
                    created_at: created_at(&ns_obj.metadata),
                    state: Some(phase.clone()),
                    ready: None,
                    desired: None,
                    restarts: None,
                    node: None,
                    subtitle: Some(phase),
                    details: Vec::new(),
                    containers: Vec::new(),
                };
            }
        }
        "HPA" => {
            if let Ok(hpa) = serde_json::from_value::<HorizontalPodAutoscaler>(object.clone()) {
                let min = hpa.spec.min_replicas.unwrap_or(1);
                let max = hpa.spec.max_replicas;
                let current = hpa
                    .status
                    .as_ref()
                    .and_then(|s| s.current_replicas)
                    .unwrap_or(0);
                return KubeNodeDto {
                    id: node_id("HPA", ns, name),
                    namespace: ns.to_string(),
                    kind: "HPA".to_string(),
                    name: name.to_string(),
                    created_at: created_at(&hpa.metadata),
                    state: None,
                    ready: Some(current),
                    desired: Some(max),
                    restarts: None,
                    node: None,
                    subtitle: Some(format!("{min}–{max} · {current} current")),
                    details: Vec::new(),
                    containers: Vec::new(),
                };
            }
        }
        "PDB" => {
            if let Ok(pdb) = serde_json::from_value::<PodDisruptionBudget>(object.clone()) {
                let allowed = pdb
                    .status
                    .as_ref()
                    .and_then(|s| s.disruptions_allowed)
                    .unwrap_or(0);
                let healthy = pdb
                    .status
                    .as_ref()
                    .and_then(|s| s.current_healthy)
                    .unwrap_or(0);
                let expected = pdb
                    .status
                    .as_ref()
                    .and_then(|s| s.expected_pods)
                    .unwrap_or(0);
                return KubeNodeDto {
                    id: node_id("PDB", ns, name),
                    namespace: ns.to_string(),
                    kind: "PDB".to_string(),
                    name: name.to_string(),
                    created_at: created_at(&pdb.metadata),
                    state: None,
                    ready: Some(healthy),
                    desired: Some(expected),
                    restarts: None,
                    node: None,
                    subtitle: Some(format!("{allowed} disruptions allowed")),
                    details: Vec::new(),
                    containers: Vec::new(),
                };
            }
        }
        "StorageClass" => {
            if let Ok(sc) = serde_json::from_value::<StorageClass>(object.clone()) {
                return KubeNodeDto {
                    id: node_id("StorageClass", "", name),
                    namespace: String::new(),
                    kind: "StorageClass".to_string(),
                    name: name.to_string(),
                    created_at: created_at(&sc.metadata),
                    state: None,
                    ready: None,
                    desired: None,
                    restarts: None,
                    node: None,
                    subtitle: Some(sc.provisioner),
                    details: Vec::new(),
                    containers: Vec::new(),
                };
            }
        }
        _ => {}
    }

    KubeNodeDto {
        id: node_id(canonical_kind, ns, name),
        namespace: ns.to_string(),
        kind: canonical_kind.to_string(),
        name: name.to_string(),
        created_at: created_at(&dyn_obj.metadata),
        state: None,
        ready: None,
        desired: None,
        restarts: None,
        node: None,
        subtitle: Some(canonical_kind.to_string()),
        details: Vec::new(),
        containers: Vec::new(),
    }
}

/* --------------------------- Consumer helpers ---------------------------- */

fn extract_pod_spec_consumers(
    consumer_kind: &str,
    consumer_ns: &str,
    consumer_name: &str,
    spec: &PodSpec,
    target_kind: &str,
    target_name: &str,
    out: &mut Vec<KubeConsumerDto>,
) {
    if target_kind == "ServiceAccount" {
        let sa_name = spec
            .service_account_name
            .as_deref()
            .or(spec.service_account.as_deref());
        if sa_name == Some(target_name) {
            out.push(KubeConsumerDto {
                kind: consumer_kind.to_string(),
                namespace: consumer_ns.to_string(),
                name: consumer_name.to_string(),
                mechanism: "serviceAccountName".to_string(),
                container: None,
                detail: "Pod identity".to_string(),
            });
        }
        return;
    }

    if target_kind == "Secret" {
        for pull in spec.image_pull_secrets.as_deref().unwrap_or(&[]) {
            if pull.name == target_name {
                out.push(KubeConsumerDto {
                    kind: consumer_kind.to_string(),
                    namespace: consumer_ns.to_string(),
                    name: consumer_name.to_string(),
                    mechanism: "imagePullSecrets".to_string(),
                    container: None,
                    detail: "Image pull credential".to_string(),
                });
            }
        }
    }

    // Index volume mounts by volume name so volume consumers show exact mount paths.
    let mut mounts_by_volume: HashMap<&str, Vec<(&str, &str)>> = HashMap::new();
    for container in spec
        .containers
        .iter()
        .chain(spec.init_containers.as_deref().unwrap_or(&[]).iter())
    {
        for vm in container.volume_mounts.as_deref().unwrap_or(&[]) {
            mounts_by_volume
                .entry(vm.name.as_str())
                .or_default()
                .push((container.name.as_str(), vm.mount_path.as_str()));
        }
    }

    let push_volume_consumer = |out: &mut Vec<KubeConsumerDto>, vol_name: &str, mechanism: &str| {
        if let Some(mounts) = mounts_by_volume.get(vol_name) {
            for (container_name, mount_path) in mounts {
                out.push(KubeConsumerDto {
                    kind: consumer_kind.to_string(),
                    namespace: consumer_ns.to_string(),
                    name: consumer_name.to_string(),
                    mechanism: mechanism.to_string(),
                    container: Some((*container_name).to_string()),
                    detail: format!("{mount_path} (volume {vol_name})"),
                });
            }
        } else {
            out.push(KubeConsumerDto {
                kind: consumer_kind.to_string(),
                namespace: consumer_ns.to_string(),
                name: consumer_name.to_string(),
                mechanism: mechanism.to_string(),
                container: None,
                detail: format!("volume {vol_name}"),
            });
        }
    };

    for vol in spec.volumes.as_deref().unwrap_or(&[]) {
        match target_kind {
            "ConfigMap" => {
                if vol
                    .config_map
                    .as_ref()
                    .is_some_and(|cm| cm.name == target_name)
                {
                    push_volume_consumer(out, &vol.name, "volume mount");
                }
                for src in vol
                    .projected
                    .as_ref()
                    .and_then(|p| p.sources.as_deref())
                    .unwrap_or(&[])
                {
                    if src
                        .config_map
                        .as_ref()
                        .is_some_and(|cm| cm.name == target_name)
                    {
                        push_volume_consumer(out, &vol.name, "projected volume");
                    }
                }
            }
            "Secret" => {
                if vol.secret.as_ref().and_then(|s| s.secret_name.as_deref()) == Some(target_name) {
                    push_volume_consumer(out, &vol.name, "volume mount");
                }
                for src in vol
                    .projected
                    .as_ref()
                    .and_then(|p| p.sources.as_deref())
                    .unwrap_or(&[])
                {
                    if src
                        .secret
                        .as_ref()
                        .is_some_and(|sec| sec.name == target_name)
                    {
                        push_volume_consumer(out, &vol.name, "projected volume");
                    }
                }
            }
            "PVC"
                if vol
                    .persistent_volume_claim
                    .as_ref()
                    .is_some_and(|pvc| pvc.claim_name == target_name) =>
            {
                push_volume_consumer(out, &vol.name, "volume mount");
            }
            _ => {}
        }
    }

    if !matches!(target_kind, "ConfigMap" | "Secret") {
        return;
    }

    for container in spec
        .containers
        .iter()
        .chain(spec.init_containers.as_deref().unwrap_or(&[]).iter())
    {
        for src in container.env_from.as_deref().unwrap_or(&[]) {
            let matched = match target_kind {
                "ConfigMap" => src
                    .config_map_ref
                    .as_ref()
                    .is_some_and(|cm| cm.name == target_name),
                "Secret" => src
                    .secret_ref
                    .as_ref()
                    .is_some_and(|sec| sec.name == target_name),
                _ => false,
            };
            if matched {
                let detail = src
                    .prefix
                    .as_deref()
                    .filter(|p| !p.is_empty())
                    .map(|p| format!("prefix {p}"))
                    .unwrap_or_else(|| "All keys".to_string());
                out.push(KubeConsumerDto {
                    kind: consumer_kind.to_string(),
                    namespace: consumer_ns.to_string(),
                    name: consumer_name.to_string(),
                    mechanism: "envFrom".to_string(),
                    container: Some(container.name.clone()),
                    detail,
                });
            }
        }

        for env in container.env.as_deref().unwrap_or(&[]) {
            let Some(vf) = env.value_from.as_ref() else {
                continue;
            };
            let key_opt = match target_kind {
                "ConfigMap" => vf
                    .config_map_key_ref
                    .as_ref()
                    .filter(|cm| cm.name == target_name)
                    .map(|cm| cm.key.as_str()),
                "Secret" => vf
                    .secret_key_ref
                    .as_ref()
                    .filter(|sec| sec.name == target_name)
                    .map(|sec| sec.key.as_str()),
                _ => None,
            };
            if let Some(key) = key_opt {
                out.push(KubeConsumerDto {
                    kind: consumer_kind.to_string(),
                    namespace: consumer_ns.to_string(),
                    name: consumer_name.to_string(),
                    mechanism: "env".to_string(),
                    container: Some(container.name.clone()),
                    detail: format!("{} ← {key}", env.name),
                });
            }
        }
    }
}

fn extract_ingress_secret_consumers(
    ingress: &Ingress,
    secret_name: &str,
    out: &mut Vec<KubeConsumerDto>,
) {
    let ns = meta_namespace(&ingress.metadata);
    let name = meta_name(&ingress.metadata);
    for tls in ingress
        .spec
        .as_ref()
        .and_then(|s| s.tls.as_deref())
        .unwrap_or(&[])
    {
        if tls.secret_name.as_deref() == Some(secret_name) {
            let hosts = tls
                .hosts
                .as_deref()
                .filter(|h| !h.is_empty())
                .map(|h| h.join(", "))
                .unwrap_or_else(|| "*".to_string());
            out.push(KubeConsumerDto {
                kind: "Ingress".to_string(),
                namespace: ns.clone(),
                name: name.clone(),
                mechanism: "TLS termination".to_string(),
                container: None,
                detail: hosts,
            });
        }
    }
}

fn extract_sa_secret_consumers(
    sa: &ServiceAccount,
    secret_name: &str,
    out: &mut Vec<KubeConsumerDto>,
) {
    let ns = meta_namespace(&sa.metadata);
    let name = meta_name(&sa.metadata);
    for pull in sa.image_pull_secrets.as_deref().unwrap_or(&[]) {
        if pull.name == secret_name {
            out.push(KubeConsumerDto {
                kind: "ServiceAccount".to_string(),
                namespace: ns.clone(),
                name: name.clone(),
                mechanism: "imagePullSecrets".to_string(),
                container: None,
                detail: "Default image pull credential".to_string(),
            });
        }
    }
}

fn dedup_and_sort_consumers(consumers: &mut Vec<KubeConsumerDto>) {
    consumers.sort_by(|a, b| {
        (
            consumer_kind_rank(&a.kind),
            &a.name,
            &a.mechanism,
            &a.container,
            &a.detail,
        )
            .cmp(&(
                consumer_kind_rank(&b.kind),
                &b.name,
                &b.mechanism,
                &b.container,
                &b.detail,
            ))
    });
    consumers.dedup_by(|a, b| {
        a.kind == b.kind
            && a.namespace == b.namespace
            && a.name == b.name
            && a.mechanism == b.mechanism
            && a.container == b.container
            && a.detail == b.detail
    });
}

fn consumer_kind_rank(kind: &str) -> u8 {
    match kind {
        "Ingress" => 0,
        "Deployment" | "StatefulSet" | "DaemonSet" => 1,
        "Pod" => 2,
        "ServiceAccount" => 3,
        _ => 4,
    }
}

/* ---------------------------- Action helpers ----------------------------- */

fn clean_rollback_template(template: &mut PodTemplateSpec) {
    if let Some(labels) = template
        .metadata
        .as_mut()
        .and_then(|meta| meta.labels.as_mut())
    {
        labels.remove("pod-template-hash");
    }
}

fn prepare_rerun_job_spec(old_spec: &JobSpec) -> JobSpec {
    let mut spec = old_spec.clone();
    spec.selector = None;
    spec.manual_selector = None;
    if let Some(labels) = spec
        .template
        .metadata
        .as_mut()
        .and_then(|meta| meta.labels.as_mut())
    {
        for key in JOB_SYSTEM_LABELS {
            labels.remove(*key);
        }
    }
    spec
}

/// Build a DNS-1123 valid Job name `<base>-<tag>-<unix_secs>` truncated to at
/// most 63 characters with no trailing hyphen before the suffix.
fn manual_job_name(base: &str, tag: &str, unix_secs: u64) -> String {
    let suffix = format!("-{tag}-{unix_secs}");
    let max_prefix = 63usize.saturating_sub(suffix.len());
    let prefix: String = base
        .chars()
        .take(max_prefix)
        .collect::<String>()
        .trim_end_matches(['-', '.'])
        .to_string();
    let prefix = if prefix.is_empty() {
        "job".to_string()
    } else {
        prefix
    };
    format!("{prefix}{suffix}")
}

fn unix_seconds_now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

/// Pure-Rust UTC RFC 3339 formatter (`YYYY-MM-DDTHH:MM:SSZ`) using Howard
/// Hinnant's civil-from-days conversion.
fn format_rfc3339_utc(time: SystemTime) -> String {
    let secs = time
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64;
    let days = secs.div_euclid(86_400);
    let rem = secs.rem_euclid(86_400);
    let hour = rem / 3_600;
    let minute = (rem % 3_600) / 60;
    let second = rem % 60;

    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if month <= 2 { y + 1 } else { y };

    format!("{year:04}-{month:02}-{day:02}T{hour:02}:{minute:02}:{second:02}Z")
}

/* -------------------------- Shared DTO helpers --------------------------- */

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
    meta.creation_timestamp.as_ref().map(|t| t.0.to_string())
}

fn node_id(kind: &str, namespace: &str, name: &str) -> String {
    format!("{kind}/{namespace}/{name}")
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

fn controller_owner(references: Option<&Vec<OwnerReference>>) -> Option<&OwnerReference> {
    references.and_then(|list| list.iter().find(|r| r.controller.unwrap_or(false)))
}

fn is_owned_by(
    meta: &ObjectMeta,
    owner_kind: &str,
    owner_name: &str,
    owner_uid: Option<&str>,
) -> bool {
    meta.owner_references.as_deref().is_some_and(|refs| {
        refs.iter().any(|r| {
            r.kind == owner_kind
                && r.name == owner_name
                && owner_uid.is_none_or(|uid| r.uid.is_empty() || r.uid == uid)
        })
    })
}

fn replica_set_revision(rs: &ReplicaSet) -> i64 {
    rs.metadata
        .annotations
        .as_ref()
        .and_then(|a| a.get("deployment.kubernetes.io/revision"))
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(0)
}

fn build_related_replica_sets(
    replica_sets: &[ReplicaSet],
    deployment_revision: Option<i64>,
) -> Vec<KubeRelatedReplicaSetDto> {
    let mut rows: Vec<KubeRelatedReplicaSetDto> = replica_sets
        .iter()
        .map(|rs| {
            let revision = replica_set_revision(rs);
            let desired = rs.spec.replicas.unwrap_or(0);
            let ready = rs
                .status
                .as_ref()
                .and_then(|s| s.ready_replicas)
                .unwrap_or(0);
            let images: Vec<String> = rs
                .spec
                .template
                .as_ref()
                .and_then(|t| t.spec.as_ref())
                .map(|spec| {
                    spec.containers
                        .iter()
                        .filter_map(|c| c.image.clone().filter(|img| !img.is_empty()))
                        .collect()
                })
                .unwrap_or_default();
            let change_cause = rs
                .metadata
                .annotations
                .as_ref()
                .and_then(|a| a.get("kubernetes.io/change-cause"))
                .cloned();
            KubeRelatedReplicaSetDto {
                name: meta_name(&rs.metadata),
                revision,
                current: false,
                ready,
                desired,
                images,
                created_at: created_at(&rs.metadata),
                change_cause,
            }
        })
        .collect();

    rows.sort_by(|a, b| {
        b.revision
            .cmp(&a.revision)
            .then_with(|| {
                timestamp_sort_key(b.created_at.as_deref())
                    .cmp(&timestamp_sort_key(a.created_at.as_deref()))
            })
            .then_with(|| a.name.cmp(&b.name))
    });

    let current_idx = rows
        .iter()
        .position(|rs| rs.desired > 0 || rs.ready > 0)
        .or_else(|| {
            deployment_revision.and_then(|rev| rows.iter().position(|rs| rs.revision == rev))
        })
        .or_else(|| (!rows.is_empty()).then_some(0));

    if let Some(idx) = current_idx {
        rows[idx].current = true;
    }

    rows
}

fn stateful_set_ordinal(sts_name: &str, pod_name: &str) -> Option<u32> {
    pod_name
        .strip_prefix(sts_name)
        .and_then(|rest| rest.strip_prefix('-'))
        .and_then(|ord| ord.parse::<u32>().ok())
}

fn pod_mounted_pvcs(pod: &Pod) -> Vec<String> {
    let mut pvcs: Vec<String> = pod
        .spec
        .as_ref()
        .and_then(|s| s.volumes.as_deref())
        .unwrap_or(&[])
        .iter()
        .filter_map(|vol| {
            vol.persistent_volume_claim
                .as_ref()
                .map(|pvc| pvc.claim_name.clone())
                .filter(|name| !name.is_empty())
        })
        .collect();
    pvcs.sort();
    pvcs.dedup();
    pvcs
}

fn pod_exit_summary(pod: &Pod) -> Option<String> {
    let status = pod.status.as_ref()?;
    status.container_statuses.iter().flatten().find_map(|cs| {
        let term = cs.state.as_ref()?.terminated.as_ref()?;
        Some(match term.reason.as_deref().filter(|r| !r.is_empty()) {
            Some(reason) if term.exit_code != 0 => {
                format!("exit {} ({reason})", term.exit_code)
            }
            _ => format!("exit {}", term.exit_code),
        })
    })
}

fn job_status_label(job: &Job) -> String {
    let status = job.status.as_ref();
    if let Some(conds) = status.and_then(|s| s.conditions.as_deref()) {
        if conds
            .iter()
            .any(|c| c.type_ == "Complete" && c.status == "True")
        {
            return "Complete".to_string();
        }
        if conds
            .iter()
            .any(|c| c.type_ == "Failed" && c.status == "True")
        {
            return "Failed".to_string();
        }
        if conds
            .iter()
            .any(|c| c.type_ == "Suspended" && c.status == "True")
        {
            return "Suspended".to_string();
        }
    }
    if job.spec.as_ref().and_then(|s| s.suspend) == Some(true) {
        return "Suspended".to_string();
    }
    let active = status.and_then(|s| s.active).unwrap_or(0);
    let succeeded = status.and_then(|s| s.succeeded).unwrap_or(0);
    let failed = status.and_then(|s| s.failed).unwrap_or(0);
    let desired = job.spec.as_ref().and_then(|s| s.completions).unwrap_or(1);
    if active > 0 {
        "Running".to_string()
    } else if desired > 0 && succeeded >= desired {
        "Complete".to_string()
    } else if failed > 0 {
        "Failed".to_string()
    } else {
        "Pending".to_string()
    }
}

fn job_to_related(job: &Job) -> KubeRelatedJobDto {
    let status_obj = job.status.as_ref();
    KubeRelatedJobDto {
        name: meta_name(&job.metadata),
        status: job_status_label(job),
        succeeded: status_obj.and_then(|s| s.succeeded).unwrap_or(0),
        desired: job.spec.as_ref().and_then(|s| s.completions).unwrap_or(1),
        failed: status_obj.and_then(|s| s.failed).unwrap_or(0),
        active: status_obj.and_then(|s| s.active).unwrap_or(0),
        started_at: status_obj
            .and_then(|s| s.start_time.as_ref())
            .map(|t| t.0.to_string())
            .or_else(|| created_at(&job.metadata)),
        completed_at: status_obj
            .and_then(|s| s.completion_time.as_ref())
            .map(|t| t.0.to_string()),
    }
}

fn format_endpoint_ports(ports: &[EndpointPort]) -> Vec<String> {
    ports
        .iter()
        .filter_map(|p| {
            let proto = p.protocol.as_deref().unwrap_or("TCP");
            let name = p.name.as_deref().filter(|n| !n.is_empty());
            match (name, p.port) {
                (Some(n), Some(port)) => Some(format!("{n}:{port}/{proto}")),
                (None, Some(port)) => Some(format!("{port}/{proto}")),
                (Some(n), None) => Some(n.to_string()),
                (None, None) => None,
            }
        })
        .collect()
}

fn pvc_storage_class(pvc: &PersistentVolumeClaim) -> Option<String> {
    pvc.spec
        .as_ref()
        .and_then(|s| s.storage_class_name.clone())
        .filter(|s| !s.is_empty())
        .or_else(|| {
            pvc.metadata
                .annotations
                .as_ref()
                .and_then(|a| a.get("volume.beta.kubernetes.io/storage-class"))
                .cloned()
                .filter(|s| !s.is_empty())
        })
}

fn pvc_to_related(pvc: &PersistentVolumeClaim) -> KubeRelatedPvcDto {
    let spec = pvc.spec.as_ref();
    let status = pvc.status.as_ref();
    let requested = spec
        .and_then(|s| s.resources.as_ref())
        .and_then(|r| r.requests.as_ref())
        .and_then(|req| req.get("storage"))
        .map(|q| q.0.clone())
        .unwrap_or_else(|| "—".to_string());
    let capacity = status
        .and_then(|s| s.capacity.as_ref())
        .and_then(|cap| cap.get("storage"))
        .map(|q| q.0.clone())
        .unwrap_or_else(|| "—".to_string());
    let access_modes = status
        .and_then(|s| s.access_modes.clone())
        .or_else(|| spec.and_then(|s| s.access_modes.clone()))
        .unwrap_or_default();
    let phase = status
        .and_then(|s| s.phase.clone())
        .unwrap_or_else(|| "Pending".to_string());
    let volume_name = spec
        .and_then(|s| s.volume_name.clone())
        .filter(|v| !v.is_empty());

    KubeRelatedPvcDto {
        namespace: meta_namespace(&pvc.metadata),
        name: meta_name(&pvc.metadata),
        phase,
        capacity,
        requested,
        access_modes,
        storage_class: pvc_storage_class(pvc),
        volume_name,
    }
}

fn node_is_ready(node: &Node) -> bool {
    node.status
        .as_ref()
        .and_then(|s| s.conditions.as_deref())
        .is_some_and(|conds| {
            conds
                .iter()
                .any(|c| c.type_ == "Ready" && c.status == "True")
        })
}

fn extract_node_roles(meta: &ObjectMeta) -> Vec<String> {
    let mut roles: Vec<String> = meta
        .labels
        .as_ref()
        .map(|labels| {
            labels
                .keys()
                .filter_map(|key| key.strip_prefix("node-role.kubernetes.io/"))
                .filter(|role| !role.is_empty())
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default();
    if roles.is_empty()
        && let Some(role) = meta
            .labels
            .as_ref()
            .and_then(|labels| labels.get("kubernetes.io/role"))
            .filter(|r| !r.is_empty())
    {
        roles.push(role.clone());
    }
    roles.sort();
    roles.dedup();
    roles
}

fn node_os_arch(node: &Node) -> String {
    node.status
        .as_ref()
        .and_then(|s| s.node_info.as_ref())
        .map(|info| {
            match (
                info.operating_system.is_empty(),
                info.architecture.is_empty(),
            ) {
                (false, false) => format!("{}/{}", info.operating_system, info.architecture),
                (false, true) => info.operating_system.clone(),
                (true, false) => info.architecture.clone(),
                (true, true) => "—".to_string(),
            }
        })
        .unwrap_or_else(|| "—".to_string())
}

fn rbac_rules_to_dto(rules: &[PolicyRule]) -> Vec<KubeRbacRuleDto> {
    rules
        .iter()
        .map(|rule| {
            let mut resources = rule.resources.clone().unwrap_or_default();
            if resources.is_empty()
                && let Some(urls) = rule.non_resource_urls.as_ref()
            {
                resources.extend(urls.iter().cloned());
            }
            KubeRbacRuleDto {
                api_groups: rule.api_groups.clone().unwrap_or_default(),
                resources,
                resource_names: rule.resource_names.clone().unwrap_or_default(),
                verbs: rule.verbs.clone(),
            }
        })
        .collect()
}

fn rbac_subjects_to_dto(subjects: &[Subject]) -> Vec<KubeRbacSubjectDto> {
    subjects
        .iter()
        .map(|s| KubeRbacSubjectDto {
            kind: s.kind.clone(),
            name: s.name.clone(),
            namespace: s.namespace.clone(),
        })
        .collect()
}

fn label_selector_matches(labels: &BTreeMap<String, String>, selector: &LabelSelector) -> bool {
    if let Some(match_labels) = selector.match_labels.as_ref()
        && !match_labels
            .iter()
            .all(|(key, value)| labels.get(key) == Some(value))
    {
        return false;
    }
    for expr in selector.match_expressions.as_deref().unwrap_or(&[]) {
        let values = expr.values.as_deref().unwrap_or(&[]);
        let matched = match expr.operator.as_str() {
            "In" => values
                .iter()
                .any(|value| labels.get(&expr.key) == Some(value)),
            "NotIn" => !values
                .iter()
                .any(|value| labels.get(&expr.key) == Some(value)),
            "Exists" => labels.contains_key(&expr.key),
            "DoesNotExist" => !labels.contains_key(&expr.key),
            _ => false,
        };
        if !matched {
            return false;
        }
    }
    true
}

fn label_selector_text(selector: &LabelSelector) -> String {
    let mut parts: Vec<String> = selector
        .match_labels
        .as_ref()
        .map(|m| m.iter().map(|(k, v)| format!("{k}={v}")).collect())
        .unwrap_or_default();
    for expr in selector.match_expressions.as_deref().unwrap_or(&[]) {
        let values = expr.values.as_deref().unwrap_or(&[]);
        let value = match expr.operator.as_str() {
            "In" => values.join(","),
            "NotIn" => format!("!{}", values.join(",")),
            "Exists" => String::new(),
            "DoesNotExist" => "!".to_string(),
            _ => values.join(","),
        };
        parts.push(format!("{} {}{}", expr.key, expr.operator, value));
    }
    if parts.is_empty() {
        "all pods".to_string()
    } else {
        parts.join(", ")
    }
}

fn container_state(status: Option<&ContainerStatus>) -> String {
    let Some(state) = status.and_then(|s| s.state.as_ref()) else {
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
        .and_then(|s| s.container_statuses.as_deref())
        .map(|list| list.iter().map(|cs| (cs.name.as_str(), cs)).collect())
        .unwrap_or_default();
    pod.spec
        .as_ref()
        .map(|spec| {
            spec.containers
                .iter()
                .map(|c: &Container| {
                    let status = statuses.get(c.name.as_str()).copied();
                    KubeContainerDto {
                        name: c.name.clone(),
                        image: status
                            .map(|s| s.image.clone())
                            .or_else(|| c.image.clone())
                            .unwrap_or_default(),
                        ready: status.is_some_and(|s| s.ready),
                        restarts: status.map(|s| s.restart_count).unwrap_or(0),
                        last_restart_at: status
                            .and_then(|s| s.last_state.as_ref())
                            .and_then(|st| st.terminated.as_ref())
                            .and_then(|term| term.finished_at.as_ref())
                            .map(|t| t.0.to_string()),
                        state: container_state(status),
                    }
                })
                .collect()
        })
        .unwrap_or_default()
}

fn pod_failure_reason(pod: &Pod) -> Option<String> {
    let status = pod.status.as_ref()?;
    status
        .init_container_statuses
        .iter()
        .flatten()
        .chain(status.container_statuses.iter().flatten())
        .find_map(|cs| {
            let state = cs.state.as_ref()?;
            if let Some(reason) = state.waiting.as_ref().and_then(|w| w.reason.as_deref())
                && FAILING_WAIT_REASONS.contains(&reason)
            {
                return Some(reason.to_string());
            }
            let term = state.terminated.as_ref()?;
            (term.exit_code != 0)
                .then(|| term.reason.clone().unwrap_or_else(|| "Error".to_string()))
        })
}

fn pod_effective_state(pod: &Pod) -> String {
    let phase = pod
        .status
        .as_ref()
        .and_then(|s| s.phase.clone())
        .unwrap_or_else(|| "Unknown".to_string());
    if phase == "Failed" {
        phase
    } else {
        pod_failure_reason(pod).unwrap_or(phase)
    }
}

fn pod_to_related(pod: &Pod, index: Option<String>, note: Option<String>) -> KubeRelatedPodDto {
    let containers = pod_containers(pod);
    let ready = containers.iter().filter(|c| c.ready).count() as i32;
    let total = containers.len() as i32;
    let restarts: i32 = containers.iter().map(|c| c.restarts).sum();
    KubeRelatedPodDto {
        namespace: meta_namespace(&pod.metadata),
        name: meta_name(&pod.metadata),
        state: pod_effective_state(pod),
        ready,
        total,
        restarts,
        node: pod
            .spec
            .as_ref()
            .and_then(|s| s.node_name.clone())
            .filter(|n| !n.is_empty()),
        ip: pod
            .status
            .as_ref()
            .and_then(|s| s.pod_ip.clone())
            .filter(|ip| !ip.is_empty()),
        created_at: created_at(&pod.metadata),
        index,
        note,
        containers,
    }
}

fn pod_node(pod: &Pod) -> KubeNodeDto {
    let meta = &pod.metadata;
    let containers = pod_containers(pod);
    let ready = containers.iter().filter(|c| c.ready).count() as i32;
    let total = containers.len() as i32;
    let restarts: i32 = containers.iter().map(|c| c.restarts).sum();
    let node_name = pod
        .spec
        .as_ref()
        .and_then(|s| s.node_name.clone())
        .unwrap_or_else(|| "unscheduled".to_string());
    let state = pod_effective_state(pod);
    KubeNodeDto {
        id: node_id("Pod", &meta_namespace(meta), &meta_name(meta)),
        namespace: meta_namespace(meta),
        kind: "Pod".to_string(),
        name: meta_name(meta),
        created_at: created_at(meta),
        state: Some(state.clone()),
        ready: Some(ready),
        desired: Some(total),
        restarts: Some(restarts),
        node: Some(node_name.clone()),
        subtitle: Some(format!("{node_name} · ↻ {restarts}")),
        details: vec![
            detail("State", state),
            detail("Ready", format!("{ready}/{total}")),
            detail("Restarts", restarts.to_string()),
            mono_detail("Node", node_name),
        ],
        containers,
    }
}

fn service_ports(ports: &[ServicePort]) -> String {
    ports
        .iter()
        .map(|p| match &p.target_port {
            Some(IntOrString::Int(target)) if *target != p.port => {
                format!("{} → {}", p.port, target)
            }
            Some(IntOrString::String(target)) => format!("{} → {}", p.port, target),
            _ => format!("{}", p.port),
        })
        .collect::<Vec<_>>()
        .join(", ")
}

fn ingress_backends(ingress: &Ingress) -> Vec<String> {
    let Some(spec) = ingress.spec.as_ref() else {
        return Vec::new();
    };
    let mut backends = Vec::new();
    if let Some(svc) = spec
        .default_backend
        .as_ref()
        .and_then(|b| b.service.as_ref())
    {
        backends.push(svc.name.clone());
    }
    for rule in spec.rules.as_deref().unwrap_or(&[]) {
        for path in rule
            .http
            .as_ref()
            .map(|h| h.paths.as_slice())
            .unwrap_or(&[])
        {
            if let Some(svc) = path.backend.service.as_ref() {
                backends.push(svc.name.clone());
            }
        }
    }
    backends.sort();
    backends.dedup();
    backends
}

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
        let tpl_labels = rerun.template.metadata.unwrap().labels.unwrap();
        assert_eq!(tpl_labels.len(), 1);
        assert_eq!(tpl_labels.get("app").map(String::as_str), Some("migrate"));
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
