use super::*;

pub(crate) async fn apply_object(
    client: Client,
    request: &KubeApplyRequest,
    discovery: &DiscoveryCache,
) -> AppResult<serde_json::Value> {
    let resolved = resolve_resource(
        &client,
        &request.kind,
        request.api_version.as_deref(),
        discovery,
    )
    .await?;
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

/// Remove Secret values and the last-applied manifest annotation from detail
/// payloads. Values only travel to the UI through `reveal_secret`.
pub(crate) fn redact_secret_object(object: &mut serde_json::Value, canonical_kind: &str) {
    if canonical_kind != "Secret" {
        return;
    }
    let Some(map) = object.as_object_mut() else {
        return;
    };
    for field in ["data", "stringData"] {
        if let Some(entries) = map.get_mut(field).and_then(|value| value.as_object_mut()) {
            for value in entries.values_mut() {
                *value = serde_json::Value::String(String::new());
            }
        }
    }
    if let Some(annotations) = map
        .get_mut("metadata")
        .and_then(|meta| meta.get_mut("annotations"))
        .and_then(|value| value.as_object_mut())
    {
        annotations.remove("kubectl.kubernetes.io/last-applied-configuration");
    }
}

pub(crate) async fn reveal_secret(
    client: Client,
    request: &KubeObjectRequest,
    discovery: &DiscoveryCache,
) -> AppResult<serde_json::Value> {
    let resolved = resolve_resource(
        &client,
        &request.kind,
        request.api_version.as_deref(),
        discovery,
    )
    .await?;
    if resolved.canonical_kind != "Secret" {
        return Err(AppError::Message(format!(
            "Reveal is only supported for Secret (got {}).",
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
    let dyn_obj = api.get(&request.name).await.map_err(|err| {
        AppError::Message(format!("Failed to get Secret '{}': {err}", request.name))
    })?;
    normalize_object_json(&dyn_obj, &resolved.api_resource)
}

pub(crate) fn normalize_object_json(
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

pub(crate) fn prepare_apply_payload(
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

    if !meta
        .get("resourceVersion")
        .and_then(|v| v.as_str())
        .is_some_and(|rv| !rv.is_empty())
    {
        return Err(AppError::Message(
            "Manifest is missing metadata.resourceVersion; reload the latest object before applying.".to_string(),
        ));
    }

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
