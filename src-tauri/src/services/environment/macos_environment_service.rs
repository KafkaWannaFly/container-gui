//! Placeholder: macOS host probes are not written yet.

use async_trait::async_trait;

use super::IEnvironmentService;
use crate::error::{AppError, AppResult};
use crate::models::dto::EnvironmentReportDto;
use crate::models::platform::HostPlatform;

#[derive(Default, bon::Builder)]
pub struct MacosEnvironmentService {}

#[async_trait]
impl IEnvironmentService for MacosEnvironmentService {
    async fn report(&self) -> AppResult<EnvironmentReportDto> {
        Err(AppError::NotImplemented {
            feature: "Engine setup",
            platform: HostPlatform::Macos,
        })
    }
}
