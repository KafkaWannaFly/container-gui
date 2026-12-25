//! Kubernetes cluster discovery and lifecycle for the settings view and the
//! status bar: scan kubeconfig contexts and minikube profiles on Windows and
//! (on request) inside WSL2 distros, probe endpoints with a real kube client,
//! and start/stop minikube clusters as cancellable streams. The workspace
//! snapshot reads the object graph with the same client construction.

mod common;
mod connection;
mod exec;
mod kube_api;
mod kubernetes_service;
mod logs;
mod object_detail;
mod watch;

use std::sync::Arc;

use async_trait::async_trait;
pub use kube_api::KubeApi;
pub use kubernetes_service::KubernetesService;

use crate::error::AppResult;
use crate::models::dto::{
    ExecEventDto, KubeApplyRequest, KubeClusterDto, KubeExecStartRequest, KubeLifecycleEventDto,
    KubeLifecycleRequest, KubeLogEventDto, KubeLogsRequest, KubeObjectActionRequest,
    KubeObjectDetailDto, KubeObjectRequest, KubeProbeRequest, KubeSnapshotDto, KubeSnapshotRequest,
    KubeStatusDto,
};
use crate::services::infrastructure::IEventSink;

/// Reads the object graph behind the Kubernetes workspace. Kept separate
/// from lifecycle: it talks to the API server and never touches process
/// control.
#[async_trait]
pub trait IKubeApi: Send + Sync {
    async fn snapshot(&self, request: &KubeSnapshotRequest) -> AppResult<KubeSnapshotDto>;
    async fn object_detail(&self, request: &KubeObjectRequest) -> AppResult<KubeObjectDetailDto>;
    async fn object_action(&self, request: &KubeObjectActionRequest) -> AppResult<String>;
    async fn apply_object(&self, request: &KubeApplyRequest) -> AppResult<serde_json::Value>;
    async fn reveal_secret(&self, request: &KubeObjectRequest) -> AppResult<serde_json::Value>;
    async fn stream_logs(
        &self,
        request: KubeLogsRequest,
        stream_id: String,
        sink: Arc<dyn IEventSink<KubeLogEventDto>>,
    ) -> AppResult<()>;
    async fn exec_start(
        &self,
        request: KubeExecStartRequest,
        stream_id: String,
        sink: Arc<dyn IEventSink<ExecEventDto>>,
    ) -> AppResult<()>;
    async fn exec_input(&self, stream_id: &str, data: &str) -> AppResult<()>;
    async fn exec_resize(&self, stream_id: &str, cols: u16, rows: u16) -> AppResult<()>;
}

#[async_trait]
pub trait IKubernetesService: Send + Sync {
    /// Scan the Windows side, and every WSL2 distro when `include_wsl` is
    /// set, for kubeconfig contexts and minikube profiles; one entry per
    /// endpoint, preferring the side that can control the cluster's
    /// lifecycle. WSL reads go through the `\\wsl.localhost` share and can
    /// boot a stopped distro, so callers keep `include_wsl` false until the
    /// user opens the cluster list or asks for a scan.
    async fn clusters(&self, include_wsl: bool) -> Vec<KubeClusterDto>;
    /// Probe one cluster (or a bare endpoint) with a real kube client
    /// without touching any stored configuration.
    async fn probe(&self, request: &KubeProbeRequest) -> KubeStatusDto;
    /// Read every object family the workspace renders, plus the ownership
    /// and reference edges between them, in one point-in-time snapshot.
    async fn snapshot(&self, request: &KubeSnapshotRequest) -> AppResult<KubeSnapshotDto>;
    /// Read the full manifest, events, and kind-specific companion data for
    /// a single Kubernetes object.
    async fn object_detail(&self, request: &KubeObjectRequest) -> AppResult<KubeObjectDetailDto>;
    /// Execute a lifecycle/control mutation on a single Kubernetes object.
    async fn object_action(&self, request: &KubeObjectActionRequest) -> AppResult<String>;
    /// Replace/apply an edited Kubernetes manifest JSON back to the cluster.
    async fn apply_object(&self, request: &KubeApplyRequest) -> AppResult<serde_json::Value>;
    /// Reveal a Secret's data after an explicit user action.
    async fn reveal_secret(&self, request: &KubeObjectRequest) -> AppResult<serde_json::Value>;
    /// Stream live logs from one or more Pod containers, cancellable via `stop_stream`.
    async fn stream_logs(
        &self,
        request: KubeLogsRequest,
        stream_id: String,
        sink: Arc<dyn IEventSink<KubeLogEventDto>>,
    ) -> AppResult<()>;
    /// Start an interactive TTY exec session inside a Pod container.
    async fn exec_start(
        &self,
        request: KubeExecStartRequest,
        stream_id: String,
        sink: Arc<dyn IEventSink<ExecEventDto>>,
    ) -> AppResult<()>;
    /// Send stdin data to a live Kubernetes Pod exec session.
    async fn exec_input(&self, stream_id: &str, data: &str) -> AppResult<()>;
    /// Resize the TTY of a live Kubernetes Pod exec session.
    async fn exec_resize(&self, stream_id: &str, cols: u16, rows: u16) -> AppResult<()>;
    /// Spawn a minikube start/stop that reports into `sink` until
    /// completion, failure, or cancellation via `stop_stream(stream_id)`.
    /// Returns immediately.
    async fn lifecycle(
        &self,
        request: KubeLifecycleRequest,
        stream_id: String,
        sink: Arc<dyn IEventSink<KubeLifecycleEventDto>>,
    ) -> AppResult<()>;
}
