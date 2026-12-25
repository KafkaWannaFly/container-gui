use std::sync::Arc;

use tauri::State;
use tauri::ipc::Channel;

use crate::app::AppState;
use crate::error::AppResult;
use crate::models::dto::{
    ExecEventDto, KubeApplyRequest, KubeClusterDto, KubeExecStartRequest, KubeLifecycleEventDto,
    KubeLifecycleRequest, KubeLogEventDto, KubeLogsRequest, KubeObjectActionRequest,
    KubeObjectDetailDto, KubeObjectRequest, KubeProbeRequest, KubeSnapshotDto, KubeSnapshotRequest,
    KubeStatusDto,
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

/// Fetch the live manifest, events, and companion resources for one Kubernetes object.
#[tauri::command]
pub async fn kubernetes_object_detail(
    state: State<'_, AppState>,
    request: KubeObjectRequest,
) -> AppResult<KubeObjectDetailDto> {
    state.kubernetes.object_detail(&request).await
}

/// Execute a lifecycle/control mutation (scale, restart, rollback, trigger, suspend, rerun, cordon, delete).
#[tauri::command]
pub async fn kubernetes_object_action(
    state: State<'_, AppState>,
    request: KubeObjectActionRequest,
) -> AppResult<String> {
    state.kubernetes.object_action(&request).await
}

/// Apply an edited Kubernetes object manifest JSON back to the cluster.
#[tauri::command]
pub async fn kubernetes_apply_object(
    state: State<'_, AppState>,
    request: KubeApplyRequest,
) -> AppResult<serde_json::Value> {
    state.kubernetes.apply_object(&request).await
}

/// Reveal the full manifest/data of a Secret on explicit user request.
#[tauri::command]
pub async fn kubernetes_reveal_secret(
    state: State<'_, AppState>,
    request: KubeObjectRequest,
) -> AppResult<serde_json::Value> {
    state.kubernetes.reveal_secret(&request).await
}

/// Stream live logs from one or more Pod containers, cancellable via `stop_stream`.
#[tauri::command]
pub async fn kubernetes_stream_logs(
    state: State<'_, AppState>,
    request: KubeLogsRequest,
    stream_id: String,
    on_event: Channel<KubeLogEventDto>,
) -> AppResult<()> {
    state
        .kubernetes
        .stream_logs(request, stream_id, Arc::new(on_event))
        .await
}

/// Start an interactive TTY exec session inside a Kubernetes Pod container.
#[tauri::command]
pub async fn kubernetes_exec_start(
    state: State<'_, AppState>,
    request: KubeExecStartRequest,
    stream_id: String,
    on_event: Channel<ExecEventDto>,
) -> AppResult<()> {
    state
        .kubernetes
        .exec_start(request, stream_id, Arc::new(on_event))
        .await
}

/// Send stdin bytes to a running Kubernetes Pod exec session.
#[tauri::command]
pub async fn kubernetes_exec_input(
    state: State<'_, AppState>,
    stream_id: String,
    data: String,
) -> AppResult<()> {
    state.kubernetes.exec_input(&stream_id, &data).await
}

/// Resize the TTY of a running Kubernetes Pod exec session.
#[tauri::command]
pub async fn kubernetes_exec_resize(
    state: State<'_, AppState>,
    stream_id: String,
    cols: u16,
    rows: u16,
) -> AppResult<()> {
    state.kubernetes.exec_resize(&stream_id, cols, rows).await
}
