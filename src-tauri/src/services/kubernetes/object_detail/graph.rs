use super::*;

pub(crate) struct NeighborhoodGraph {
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

pub(crate) fn build_neighborhood_graph(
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

pub(crate) fn add_pod_spec_graph_refs(
    graph: &mut NeighborhoodGraph,
    from_id: &str,
    ns: &str,
    spec: &PodSpec,
) {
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

pub(crate) fn build_center_node(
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

pub(crate) fn extract_pod_spec_consumers(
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

pub(crate) fn extract_ingress_secret_consumers(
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

pub(crate) fn extract_sa_secret_consumers(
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

pub(crate) fn dedup_and_sort_consumers(consumers: &mut Vec<KubeConsumerDto>) {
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

pub(crate) fn consumer_kind_rank(kind: &str) -> u8 {
    match kind {
        "Ingress" => 0,
        "Deployment" | "StatefulSet" | "DaemonSet" => 1,
        "Pod" => 2,
        "ServiceAccount" => 3,
        _ => 4,
    }
}
