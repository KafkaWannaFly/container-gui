use std::sync::Arc;

use tauri::State;
use tauri::ipc::Channel;

use crate::app::AppState;
use crate::error::AppResult;
use crate::models::dto::{
    KubeClusterDto, KubeLifecycleEventDto, KubeLifecycleRequest, KubeProbeRequest, KubeSnapshotDto,
    KubeSnapshotRequest, KubeStatusDto,
};

/// Discover Kubernetes clusters: kubeconfig contexts and minikube profiles
/// on Windows, plus every WSL2 distro when `include_wsl` is set. WSL reads
/// can boot stopped distros, so the frontend only asks for them when the
/// cluster list is opened or a scan is requested.
#[tauri::command]
pub async fn kubernetes_clusters(
    state: State<'_, AppState>,
    include_wsl: bool,
) -> AppResult<Vec<KubeClusterDto>> {
    Ok(state.kubernetes.clusters(include_wsl).await)
}

/// Probe one cluster (or a bare endpoint) with a real kube client.
#[tauri::command]
pub async fn kubernetes_probe(
    state: State<'_, AppState>,
    request: KubeProbeRequest,
) -> AppResult<KubeStatusDto> {
    Ok(state.kubernetes.probe(&request).await)
}

/// Read one point-in-time object graph for the Kubernetes workspace.
#[tauri::command]
pub async fn kubernetes_snapshot(
    state: State<'_, AppState>,
    request: KubeSnapshotRequest,
) -> AppResult<KubeSnapshotDto> {
    state.kubernetes.snapshot(&request).await
}

/// Start/stop a minikube cluster, streaming output into `on_event`.
/// Cancellable through `stop_stream(stream_id)`.
#[tauri::command]
pub async fn kubernetes_lifecycle(
    state: State<'_, AppState>,
    request: KubeLifecycleRequest,
    stream_id: String,
    on_event: Channel<KubeLifecycleEventDto>,
) -> AppResult<()> {
    state
        .kubernetes
        .lifecycle(request, stream_id, Arc::new(on_event))
        .await
}
