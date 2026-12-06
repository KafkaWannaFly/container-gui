//! Kubernetes cluster discovery and lifecycle for the settings view and the
//! status bar: scan kubeconfig contexts and minikube profiles on Windows and
//! inside every WSL2 distro, probe endpoints through kubectl, and start/stop
//! minikube clusters as cancellable streams.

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
    /// Scan Windows and every WSL2 distro for kubeconfig contexts and
    /// minikube profiles; one entry per endpoint, preferring the side that
    /// can control the cluster's lifecycle.
    async fn clusters(&self) -> Vec<KubeClusterDto>;
    /// Probe one cluster (or a bare endpoint) through kubectl without
    /// touching any stored configuration.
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
