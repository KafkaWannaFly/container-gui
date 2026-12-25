//! Small Kubernetes helpers shared by the workspace snapshot and object
//! detail modules, so graph IDs and Pod summaries cannot drift apart.

use std::collections::{BTreeMap, HashMap};

use k8s_openapi::api::core::v1::{ContainerStatus, Pod};
use k8s_openapi::apimachinery::pkg::apis::meta::v1::{LabelSelector, OwnerReference};

use crate::models::dto::KubeContainerDto;

pub(crate) fn controller_owner(
    references: Option<&Vec<OwnerReference>>,
) -> Option<&OwnerReference> {
    references.and_then(|list| list.iter().find(|r| r.controller.unwrap_or(false)))
}

pub(crate) fn node_id(kind: &str, namespace: &str, name: &str) -> String {
    format!("{kind}/{namespace}/{name}")
}

pub(crate) fn label_selector_matches(
    labels: &BTreeMap<String, String>,
    selector: &LabelSelector,
) -> bool {
    let match_labels = selector.match_labels.clone().unwrap_or_default();
    if !match_labels
        .iter()
        .all(|(key, value)| labels.get(key) == Some(value))
    {
        return false;
    }
    for expression in selector.match_expressions.clone().unwrap_or_default() {
        let values = expression.values.unwrap_or_default();
        let matched = match expression.operator.as_str() {
            "In" => values
                .iter()
                .any(|value| labels.get(&expression.key) == Some(value)),
            "NotIn" => !values
                .iter()
                .any(|value| labels.get(&expression.key) == Some(value)),
            "Exists" => labels.contains_key(&expression.key),
            "DoesNotExist" => !labels.contains_key(&expression.key),
            // An operator this code does not know selects nothing rather
            // than everything.
            _ => false,
        };
        if !matched {
            return false;
        }
    }
    true
}

pub(crate) fn container_state(status: Option<&ContainerStatus>) -> String {
    let Some(state) = status.and_then(|status| status.state.as_ref()) else {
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

pub(crate) fn pod_containers(pod: &Pod) -> Vec<KubeContainerDto> {
    let statuses: HashMap<&str, &ContainerStatus> = pod
        .status
        .as_ref()
        .and_then(|status| status.container_statuses.as_ref())
        .map(|list| {
            list.iter()
                .map(|status| (status.name.as_str(), status))
                .collect()
        })
        .unwrap_or_default();
    pod.spec
        .as_ref()
        .map(|spec| {
            spec.containers
                .iter()
                .map(|container| {
                    let status = statuses.get(container.name.as_str()).copied();
                    KubeContainerDto {
                        name: container.name.clone(),
                        image: status
                            .map(|status| status.image.clone())
                            .or_else(|| container.image.clone())
                            .unwrap_or_default(),
                        ready: status.is_some_and(|status| status.ready),
                        restarts: status.map(|status| status.restart_count).unwrap_or(0),
                        last_restart_at: status
                            .and_then(|status| status.last_state.as_ref())
                            .and_then(|state| state.terminated.as_ref())
                            .and_then(|terminated| terminated.finished_at.as_ref())
                            .map(|time| time.0.to_string()),
                        state: container_state(status),
                    }
                })
                .collect()
        })
        .unwrap_or_default()
}
