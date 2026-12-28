//! Engine onboarding: install a backend-only container engine and connect
//! the session to it. What gets installed is up to the per-OS
//! [`IEngineInstaller`] (Windows: Podman machine, or the real Docker daemon
//! in a new or existing WSL distro). Installs stream phases/output into a channel
//! and are cancellable through the stream registry.

mod linux_engine_installer;
mod macos_engine_installer;
mod provision_service;
mod windows;

use std::sync::Arc;

use async_trait::async_trait;
pub use linux_engine_installer::LinuxEngineInstaller;
pub use macos_engine_installer::MacosEngineInstaller;
pub use provision_service::{Cleanup, InstallCtx, ProvisionService};
pub use windows::WindowsEngineInstaller;

use crate::error::AppResult;
use crate::models::dto::{InstallEventDto, InstallRequest};
use crate::services::infrastructure::IEventSink;

#[async_trait]
pub trait IProvisionService: Send + Sync {
    /// Spawn an install that reports into `sink` until completion, failure,
    /// or cancellation via `stop_stream(stream_id)`. Returns immediately.
    async fn install(
        &self,
        request: InstallRequest,
        stream_id: String,
        sink: Arc<dyn IEventSink<InstallEventDto>>,
    ) -> AppResult<()>;
}

/// Per-OS engine installation.
#[async_trait]
pub trait IEngineInstaller: Send + Sync {
    /// Fails when this platform cannot install engines, before anything starts.
    fn ensure_supported(&self) -> AppResult<()>;
    /// Returns the final machine or distribution name.
    async fn install(&self, ctx: &InstallCtx, request: &InstallRequest) -> AppResult<String>;
    /// Undo recorded leftovers after a failed or cancelled install.
    async fn clean_up(&self, ctx: &InstallCtx, cleanup: &Cleanup, cancelled: bool);
}
