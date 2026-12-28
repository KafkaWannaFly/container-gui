//! Placeholder: macOS engine installation is not written yet.

use async_trait::async_trait;

use super::{Cleanup, IEngineInstaller, InstallCtx};
use crate::error::{AppError, AppResult};
use crate::models::dto::InstallRequest;
use crate::models::platform::HostPlatform;

#[derive(Default, bon::Builder)]
pub struct MacosEngineInstaller {}

fn not_implemented() -> AppError {
    AppError::NotImplemented {
        feature: "Engine installation",
        platform: HostPlatform::Macos,
    }
}

#[async_trait]
impl IEngineInstaller for MacosEngineInstaller {
    fn ensure_supported(&self) -> AppResult<()> {
        Err(not_implemented())
    }

    async fn install(&self, _ctx: &InstallCtx, _request: &InstallRequest) -> AppResult<String> {
        Err(not_implemented())
    }

    async fn clean_up(&self, _ctx: &InstallCtx, _cleanup: &Cleanup, _cancelled: bool) {}
}
