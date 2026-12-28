use super::*;

pub(crate) async fn populate_deployment_related(
    client: &Client,
    ns: &str,
    name: &str,
    uid: Option<&str>,
    object: &serde_json::Value,
    related: &mut KubeObjectRelatedDto,
) -> (Vec<Pod>, Vec<KubeEventDto>) {
    let rs_api: Api<ReplicaSet> = Api::namespaced(client.clone(), ns);
    let pod_api: Api<Pod> = Api::namespaced(client.clone(), ns);
    let lp = object_selector_list_params(object, "Deployment");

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

pub(crate) async fn populate_stateful_set_related(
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
    let pod_lp = object_selector_list_params(object, "StatefulSet");
    let pvc_lp = ListParams::default();

    let (pod_res, pvc_res) = tokio::join!(pod_api.list(&pod_lp), pvc_api.list(&pvc_lp));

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

pub(crate) async fn populate_daemon_set_related(
    client: &Client,
    ns: &str,
    name: &str,
    uid: Option<&str>,
    object: &serde_json::Value,
    related: &mut KubeObjectRelatedDto,
) -> (Vec<Pod>, Vec<KubeEventDto>) {
    let pod_api: Api<Pod> = Api::namespaced(client.clone(), ns);
    let node_api: Api<Node> = Api::all(client.clone());
    let pod_lp = object_selector_list_params(object, "DaemonSet");
    let node_lp = ListParams::default();

    let (pod_res, node_res) = tokio::join!(pod_api.list(&pod_lp), node_api.list(&node_lp));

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

pub(crate) async fn populate_replica_set_related(
    client: &Client,
    ns: &str,
    name: &str,
    uid: Option<&str>,
    object: &serde_json::Value,
    related: &mut KubeObjectRelatedDto,
) -> (Vec<Pod>, Vec<KubeEventDto>) {
    let pod_api: Api<Pod> = Api::namespaced(client.clone(), ns);
    let lp = object_selector_list_params(object, "ReplicaSet");
    let owned_pods: Vec<Pod> = match pod_api.list(&lp).await {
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

pub(crate) async fn populate_job_related(
    client: &Client,
    ns: &str,
    name: &str,
    uid: Option<&str>,
    object: &serde_json::Value,
    related: &mut KubeObjectRelatedDto,
) -> (Vec<Pod>, Vec<KubeEventDto>) {
    let pod_api: Api<Pod> = Api::namespaced(client.clone(), ns);
    let lp = object_selector_list_params(object, "Job");
    let owned_pods: Vec<Pod> = match pod_api.list(&lp).await {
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

    let mut indexed: Vec<(Option<i64>, KubeRelatedPodDto)> = owned_pods
        .iter()
        .map(|pod| {
            let raw_index = pod
                .metadata
                .annotations
                .as_ref()
                .and_then(|a| a.get("batch.kubernetes.io/job-completion-index"))
                .cloned();
            let numeric = raw_index.as_deref().and_then(|idx| idx.parse::<i64>().ok());
            let index = raw_index.map(|idx| format!("#{idx}"));
            let note = pod_exit_summary(pod);
            (numeric, pod_to_related(pod, index, note))
        })
        .collect();
    indexed.sort_by(|(a_num, a), (b_num, b)| {
        a_num
            .cmp(b_num)
            .then_with(|| a.index.cmp(&b.index))
            .then_with(|| a.name.cmp(&b.name))
    });
    let rows: Vec<KubeRelatedPodDto> = indexed.into_iter().map(|(_, row)| row).collect();
    related.pods = rows;

    let child_events = fetch_child_pod_events(client, ns, &owned_pods, &mut related.warnings).await;
    (owned_pods, child_events)
}

pub(crate) async fn populate_cron_job_related(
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
