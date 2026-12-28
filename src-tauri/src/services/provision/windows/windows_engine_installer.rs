use async_trait::async_trait;

use super::super::provision_service::args;
use super::super::{Cleanup, IEngineInstaller, InstallCtx};
use super::{docker_wsl, podman};
use crate::error::AppResult;
use crate::models::dto::{InstallEngine, InstallRequest};

#[derive(Default, bon::Builder)]
pub struct WindowsEngineInstaller {}

#[async_trait]
impl IEngineInstaller for WindowsEngineInstaller {
    fn ensure_supported(&self) -> AppResult<()> {
        Ok(())
    }

    async fn install(&self, ctx: &InstallCtx, request: &InstallRequest) -> AppResult<String> {
        match request.engine {
            InstallEngine::Podman => podman::install(ctx, request).await,
            InstallEngine::DockerWsl => docker_wsl::install(ctx, request).await,
        }
    }

    async fn clean_up(&self, ctx: &InstallCtx, cleanup: &Cleanup, cancelled: bool) {
        if let Some(distro) = &cleanup.creating_distro {
            ctx.line(
                "stdout",
                format!("Removing partially registered distribution '{distro}'"),
            );
            let _ = ctx
                .runner
                .output("wsl.exe", &args(&["--unregister", distro]))
                .await;
        } else if cancelled && let Some(distro) = &cleanup.active_distro {
            // Killing wsl.exe does not stop the Linux side; stop package
            // managers/daemon setup that may still be running in the distro.
            let _ = ctx
                .runner
                .output(
                    "wsl.exe",
                    &args(&[
                        "-d",
                        distro,
                        "-u",
                        "root",
                        "-e",
                        "sh",
                        "-c",
                        "pkill -x apt-get; pkill -x apk; pkill -x curl; true",
                    ]),
                )
                .await;
        }
    }
}
