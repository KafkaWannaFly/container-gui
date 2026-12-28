//! Host capability probes for the onboarding wizard, one implementation per
//! OS. `app::bootstrap` picks one.

mod linux_environment_service;
mod macos_environment_service;
mod windows_environment_service;

use async_trait::async_trait;
pub use linux_environment_service::LinuxEnvironmentService;
pub use macos_environment_service::MacosEnvironmentService;
pub use windows_environment_service::WindowsEnvironmentService;

use crate::error::AppResult;
use crate::models::dto::{EnvironmentReportDto, PodmanMachineDto};

#[async_trait]
pub trait IEnvironmentService: Send + Sync {
    async fn report(&self) -> AppResult<EnvironmentReportDto>;
}

/// Distros owned by other tools; installing into them would clash.
pub fn is_managed_distro(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.starts_with("docker-desktop") || lower.starts_with("podman-machine")
}

/// Parse `podman machine list --format json` leniently: only name/running/
/// rootless are needed, and field casing varies across Podman versions.
pub fn parse_machines(text: &str) -> Vec<PodmanMachineDto> {
    let Ok(serde_json::Value::Array(items)) = serde_json::from_str::<serde_json::Value>(text)
    else {
        return Vec::new();
    };
    items
        .iter()
        .filter_map(|item| {
            let name = item.get("Name")?.as_str()?.to_string();
            let running = item
                .get("Running")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            let rootless = item
                .get("Rootless")
                .and_then(|v| v.as_bool())
                .unwrap_or(true);
            Some(PodmanMachineDto {
                name,
                running,
                rootless,
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn managed_distros_are_recognized() {
        assert!(is_managed_distro("docker-desktop"));
        assert!(is_managed_distro("Docker-Desktop-data"));
        assert!(is_managed_distro("podman-machine-default"));
        assert!(!is_managed_distro("Ubuntu-26.04"));
    }

    #[test]
    fn parses_podman_machines() {
        let text = r#"[{"Name":"podman-machine-default","Running":true,"Rootless":true}]"#;
        let machines = parse_machines(text);
        assert_eq!(machines.len(), 1);
        assert_eq!(machines[0].name, "podman-machine-default");
        assert!(machines[0].running);
        assert!(machines[0].rootless);
    }

    #[test]
    fn malformed_machine_json_is_empty() {
        assert!(parse_machines("not json").is_empty());
        assert!(parse_machines("{}").is_empty());
    }

    #[tokio::test]
    async fn unimplemented_platforms_report_it() {
        for service in [
            &MacosEnvironmentService::builder().build() as &dyn IEnvironmentService,
            &LinuxEnvironmentService::builder().build(),
        ] {
            let err = service.report().await.unwrap_err();
            assert_eq!(err.kind(), "not_implemented");
        }
    }
}
