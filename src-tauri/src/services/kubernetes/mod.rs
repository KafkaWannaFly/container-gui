//! Kubernetes cluster discovery and lifecycle for the settings view and the
//! status bar: scan kubeconfig contexts and minikube profiles on Windows and
//! (on request) inside WSL2 distros, probe endpoints with a real kube client,
//! and start/stop minikube clusters as cancellable streams.

mod kubernetes_service;

use std::sync::Arc;

use async_trait::async_trait;
pub use kubernetes_service::KubernetesService;

use crate::error::AppResult;
use crate::models::dto::{
    KubeClusterDto, KubeLifecycleEventDto, KubeLifecycleRequest, KubeProbeRequest, KubeStatusDto,
};
use crate::services::infrastructure::IEventSink;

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
