use super::*;

pub(crate) async fn populate_service_related(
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

pub(crate) async fn populate_ingress_related(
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

pub(crate) async fn populate_network_policy_related(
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
    let selector_query = selector_to_list_param(&selector);
    let lp = if selector_query.is_empty() {
        ListParams::default()
    } else {
        ListParams::default().labels(&selector_query)
    };
    match pod_api.list(&lp).await {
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

pub(crate) async fn populate_pdb_related(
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
    let selector_query = selector_to_list_param(selector);
    let lp = if selector_query.is_empty() {
        ListParams::default()
    } else {
        ListParams::default().labels(&selector_query)
    };
    match pod_api.list(&lp).await {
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

pub(crate) async fn populate_consumers(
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

pub(crate) async fn populate_pvc_related(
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

pub(crate) async fn populate_pv_related(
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

pub(crate) async fn populate_storage_class_related(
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

pub(crate) async fn populate_service_account_related(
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

pub(crate) async fn populate_role_related(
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

pub(crate) async fn populate_cluster_role_related(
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

pub(crate) async fn populate_role_binding_related(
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

pub(crate) async fn populate_cluster_role_binding_related(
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

pub(crate) async fn resolve_role_rules(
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

pub(crate) async fn list_kind_inventory<K>(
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

pub(crate) async fn populate_namespace_related(
    client: &Client,
    ns: &str,
    related: &mut KubeObjectRelatedDto,
) {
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

pub(crate) async fn populate_node_related(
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
