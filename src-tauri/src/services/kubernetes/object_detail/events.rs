use super::*;

pub(crate) async fn fetch_events_for_object(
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

pub(crate) async fn fetch_child_pod_events(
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

pub(crate) fn event_to_dto(event: &Event) -> KubeEventDto {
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
pub(crate) fn timestamp_sort_key(ts: Option<&str>) -> (&str, &str) {
    let Some(raw) = ts else {
        return ("", "");
    };
    let trimmed = raw.strip_suffix('Z').unwrap_or(raw);
    match trimmed.split_once('.') {
        Some((secs, frac)) => (secs, frac),
        None => (trimmed, ""),
    }
}

pub(crate) fn sort_events_newest_first(events: &mut [KubeEventDto]) {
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
