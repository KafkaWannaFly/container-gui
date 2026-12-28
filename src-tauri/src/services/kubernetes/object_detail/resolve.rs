use super::*;

pub(crate) fn short_kind(kind: &str) -> String {
    match kind {
        "PersistentVolumeClaim" => "PVC".to_string(),
        "PersistentVolume" => "PV".to_string(),
        "HorizontalPodAutoscaler" => "HPA".to_string(),
        "PodDisruptionBudget" => "PDB".to_string(),
        other => other.to_string(),
    }
}

pub(crate) fn resolve_builtin_resource(
    kind: &str,
    api_version: Option<&str>,
) -> Option<ResolvedResource> {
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

pub(crate) async fn resolve_resource(
    client: &Client,
    kind: &str,
    api_version: Option<&str>,
    discovery_cache: &DiscoveryCache,
) -> AppResult<ResolvedResource> {
    if let Some(resolved) = resolve_builtin_resource(kind, api_version) {
        return Ok(resolved);
    }
    if let Some(cached) = discovery_cache.get(kind, api_version) {
        return Ok(cached);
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
                    let resolved = ResolvedResource {
                        canonical_kind: short_kind(&ar.kind),
                        namespaced: caps.scope == Scope::Namespaced,
                        api_resource: ar,
                    };
                    discovery_cache.insert(kind, api_version, &resolved);
                    return Ok(resolved);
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
                let resolved = ResolvedResource {
                    canonical_kind: short_kind(&ar.kind),
                    namespaced: caps.scope == Scope::Namespaced,
                    api_resource: ar,
                };
                discovery_cache.insert(kind, api_version, &resolved);
                return Ok(resolved);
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
                    let resolved = ResolvedResource {
                        canonical_kind: short_kind(&ar.kind),
                        namespaced: caps.scope == Scope::Namespaced,
                        api_resource: ar,
                    };
                    discovery_cache.insert(kind, api_version, &resolved);
                    return Ok(resolved);
                }
            }
        }
    }

    Err(AppError::Message(match requested_av {
        Some(av) => format!("Kubernetes resource '{kind}' ({av}) was not found on this cluster."),
        None => format!("Kubernetes resource kind '{kind}' was not found on this cluster."),
    }))
}

pub(crate) fn require_namespace<'a>(
    namespace: Option<&'a str>,
    kind: &str,
    name: &str,
) -> AppResult<&'a str> {
    namespace
        .filter(|ns| !ns.is_empty())
        .ok_or_else(|| AppError::Message(format!("Namespace is required for {kind} '{name}'.")))
}

pub(crate) fn dynamic_api(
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

pub(crate) fn selector_to_list_param(selector: &LabelSelector) -> String {
    let mut parts = Vec::new();
    if let Some(labels) = selector.match_labels.as_ref() {
        for (key, value) in labels {
            parts.push(format!("{key}={value}"));
        }
    }
    for expression in selector.match_expressions.clone().unwrap_or_default() {
        let values = expression.values.unwrap_or_default().join(",");
        match expression.operator.as_str() {
            "In" => parts.push(format!("{} in ({values})", expression.key)),
            "NotIn" => parts.push(format!("{} notin ({values})", expression.key)),
            "Exists" => parts.push(expression.key.clone()),
            "DoesNotExist" => parts.push(format!("!{}", expression.key)),
            _ => {}
        }
    }
    parts.join(",")
}

pub(crate) fn object_selector_list_params(object: &serde_json::Value, kind: &str) -> ListParams {
    let selector = serde_json::from_value::<LabelSelector>(
        object
            .get("spec")
            .and_then(|spec| spec.get("selector"))
            .cloned()
            .unwrap_or(serde_json::Value::Null),
    )
    .ok();
    match selector {
        Some(selector) => {
            let query = selector_to_list_param(&selector);
            if query.is_empty() {
                ListParams::default()
            } else {
                log::debug!("filtering {kind} related objects by selector {query}");
                ListParams::default().labels(&query)
            }
        }
        None => ListParams::default(),
    }
}

pub(crate) fn is_cluster_scoped_kind(kind: &str) -> bool {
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
