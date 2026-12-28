//! Builds a kube client for one discovered cluster or bare endpoint. Kept
//! apart from discovery/lifecycle so the probe and the snapshot reader share
//! exactly the same kubeconfig, TLS and auth-plugin behavior.

use std::sync::Arc;
use std::time::Duration;

use kube::Client;
use kube::config::{Config, KubeConfigOptions, Kubeconfig};

use crate::repositories::{IKubeconfigRepository, IWslDistroRepository};

/// Budgets for one API call burst. A snapshot asks for many lists, so the
/// connect timeout stays small while reads get enough room for a slow WSL
/// share-backed cluster.
const API_CONNECT_TIMEOUT: Duration = Duration::from_secs(5);
const API_IO_TIMEOUT: Duration = Duration::from_secs(10);
/// Watches sit idle between events: reads must outlive the server's watch
/// window (290s), or quiet resource types drop and reconnect constantly.
const WATCH_READ_TIMEOUT: Duration = Duration::from_secs(295);

/// How long one client is expected to live, which decides its read timeout.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum ConnectMode {
    /// A one-off request burst (object detail, actions, probe).
    OneShot,
    /// A long-lived watch stream whose server side closes after ~290s.
    Watch,
    /// A followed Pod log stream with no server keepalive or idle end.
    LogStream,
}

pub(super) struct ConnectTarget<'a> {
    pub endpoint: &'a str,
    pub context: Option<&'a str>,
    pub distro: Option<&'a str>,
    pub mode: ConnectMode,
}

pub(super) async fn connect(
    kubeconfigs: &Arc<dyn IKubeconfigRepository>,
    distros: &Arc<dyn IWslDistroRepository>,
    target: ConnectTarget<'_>,
) -> Result<Client, String> {
    // Load the side's kubeconfig off the async runtime (a WSL read can boot
    // a stopped distro). A bare endpoint gets an anonymous config.
    let repo = kubeconfigs.clone();
    let distro_repo = distros.clone();
    let context = target.context.map(str::to_string);
    let read_context = context.clone();
    let distro = target.distro.map(str::to_string);
    let stored = tokio::task::spawn_blocking(move || match (&read_context, &distro) {
        (Some(_), Some(distro)) => {
            // Pair the read with the user `wsl.exe` would run as.
            let uid = distro_repo
                .list()
                .into_iter()
                .find(|entry| &entry.name == distro)
                .and_then(|entry| entry.default_uid);
            repo.wsl(distro, uid)
        }
        (Some(_), None) => repo.windows(),
        _ => None,
    })
    .await
    .ok()
    .flatten()
    // minikube stop leaves an empty kubeconfig skeleton behind; treat it as
    // absent so the connection falls back to the bare endpoint.
    .filter(|kubeconfig| !kubeconfig.contexts.is_empty());

    let (kubeconfig, context) = match stored {
        Some(kubeconfig) => (kubeconfig, context),
        None => match anonymous_kubeconfig(target.endpoint) {
            // No stored credentials: connect to the bare endpoint
            // anonymously rather than asking for a context the synthetic
            // config lacks.
            Some(kubeconfig) => (kubeconfig, None),
            None => return Err(format!("Invalid endpoint: {}", target.endpoint)),
        },
    };

    let options = KubeConfigOptions {
        context,
        ..Default::default()
    };
    let mut config = Config::from_custom_kubeconfig(kubeconfig, &options)
        .await
        .map_err(|err| err.to_string())?;
    config.connect_timeout = Some(API_CONNECT_TIMEOUT);
    config.read_timeout = match target.mode {
        ConnectMode::OneShot => Some(API_IO_TIMEOUT),
        ConnectMode::Watch => Some(WATCH_READ_TIMEOUT),
        // A quiet followed container can produce no bytes for minutes; any
        // client read timeout would sever the stream and drop the follow.
        ConnectMode::LogStream => None,
    };
    config.write_timeout = Some(API_IO_TIMEOUT);
    Client::try_from(config).map_err(|err| err.to_string())
}

/// An anonymous, certificate-skipping kubeconfig for probing a bare endpoint
/// the user typed in; `/version` is readable anonymously on typical clusters.
fn anonymous_kubeconfig(endpoint: &str) -> Option<Kubeconfig> {
    // Keep user input out of the YAML structure: only http(s) URLs without
    // whitespace or control characters are accepted.
    let valid = (endpoint.starts_with("https://") || endpoint.starts_with("http://"))
        && !endpoint
            .chars()
            .any(|c| c.is_whitespace() || c.is_control());
    if !valid {
        return None;
    }
    Kubeconfig::from_yaml(&format!(
        "apiVersion: v1\nkind: Config\nclusters:\n- name: probe\n  cluster:\n    server: {endpoint}\n    insecure-skip-tls-verify: true\ncontexts:\n- name: probe\n  context:\n    cluster: probe\ncurrent-context: probe\n"
    ))
    .ok()
}

#[cfg(test)]
mod tests {
    use super::anonymous_kubeconfig;

    #[test]
    fn anonymous_kubeconfig_rejects_non_urls() {
        assert!(anonymous_kubeconfig("https://127.0.0.1:6443").is_some());
        assert!(anonymous_kubeconfig("127.0.0.1:6443").is_none());
        assert!(anonymous_kubeconfig("https://x\ninjected: true").is_none());
    }
}
