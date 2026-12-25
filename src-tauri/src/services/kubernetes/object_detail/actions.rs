use super::*;

pub(crate) async fn run_object_action(
    client: Client,
    request: &KubeObjectActionRequest,
    discovery: &DiscoveryCache,
) -> AppResult<String> {
    let resolved = resolve_resource(
        &client,
        &request.kind,
        request.api_version.as_deref(),
        discovery,
    )
    .await?;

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
            let hpa_note = match request.namespace.as_deref().filter(|ns| !ns.is_empty()) {
                Some(ns) => {
                    hpa_target_note(&client, ns, &resolved.canonical_kind, &request.name).await
                }
                None => None,
            };
            let api = dynamic_api(
                client,
                &resolved.api_resource,
                resolved.namespaced,
                request.namespace.as_deref(),
                &request.name,
            )?;
            let patch = serde_json::json!({ "spec": { "replicas": replicas } });
            api.patch_subresource(
                "scale",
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
                "Scaled {} '{}' to {} replica{}.{}",
                resolved.canonical_kind,
                request.name,
                replicas,
                if *replicas == 1 { "" } else { "s" },
                hpa_note.unwrap_or_default()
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
            if *revision <= 0 {
                return Err(AppError::Message(
                    "Rollback revision must be greater than 0.".to_string(),
                ));
            }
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
            let json_patch: json_patch::Patch = serde_json::from_value(serde_json::json!([
                { "op": "replace", "path": "/spec/template", "value": template_value }
            ]))?;
            // kube's jsonpatch feature pins the JSON Patch type it accepts, so
            // convert our latest json-patch representation through its wire form.
            let kube_patch = serde_json::from_value(serde_json::to_value(&json_patch)?)?;
            deploy_api
                .patch(
                    &request.name,
                    &PatchParams::default(),
                    &Patch::Json::<()>(kube_patch),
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
                    controller: Some(true),
                    block_owner_deletion: Some(true),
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
            let annotations = rerun_annotations(old_job.metadata.annotations.as_ref());
            let new_job = Job {
                metadata: ObjectMeta {
                    name: Some(new_name.clone()),
                    namespace: Some(ns.to_string()),
                    labels: (!new_labels.is_empty()).then_some(new_labels),
                    annotations,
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
            api.delete(&request.name, &DeleteParams::background())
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

/// Best-effort warning when an HPA also controls the scaled workload.
pub(crate) async fn hpa_target_note(
    client: &Client,
    namespace: &str,
    kind: &str,
    name: &str,
) -> Option<String> {
    let api: Api<HorizontalPodAutoscaler> = Api::namespaced(client.clone(), namespace);
    let list = api.list(&ListParams::default()).await.ok()?;
    list.items
        .iter()
        .find(|hpa| {
            let target = &hpa.spec.scale_target_ref;
            target.kind.eq_ignore_ascii_case(kind) && target.name == name
        })
        .map(|hpa| {
            format!(
                " Note: HorizontalPodAutoscaler '{}' also targets this object.",
                meta_name(&hpa.metadata)
            )
        })
}

pub(crate) fn clean_rollback_template(template: &mut PodTemplateSpec) {
    if let Some(labels) = template
        .metadata
        .as_mut()
        .and_then(|meta| meta.labels.as_mut())
    {
        labels.remove("pod-template-hash");
    }
}

pub(crate) fn rerun_annotations(
    annotations: Option<&BTreeMap<String, String>>,
) -> Option<BTreeMap<String, String>> {
    annotations
        .cloned()
        .map(|mut annotations| {
            annotations.remove("kubectl.kubernetes.io/last-applied-configuration");
            annotations.remove("batch.kubernetes.io/job-tracking");
            annotations.remove("cronjob.kubernetes.io/instantiate");
            annotations
        })
        .filter(|annotations| !annotations.is_empty())
}

pub(crate) fn prepare_rerun_job_spec(old_spec: &JobSpec) -> JobSpec {
    let mut spec = old_spec.clone();
    spec.selector = None;
    spec.manual_selector = None;
    spec.suspend = Some(false);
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
pub(crate) fn manual_job_name(base: &str, tag: &str, unix_secs: u64) -> String {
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

pub(crate) fn unix_seconds_now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

/// Pure-Rust UTC RFC 3339 formatter (`YYYY-MM-DDTHH:MM:SSZ`) using Howard
/// Hinnant's civil-from-days conversion.
pub(crate) fn format_rfc3339_utc(time: SystemTime) -> String {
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
