use super::*;

pub(crate) fn meta_name(meta: &ObjectMeta) -> String {
    meta.name.clone().unwrap_or_default()
}

pub(crate) fn meta_namespace(meta: &ObjectMeta) -> String {
    meta.namespace.clone().unwrap_or_default()
}

pub(crate) fn meta_labels(meta: &ObjectMeta) -> BTreeMap<String, String> {
    meta.labels.clone().unwrap_or_default()
}

pub(crate) fn created_at(meta: &ObjectMeta) -> Option<String> {
    meta.creation_timestamp.as_ref().map(|t| t.0.to_string())
}

pub(crate) fn detail(label: &str, value: impl Into<String>) -> KubeDetailDto {
    KubeDetailDto {
        label: label.to_string(),
        value: value.into(),
        mono: false,
    }
}

pub(crate) fn mono_detail(label: &str, value: impl Into<String>) -> KubeDetailDto {
    KubeDetailDto {
        label: label.to_string(),
        value: value.into(),
        mono: true,
    }
}

pub(crate) fn is_owned_by(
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

pub(crate) fn replica_set_revision(rs: &ReplicaSet) -> i64 {
    rs.metadata
        .annotations
        .as_ref()
        .and_then(|a| a.get("deployment.kubernetes.io/revision"))
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(0)
}

pub(crate) fn build_related_replica_sets(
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

pub(crate) fn stateful_set_ordinal(sts_name: &str, pod_name: &str) -> Option<u32> {
    pod_name
        .strip_prefix(sts_name)
        .and_then(|rest| rest.strip_prefix('-'))
        .and_then(|ord| ord.parse::<u32>().ok())
}

pub(crate) fn pod_mounted_pvcs(pod: &Pod) -> Vec<String> {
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

pub(crate) fn pod_exit_summary(pod: &Pod) -> Option<String> {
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

pub(crate) fn job_status_label(job: &Job) -> String {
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

pub(crate) fn job_to_related(job: &Job) -> KubeRelatedJobDto {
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

pub(crate) fn format_endpoint_ports(ports: &[EndpointPort]) -> Vec<String> {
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

pub(crate) fn pvc_storage_class(pvc: &PersistentVolumeClaim) -> Option<String> {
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

pub(crate) fn pvc_to_related(pvc: &PersistentVolumeClaim) -> KubeRelatedPvcDto {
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

pub(crate) fn node_is_ready(node: &Node) -> bool {
    node.status
        .as_ref()
        .and_then(|s| s.conditions.as_deref())
        .is_some_and(|conds| {
            conds
                .iter()
                .any(|c| c.type_ == "Ready" && c.status == "True")
        })
}

pub(crate) fn extract_node_roles(meta: &ObjectMeta) -> Vec<String> {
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

pub(crate) fn node_os_arch(node: &Node) -> String {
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

pub(crate) fn rbac_rules_to_dto(rules: &[PolicyRule]) -> Vec<KubeRbacRuleDto> {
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

pub(crate) fn rbac_subjects_to_dto(subjects: &[Subject]) -> Vec<KubeRbacSubjectDto> {
    subjects
        .iter()
        .map(|s| KubeRbacSubjectDto {
            kind: s.kind.clone(),
            name: s.name.clone(),
            namespace: s.namespace.clone(),
        })
        .collect()
}

pub(crate) fn label_selector_text(selector: &LabelSelector) -> String {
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

pub(crate) fn pod_failure_reason(pod: &Pod) -> Option<String> {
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

pub(crate) fn pod_effective_state(pod: &Pod) -> String {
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

pub(crate) fn pod_to_related(
    pod: &Pod,
    index: Option<String>,
    note: Option<String>,
) -> KubeRelatedPodDto {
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

pub(crate) fn pod_node(pod: &Pod) -> KubeNodeDto {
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

pub(crate) fn service_ports(ports: &[ServicePort]) -> String {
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

pub(crate) fn ingress_backends(ingress: &Ingress) -> Vec<String> {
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
