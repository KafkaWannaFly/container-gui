//! Cluster discovery and lifecycle. Discovery reads kubeconfig documents
//! through the repository (host and `\\wsl.localhost`) and walks them
//! with the kube crate's types; probes build a real `kube::Client`, so TLS,
//! client certificates and auth plugins behave exactly as kubectl would.
//! Lifecycle still runs the minikube CLI — no library provisions clusters —
//! as a cancellable stream, mirroring the engine installer.

use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use futures_util::future::join_all;
use kube::config::Kubeconfig;

use super::connection::{self, ConnectMode, ConnectTarget};
use super::{IKubeApi, IKubernetesService};
use crate::error::{AppError, AppResult};
use crate::models::dto::{
    ExecEventDto, KubeApplyRequest, KubeClusterDto, KubeConnectionState, KubeExecStartRequest,
    KubeLifecycleAction, KubeLifecycleEventDto, KubeLifecycleRequest, KubeLogEventDto,
    KubeLogsRequest, KubeObjectActionRequest, KubeObjectDetailDto, KubeObjectRequest,
    KubeProbeRequest, KubeSnapshotDto, KubeSnapshotRequest, KubeSource, KubeStatusDto,
    ProcessLineDto,
};
use crate::repositories::{IKubeconfigRepository, IStreamRegistry, IWslDistroRepository};
use crate::services::environment::is_managed_distro;
use crate::services::infrastructure::{IEventSink, IProcessRunner};

/// Output lines kept for error messages of commands that fail. Short on
/// purpose: the tail ends up in a UI toast.
const TAIL_LINES: usize = 6;

#[derive(bon::Builder)]
pub struct KubernetesService {
    runner: Arc<dyn IProcessRunner>,
    streams: Arc<dyn IStreamRegistry>,
    kubeconfigs: Arc<dyn IKubeconfigRepository>,
    distros: Arc<dyn IWslDistroRepository>,
    kube: Arc<dyn IKubeApi>,
    #[builder(skip)]
    busy: Arc<AtomicBool>,
}

#[async_trait]
impl IKubernetesService for KubernetesService {
    async fn clusters(&self, include_wsl: bool) -> Vec<KubeClusterDto> {
        let repo = self.kubeconfigs.clone();
        let host = tokio::task::spawn_blocking(move || {
            let kubeconfig = repo.host();
            let profiles = repo.minikube_profiles(None, None);
            side_clusters(kubeconfig.as_ref(), &profiles, None)
        })
        .await
        .unwrap_or_default();
        // WSL reads go through the \\wsl.localhost share and boot stopped
        // distros, so they only run when the user asked for a full scan.
        let wsl = if include_wsl {
            // The Lxss registry read is synchronous; keep it off the runtime.
            let distros = self.distros.clone();
            let distros = tokio::task::spawn_blocking(move || distros.list())
                .await
                .unwrap_or_default()
                .into_iter()
                .filter(|distro| distro.version == 2 && !is_managed_distro(&distro.name))
                .collect::<Vec<_>>();
            join_all(distros.into_iter().map(|distro| {
                let repo = self.kubeconfigs.clone();
                tokio::task::spawn_blocking(move || {
                    let kubeconfig = repo.wsl(&distro.name, distro.default_uid);
                    let profiles = repo.minikube_profiles(Some(&distro.name), distro.default_uid);
                    side_clusters(kubeconfig.as_ref(), &profiles, Some(&distro.name))
                })
            }))
            .await
        } else {
            Vec::new()
        };
        let mut all = host;
        for result in wsl {
            match result {
                Ok(clusters) => all.extend(clusters),
                Err(err) => log::warn!("kubernetes WSL scan task failed: {err}"),
            }
        }
        borrow_endpoints(&mut all);
        dedup_by_endpoint(all)
    }

    async fn probe(&self, request: &KubeProbeRequest) -> KubeStatusDto {
        let unreachable = |message: String| KubeStatusDto {
            endpoint: request.endpoint.clone(),
            state: KubeConnectionState::Unreachable,
            version: None,
            message: Some(message),
        };
        let client = match connection::connect(
            &self.kubeconfigs,
            &self.distros,
            ConnectTarget {
                endpoint: &request.endpoint,
                context: request.context.as_deref(),
                distro: request.distro.as_deref(),
                mode: ConnectMode::OneShot,
            },
        )
        .await
        {
            Ok(client) => client,
            Err(message) => return unreachable(message),
        };
        match client.apiserver_version().await {
            Ok(info) => KubeStatusDto {
                endpoint: request.endpoint.clone(),
                state: KubeConnectionState::Connected,
                version: Some(info.git_version),
                message: None,
            },
            Err(err) => unreachable(format!("{}: {err}", request.endpoint)),
        }
    }

    async fn snapshot(&self, request: &KubeSnapshotRequest) -> AppResult<KubeSnapshotDto> {
        self.kube.snapshot(request).await
    }

    async fn object_detail(&self, request: &KubeObjectRequest) -> AppResult<KubeObjectDetailDto> {
        self.kube.object_detail(request).await
    }

    async fn object_action(&self, request: &KubeObjectActionRequest) -> AppResult<String> {
        self.kube.object_action(request).await
    }

    async fn apply_object(&self, request: &KubeApplyRequest) -> AppResult<serde_json::Value> {
        self.kube.apply_object(request).await
    }

    async fn reveal_secret(&self, request: &KubeObjectRequest) -> AppResult<serde_json::Value> {
        self.kube.reveal_secret(request).await
    }

    async fn stream_logs(
        &self,
        request: KubeLogsRequest,
        stream_id: String,
        sink: Arc<dyn IEventSink<KubeLogEventDto>>,
    ) -> AppResult<()> {
        self.kube.stream_logs(request, stream_id, sink).await
    }

    async fn exec_start(
        &self,
        request: KubeExecStartRequest,
        stream_id: String,
        sink: Arc<dyn IEventSink<ExecEventDto>>,
    ) -> AppResult<()> {
        self.kube.exec_start(request, stream_id, sink).await
    }

    async fn exec_input(&self, stream_id: &str, data: &str) -> AppResult<()> {
        self.kube.exec_input(stream_id, data).await
    }

    async fn exec_resize(&self, stream_id: &str, cols: u16, rows: u16) -> AppResult<()> {
        self.kube.exec_resize(stream_id, cols, rows).await
    }

    async fn lifecycle(
        &self,
        request: KubeLifecycleRequest,
        stream_id: String,
        sink: Arc<dyn IEventSink<KubeLifecycleEventDto>>,
    ) -> AppResult<()> {
        validate_name("Profile", &request.profile)?;
        if let Some(distro) = &request.distro {
            validate_name("Distribution name", distro)?;
        }
        let lease = BusyLease::acquire(&self.busy).ok_or_else(|| {
            AppError::Message(
                "A cluster start/stop is already in progress — wait for it to finish or cancel it"
                    .to_string(),
            )
        })?;
        log::info!(
            "kubernetes lifecycle: {} profile={} distro={:?}",
            match request.action {
                KubeLifecycleAction::Start => "start",
                KubeLifecycleAction::Stop => "stop",
            },
            request.profile,
            request.distro
        );
        let action = match request.action {
            KubeLifecycleAction::Start => "start",
            KubeLifecycleAction::Stop => "stop",
        };
        let args = vec![
            action.to_string(),
            "-p".to_string(),
            request.profile.clone(),
        ];
        let (program, argv) = wrap_for_distro(request.distro.as_deref(), "minikube", args);
        let ticket = self.streams.register(stream_id.clone());
        let runner = self.runner.clone();
        let streams = self.streams.clone();
        let mut cancelled = ticket.cancelled;
        let token = ticket.token;

        tokio::spawn(async move {
            let adapter = Arc::new(LineAdapter {
                sink: sink.clone(),
                tail: Mutex::new(VecDeque::new()),
            });
            let result = tokio::select! {
                _ = &mut cancelled => Err(AppError::Cancelled),
                res = runner.stream(&program, &argv, adapter.clone()) => res,
            };
            let error = match result {
                Ok(0) => None,
                Ok(code) => Some(format!(
                    "minikube {action} exited with {code}{}",
                    adapter.tail_suffix()
                )),
                Err(AppError::Cancelled) => Some("Cancelled".to_string()),
                Err(err) => Some(err.to_string()),
            };
            // Free the slot before announcing the end so a retry is accepted.
            drop(lease);
            let _ = sink.send(KubeLifecycleEventDto::End { error });
            streams.finish(&stream_id, token);
        });
        Ok(())
    }
}

/// Holds the single lifecycle slot; releases it on drop.
struct BusyLease(Arc<AtomicBool>);

impl BusyLease {
    fn acquire(flag: &Arc<AtomicBool>) -> Option<Self> {
        flag.compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .ok()
            .map(|_| Self(flag.clone()))
    }
}

impl Drop for BusyLease {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

/// Forwards runner output lines into the lifecycle sink, keeping the most
/// recent ones for error messages.
struct LineAdapter {
    sink: Arc<dyn IEventSink<KubeLifecycleEventDto>>,
    tail: Mutex<VecDeque<String>>,
}

impl LineAdapter {
    fn tail_suffix(&self) -> String {
        self.tail
            .lock()
            .map(|tail| {
                if tail.is_empty() {
                    String::new()
                } else {
                    format!(":\n{}", tail.iter().cloned().collect::<Vec<_>>().join("\n"))
                }
            })
            .unwrap_or_default()
    }
}

impl IEventSink<ProcessLineDto> for LineAdapter {
    fn send(&self, line: ProcessLineDto) -> bool {
        if let Ok(mut tail) = self.tail.lock() {
            if tail.len() == TAIL_LINES {
                tail.pop_front();
            }
            tail.push_back(line.text.clone());
        }
        self.sink.send(KubeLifecycleEventDto::Line {
            stream: line.stream,
            text: line.text,
        })
    }
}

/// Run `program args…` on the host, or inside a distro through a
/// login shell (so `~/.local/bin` installs are on PATH).
fn wrap_for_distro(
    distro: Option<&str>,
    program: &str,
    args: Vec<String>,
) -> (String, Vec<String>) {
    match distro {
        None => (program.to_string(), args),
        Some(distro) => {
            let mut parts = vec![program.to_string()];
            parts.extend(args);
            let command = parts
                .iter()
                .map(|part| shell_quote(part))
                .collect::<Vec<_>>()
                .join(" ");
            (
                "wsl.exe".to_string(),
                vec![
                    "-d".to_string(),
                    distro.to_string(),
                    "--".to_string(),
                    "bash".to_string(),
                    "-lc".to_string(),
                    command,
                ],
            )
        }
    }
}

/// POSIX single-quote escaping for arguments embedded in `bash -lc`.
fn shell_quote(value: &str) -> String {
    let safe = !value.is_empty()
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b"_@%+=:,./-".contains(&byte));
    if safe {
        value.to_string()
    } else {
        format!("'{}'", value.replace('\'', r"'\''"))
    }
}

/// Reject anything that could be misread as an option or shell syntax by
/// wsl.exe/minikube before it reaches a command line.
fn validate_name(label: &str, name: &str) -> AppResult<()> {
    let bytes = name.as_bytes();
    let valid = !bytes.is_empty()
        && bytes.len() <= 64
        && bytes[0].is_ascii_alphanumeric()
        && bytes
            .iter()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b'-'));
    if valid {
        Ok(())
    } else {
        Err(AppError::Message(format!(
            "{label} '{name}' is invalid — use 1-64 letters, digits, '.', '_' or '-', starting with a letter or digit"
        )))
    }
}

/// Turn one side's kubeconfig into cluster entries; a context whose name
/// matches a minikube profile is lifecycle-controllable, `kind-*` are kind.
/// minikube removes a stopped cluster's kubeconfig entries (`KeepContext`
/// defaults to false), so profiles without a context become entries too —
/// with an empty endpoint until a start assigns one.
fn side_clusters(
    kubeconfig: Option<&Kubeconfig>,
    profiles: &[String],
    distro: Option<&str>,
) -> Vec<KubeClusterDto> {
    let source = if distro.is_some() {
        KubeSource::Wsl
    } else {
        KubeSource::Host
    };
    let id = |name: &str| match distro {
        Some(distro) => format!("wsl:{distro}:{name}"),
        None => format!("host:{name}"),
    };
    let mut entries: Vec<KubeClusterDto> = Vec::new();
    if let Some(kubeconfig) = kubeconfig {
        for named in &kubeconfig.contexts {
            let Some(context) = named.context.as_ref() else {
                continue;
            };
            let Some(server) = kubeconfig
                .clusters
                .iter()
                .find(|cluster| cluster.name == context.cluster)
                .and_then(|cluster| cluster.cluster.as_ref())
                .and_then(|cluster| cluster.server.clone())
            else {
                continue;
            };
            let profile = profiles.iter().find(|profile| *profile == &named.name);
            let provider = if profile.is_some() {
                "minikube"
            } else if named.name.starts_with("kind-") {
                "kind"
            } else {
                "other"
            };
            entries.push(KubeClusterDto {
                id: id(&named.name),
                name: named.name.clone(),
                endpoint: server,
                source,
                distro: distro.map(str::to_string),
                provider: provider.to_string(),
                profile: profile.cloned(),
            });
        }
    }
    for profile in profiles {
        if entries.iter().any(|entry| entry.name == *profile) {
            continue;
        }
        entries.push(KubeClusterDto {
            id: id(profile),
            name: profile.clone(),
            endpoint: String::new(),
            source,
            distro: distro.map(str::to_string),
            provider: "minikube".to_string(),
            profile: Some(profile.clone()),
        });
    }
    entries
}

/// A stopped profile has no endpoint of its own; borrow one from a
/// same-named context on another side (e.g. a host kubeconfig pointing
/// at the WSL cluster) — but only when that name maps to a single endpoint.
fn borrow_endpoints(clusters: &mut [KubeClusterDto]) {
    let mut known: std::collections::HashMap<String, String> = std::collections::HashMap::new();
    let mut ambiguous: std::collections::HashSet<String> = std::collections::HashSet::new();
    for cluster in clusters.iter().filter(|c| !c.endpoint.is_empty()) {
        match known.get(&cluster.name) {
            Some(existing) if *existing != cluster.endpoint => {
                ambiguous.insert(cluster.name.clone());
            }
            _ => {
                known.insert(cluster.name.clone(), cluster.endpoint.clone());
            }
        }
    }
    for cluster in clusters.iter_mut().filter(|c| c.endpoint.is_empty()) {
        if !ambiguous.contains(&cluster.name)
            && let Some(endpoint) = known.get(&cluster.name)
        {
            cluster.endpoint = endpoint.clone();
        }
    }
}

/// The same endpoint can be known on both sides (a host kubeconfig
/// pointing at a WSL cluster). Keep one entry per endpoint, preferring the
/// side that can start/stop it, then the WSL side. Entries without an
/// endpoint are kept per identity.
///
/// Limitation: two contexts pointing at the same server with *different*
/// credentials collapse into one entry — the preferred side's credentials
/// win and the other context is not offered separately.
fn dedup_by_endpoint(clusters: Vec<KubeClusterDto>) -> Vec<KubeClusterDto> {
    fn rank(cluster: &KubeClusterDto) -> u8 {
        u8::from(cluster.profile.is_some()) * 2 + u8::from(cluster.source == KubeSource::Wsl)
    }
    let mut kept: Vec<KubeClusterDto> = Vec::new();
    for cluster in clusters {
        let same = |item: &KubeClusterDto| {
            if cluster.endpoint.is_empty() {
                item.id == cluster.id
            } else {
                item.endpoint == cluster.endpoint
            }
        };
        if let Some(existing) = kept.iter_mut().find(|item| same(item)) {
            if rank(&cluster) > rank(existing) {
                *existing = cluster;
            }
        } else {
            kept.push(cluster);
        }
    }
    kept
}

#[cfg(test)]
mod tests {
    use std::io::{Read, Write};
    use std::time::Duration;

    use tokio::sync::mpsc;

    use super::*;
    use crate::repositories::memory::InMemoryStreamRegistry;
    use crate::repositories::{StreamTicket, WslDistro};
    use crate::services::infrastructure::ProcessOutput;

    const KUBECONFIG: &str = "apiVersion: v1\nkind: Config\nclusters:\n- name: minikube\n  cluster:\n    server: https://127.0.0.1:18443\n- name: kind-dev\n  cluster:\n    server: https://127.0.0.1:40001\ncontexts:\n- name: minikube\n  context:\n    cluster: minikube\n- name: kind-dev\n  context:\n    cluster: kind-dev\n- name: orphan\n  context:\n    cluster: missing\ncurrent-context: minikube\n";

    fn kubeconfig() -> Kubeconfig {
        Kubeconfig::from_yaml(KUBECONFIG).expect("valid kubeconfig")
    }

    /// In-memory repository: the same documents on both sides. Records the
    /// uids it was asked to read as, so tests can assert user pairing.
    struct FakeRepo {
        host: Option<Kubeconfig>,
        wsl: Option<Kubeconfig>,
        profiles: Vec<String>,
        seen_uids: Mutex<Vec<Option<u32>>>,
    }

    impl FakeRepo {
        fn new() -> Self {
            Self {
                host: Some(kubeconfig()),
                wsl: Some(kubeconfig()),
                profiles: vec!["minikube".to_string()],
                seen_uids: Mutex::new(Vec::new()),
            }
        }
    }

    impl IKubeconfigRepository for FakeRepo {
        fn host(&self) -> Option<Kubeconfig> {
            self.host.clone()
        }
        fn wsl(&self, _distro: &str, default_uid: Option<u32>) -> Option<Kubeconfig> {
            self.seen_uids.lock().unwrap().push(default_uid);
            self.wsl.clone()
        }
        fn minikube_profiles(
            &self,
            distro: Option<&str>,
            _default_uid: Option<u32>,
        ) -> Vec<String> {
            if distro.is_some() {
                self.profiles.clone()
            } else {
                Vec::new()
            }
        }
    }

    /// Registered distros: one usable WSL2, plus entries the scan must skip.
    struct FakeDistros;

    impl IWslDistroRepository for FakeDistros {
        fn list(&self) -> Vec<WslDistro> {
            vec![
                WslDistro {
                    name: "Ubuntu-26.04".to_string(),
                    version: 2,
                    default_uid: Some(1000),
                },
                WslDistro {
                    name: "docker-desktop".to_string(),
                    version: 2,
                    default_uid: Some(0),
                },
                WslDistro {
                    name: "Old-WSL1".to_string(),
                    version: 1,
                    default_uid: None,
                },
            ]
        }
    }

    /// Lifecycle stream exits with `stream_code`, or hangs until cancelled
    /// when `None`. Discovery no longer runs any probe commands.
    struct FakeRunner {
        stream_code: Option<i32>,
    }

    #[async_trait]
    impl IProcessRunner for FakeRunner {
        async fn output(&self, program: &str, _args: &[String]) -> AppResult<ProcessOutput> {
            Err(AppError::ProgramNotFound {
                program: program.to_string(),
            })
        }

        async fn stream(
            &self,
            _program: &str,
            _args: &[String],
            sink: Arc<dyn IEventSink<ProcessLineDto>>,
        ) -> AppResult<i32> {
            let _ = sink.send(ProcessLineDto {
                stream: "stdout".to_string(),
                text: "fake line".to_string(),
            });
            match self.stream_code {
                Some(code) => Ok(code),
                None => std::future::pending().await,
            }
        }
    }

    /// Stream registry that records `finish` calls.
    #[derive(Default)]
    struct RecordingStreams {
        inner: InMemoryStreamRegistry,
        finished: Mutex<Vec<String>>,
    }

    impl IStreamRegistry for RecordingStreams {
        fn register(&self, stream_id: String) -> StreamTicket {
            self.inner.register(stream_id)
        }
        fn cancel(&self, stream_id: &str) {
            self.inner.cancel(stream_id);
        }
        fn cancel_all(&self) {
            self.inner.cancel_all();
        }
        fn finish(&self, stream_id: &str, token: u64) {
            self.finished.lock().unwrap().push(stream_id.to_string());
            self.inner.finish(stream_id, token);
        }
        fn register_pull(&self, image: String) -> tokio::sync::oneshot::Receiver<()> {
            self.inner.register_pull(image)
        }
        fn cancel_pull(&self, image: &str) {
            self.inner.cancel_pull(image);
        }
        fn finish_pull(&self, image: &str) {
            self.inner.finish_pull(image);
        }
    }

    struct ChannelSink(mpsc::UnboundedSender<KubeLifecycleEventDto>);

    impl IEventSink<KubeLifecycleEventDto> for ChannelSink {
        fn send(&self, event: KubeLifecycleEventDto) -> bool {
            self.0.send(event).is_ok()
        }
    }

    /// The lifecycle/probe tests never read a snapshot; the real adapter is
    /// covered by its own module tests.
    struct FakeKube;

    #[async_trait]
    impl IKubeApi for FakeKube {
        async fn snapshot(&self, _request: &KubeSnapshotRequest) -> AppResult<KubeSnapshotDto> {
            Err(AppError::Message(
                "not implemented in this test".to_string(),
            ))
        }

        async fn object_detail(
            &self,
            _request: &KubeObjectRequest,
        ) -> AppResult<KubeObjectDetailDto> {
            Err(AppError::Message(
                "not implemented in this test".to_string(),
            ))
        }

        async fn object_action(&self, _request: &KubeObjectActionRequest) -> AppResult<String> {
            Err(AppError::Message(
                "not implemented in this test".to_string(),
            ))
        }

        async fn apply_object(&self, _request: &KubeApplyRequest) -> AppResult<serde_json::Value> {
            Err(AppError::Message(
                "not implemented in this test".to_string(),
            ))
        }

        async fn reveal_secret(
            &self,
            _request: &KubeObjectRequest,
        ) -> AppResult<serde_json::Value> {
            Err(AppError::Message(
                "not implemented in this test".to_string(),
            ))
        }

        async fn stream_logs(
            &self,
            _request: KubeLogsRequest,
            _stream_id: String,
            _sink: Arc<dyn IEventSink<KubeLogEventDto>>,
        ) -> AppResult<()> {
            Err(AppError::Message(
                "not implemented in this test".to_string(),
            ))
        }

        async fn exec_start(
            &self,
            _request: KubeExecStartRequest,
            _stream_id: String,
            _sink: Arc<dyn IEventSink<ExecEventDto>>,
        ) -> AppResult<()> {
            Err(AppError::Message(
                "not implemented in this test".to_string(),
            ))
        }

        async fn exec_input(&self, _stream_id: &str, _data: &str) -> AppResult<()> {
            Err(AppError::Message(
                "not implemented in this test".to_string(),
            ))
        }

        async fn exec_resize(&self, _stream_id: &str, _cols: u16, _rows: u16) -> AppResult<()> {
            Err(AppError::Message(
                "not implemented in this test".to_string(),
            ))
        }
    }

    fn service(
        repo: FakeRepo,
        stream_code: Option<i32>,
    ) -> (KubernetesService, Arc<RecordingStreams>) {
        let streams = Arc::new(RecordingStreams::default());
        let service = KubernetesService::builder()
            .runner(Arc::new(FakeRunner { stream_code }))
            .streams(streams.clone())
            .kubeconfigs(Arc::new(repo))
            .distros(Arc::new(FakeDistros))
            .kube(Arc::new(FakeKube))
            .build();
        (service, streams)
    }

    fn sink() -> (
        Arc<ChannelSink>,
        mpsc::UnboundedReceiver<KubeLifecycleEventDto>,
    ) {
        let (tx, rx) = mpsc::unbounded_channel();
        (Arc::new(ChannelSink(tx)), rx)
    }

    async fn end_error(rx: &mut mpsc::UnboundedReceiver<KubeLifecycleEventDto>) -> Option<String> {
        let wait = async {
            while let Some(event) = rx.recv().await {
                if let KubeLifecycleEventDto::End { error } = event {
                    return error;
                }
            }
            panic!("sink closed without End");
        };
        tokio::time::timeout(Duration::from_secs(10), wait)
            .await
            .expect("End event")
    }

    fn start_request() -> KubeLifecycleRequest {
        KubeLifecycleRequest {
            action: KubeLifecycleAction::Start,
            profile: "minikube".to_string(),
            distro: Some("Ubuntu-26.04".to_string()),
        }
    }

    /// One-shot plain-HTTP server answering `/version` like an apiserver.
    fn version_server() -> String {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        std::thread::spawn(move || {
            if let Ok((mut stream, _)) = listener.accept() {
                let mut buf = [0u8; 4096];
                let _ = stream.read(&mut buf);
                let body = r#"{"major":"1","minor":"37","gitVersion":"v1.37.0"}"#;
                let response = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
                let _ = stream.write_all(response.as_bytes());
            }
        });
        format!("http://{addr}")
    }

    #[test]
    fn side_clusters_mark_minikube_and_kind_providers() {
        let kubeconfig = kubeconfig();
        let clusters = side_clusters(
            Some(&kubeconfig),
            &["minikube".to_string()],
            Some("Ubuntu-26.04"),
        );
        assert_eq!(clusters.len(), 2);
        assert_eq!(clusters[0].id, "wsl:Ubuntu-26.04:minikube");
        assert_eq!(clusters[0].provider, "minikube");
        assert_eq!(clusters[0].profile.as_deref(), Some("minikube"));
        assert_eq!(clusters[1].provider, "kind");
        assert_eq!(clusters[1].profile, None);
        assert!(side_clusters(None, &[], None).is_empty());
    }

    #[test]
    fn dedup_prefers_the_controllable_side() {
        let kubeconfig = kubeconfig();
        let mut all = side_clusters(Some(&kubeconfig), &[], None);
        all.extend(side_clusters(
            Some(&kubeconfig),
            &["minikube".to_string()],
            Some("Ubuntu-26.04"),
        ));
        let kept = dedup_by_endpoint(all);
        assert_eq!(kept.len(), 2);
        let minikube = kept.iter().find(|c| c.name == "minikube").unwrap();
        assert_eq!(minikube.source, KubeSource::Wsl);
        assert_eq!(minikube.profile.as_deref(), Some("minikube"));
    }

    #[test]
    fn stopped_profile_without_context_is_still_discovered() {
        // minikube stop wipes the kubeconfig entries; the profile remains.
        let empty = Kubeconfig::from_yaml("apiVersion: v1\nkind: Config\n").unwrap();
        let clusters = side_clusters(
            Some(&empty),
            &["minikube".to_string()],
            Some("Ubuntu-26.04"),
        );
        assert_eq!(clusters.len(), 1);
        assert_eq!(clusters[0].id, "wsl:Ubuntu-26.04:minikube");
        assert_eq!(clusters[0].provider, "minikube");
        assert_eq!(clusters[0].profile.as_deref(), Some("minikube"));
        assert!(clusters[0].endpoint.is_empty());
    }

    #[test]
    fn stopped_profile_borrows_a_unique_endpoint() {
        let kubeconfig = kubeconfig();
        let mut all = side_clusters(Some(&kubeconfig), &[], None);
        let empty = Kubeconfig::from_yaml("apiVersion: v1\nkind: Config\n").unwrap();
        all.extend(side_clusters(
            Some(&empty),
            &["minikube".to_string()],
            Some("Ubuntu-26.04"),
        ));
        borrow_endpoints(&mut all);
        let kept = dedup_by_endpoint(all);
        assert_eq!(kept.len(), 2);
        let minikube = kept.iter().find(|c| c.name == "minikube").unwrap();
        assert_eq!(minikube.source, KubeSource::Wsl);
        assert_eq!(minikube.endpoint, "https://127.0.0.1:18443");
        assert_eq!(minikube.profile.as_deref(), Some("minikube"));
    }

    #[test]
    fn ambiguous_names_do_not_borrow_and_empty_endpoints_stay_separate() {
        let kubeconfig = kubeconfig();
        let mut all = side_clusters(Some(&kubeconfig), &[], None);
        // A second side knows the same name at a different endpoint.
        let other = Kubeconfig::from_yaml(
            "apiVersion: v1\nkind: Config\nclusters:\n- name: minikube\n  cluster:\n    server: https://127.0.0.1:9999\ncontexts:\n- name: minikube\n  context:\n    cluster: minikube\n",
        )
        .unwrap();
        all.extend(side_clusters(Some(&other), &[], Some("Other-Distro")));
        let empty = Kubeconfig::from_yaml("apiVersion: v1\nkind: Config\n").unwrap();
        all.extend(side_clusters(
            Some(&empty),
            &["minikube".to_string()],
            Some("Third-Distro"),
        ));
        borrow_endpoints(&mut all);
        let third = all
            .iter()
            .find(|c| c.id == "wsl:Third-Distro:minikube")
            .unwrap();
        assert!(third.endpoint.is_empty());
        let kept = dedup_by_endpoint(all);
        // Two distinct endpoints plus the endpoint-less profile entry.
        assert_eq!(kept.len(), 4);
    }

    #[tokio::test]
    async fn scan_finds_clusters_on_both_sides() {
        let (service, _) = service(FakeRepo::new(), Some(0));
        let clusters = service.clusters(true).await;
        // The same kubeconfig on both sides, deduped per endpoint; the WSL
        // side wins for minikube because it can control the lifecycle.
        assert_eq!(clusters.len(), 2);
        let minikube = clusters.iter().find(|c| c.name == "minikube").unwrap();
        assert_eq!(minikube.source, KubeSource::Wsl);
        assert_eq!(minikube.distro.as_deref(), Some("Ubuntu-26.04"));
    }

    #[tokio::test]
    async fn scan_without_wsl_stays_on_the_host() {
        let repo = Arc::new(FakeRepo::new());
        let service = KubernetesService::builder()
            .runner(Arc::new(FakeRunner {
                stream_code: Some(0),
            }))
            .streams(Arc::new(RecordingStreams::default()))
            .kubeconfigs(repo.clone())
            .distros(Arc::new(FakeDistros))
            .kube(Arc::new(FakeKube))
            .build();
        let clusters = service.clusters(false).await;
        // No WSL read happened, so nothing was booted through the share.
        assert!(repo.seen_uids.lock().unwrap().is_empty());
        assert_eq!(clusters.len(), 2);
        assert!(clusters.iter().all(|c| c.source == KubeSource::Host));
    }

    #[tokio::test]
    async fn scan_and_probe_read_as_the_distros_default_user() {
        let repo = Arc::new(FakeRepo::new());
        let service = KubernetesService::builder()
            .runner(Arc::new(FakeRunner {
                stream_code: Some(0),
            }))
            .streams(Arc::new(RecordingStreams::default()))
            .kubeconfigs(repo.clone())
            .distros(Arc::new(FakeDistros))
            .kube(Arc::new(FakeKube))
            .build();
        service.clusters(true).await;
        service
            .probe(&KubeProbeRequest {
                endpoint: "http://127.0.0.1:1".to_string(),
                context: Some("minikube".to_string()),
                distro: Some("Ubuntu-26.04".to_string()),
            })
            .await;
        // Both the scan and the probe pair reads with Lxss DefaultUid.
        assert_eq!(
            *repo.seen_uids.lock().unwrap(),
            vec![Some(1000), Some(1000)]
        );
    }

    #[tokio::test]
    async fn probe_reads_version_through_a_kube_client() {
        let endpoint = version_server();
        let (service, _) = service(FakeRepo::new(), Some(0));
        let status = service
            .probe(&KubeProbeRequest {
                endpoint: endpoint.clone(),
                context: None,
                distro: None,
            })
            .await;
        assert_eq!(status.state, KubeConnectionState::Connected);
        assert_eq!(status.version.as_deref(), Some("v1.37.0"));
    }

    #[tokio::test]
    async fn probe_uses_the_stored_context_when_given() {
        let endpoint = version_server();
        let yaml = KUBECONFIG.replace("https://127.0.0.1:18443", &endpoint);
        let repo = FakeRepo {
            host: Kubeconfig::from_yaml(&yaml).ok(),
            ..FakeRepo::new()
        };
        let (service, _) = service(repo, Some(0));
        let status = service
            .probe(&KubeProbeRequest {
                endpoint: endpoint.clone(),
                context: Some("minikube".to_string()),
                distro: None,
            })
            .await;
        assert_eq!(status.state, KubeConnectionState::Connected);
        assert_eq!(status.version.as_deref(), Some("v1.37.0"));
    }

    #[tokio::test]
    async fn probe_reports_unreachable_when_nothing_answers() {
        let (service, _) = service(FakeRepo::new(), Some(0));
        let status = service
            .probe(&KubeProbeRequest {
                endpoint: "http://127.0.0.1:1".to_string(),
                context: None,
                distro: None,
            })
            .await;
        assert_eq!(status.state, KubeConnectionState::Unreachable);
        assert!(status.message.is_some());
    }

    #[tokio::test]
    async fn lifecycle_streams_lines_and_ends_clean() {
        let (service, streams) = service(FakeRepo::new(), Some(0));
        let (sink, mut rx) = sink();
        service
            .lifecycle(start_request(), "s1".into(), sink)
            .await
            .unwrap();
        assert_eq!(end_error(&mut rx).await, None);
        tokio::task::yield_now().await;
        assert_eq!(*streams.finished.lock().unwrap(), vec!["s1".to_string()]);
    }

    #[tokio::test]
    async fn non_zero_exit_ends_with_error() {
        let (service, _) = service(FakeRepo::new(), Some(1));
        let (sink, mut rx) = sink();
        service
            .lifecycle(start_request(), "s".into(), sink)
            .await
            .unwrap();
        let error = end_error(&mut rx).await.expect("error");
        assert!(error.contains("exited with 1"), "{error}");
        assert!(error.contains("fake line"), "{error}");
    }

    #[tokio::test]
    async fn cancel_reports_cancelled_and_finishes_stream() {
        let (service, streams) = service(FakeRepo::new(), None);
        let (sink, mut rx) = sink();
        service
            .lifecycle(start_request(), "s1".into(), sink)
            .await
            .unwrap();
        streams.cancel("s1");
        assert_eq!(end_error(&mut rx).await.as_deref(), Some("Cancelled"));
        tokio::task::yield_now().await;
        assert_eq!(*streams.finished.lock().unwrap(), vec!["s1".to_string()]);
    }

    #[tokio::test]
    async fn concurrent_lifecycle_is_rejected_until_the_first_ends() {
        let (service, streams) = service(FakeRepo::new(), None);
        let (first, mut rx) = sink();
        service
            .lifecycle(start_request(), "a".into(), first)
            .await
            .unwrap();
        let (second, _rx2) = sink();
        let err = service
            .lifecycle(start_request(), "b".into(), second)
            .await
            .unwrap_err();
        assert!(err.to_string().contains("already in progress"));

        streams.cancel("a");
        end_error(&mut rx).await;
        let (third, _rx3) = sink();
        service
            .lifecycle(start_request(), "c".into(), third)
            .await
            .unwrap();
        streams.cancel("c");
    }

    #[tokio::test]
    async fn invalid_names_are_rejected() {
        let (service, _) = service(FakeRepo::new(), Some(0));
        for profile in ["--rm", "", "bad name", "x;rm -rf /"] {
            let request = KubeLifecycleRequest {
                profile: profile.to_string(),
                ..start_request()
            };
            let (sink, _rx) = sink();
            let err = service
                .lifecycle(request, "s".into(), sink)
                .await
                .unwrap_err();
            assert!(matches!(err, AppError::Message(_)));
        }
    }

    #[test]
    fn shell_quote_leaves_safe_words_and_wraps_the_rest() {
        assert_eq!(shell_quote("minikube"), "minikube");
        assert_eq!(shell_quote("start"), "start");
        assert_eq!(shell_quote("my-profile_1.2"), "my-profile_1.2");
        assert_eq!(shell_quote("a b"), "'a b'");
        assert_eq!(shell_quote("x;rm -rf /"), "'x;rm -rf /'");
        assert_eq!(shell_quote("it's"), r"'it'\''s'");
        assert_eq!(shell_quote(""), "''");
        // Option-shaped words are shell-safe; validate_name is the guard
        // that keeps user input from starting with '-'.
        assert_eq!(shell_quote("--flag"), "--flag");
    }

    #[test]
    fn validate_name_bounds_and_alphabet() {
        assert!(validate_name("Profile", "minikube").is_ok());
        assert!(validate_name("Profile", "a").is_ok());
        assert!(validate_name("Profile", &"a".repeat(64)).is_ok());
        assert!(validate_name("Profile", &"a".repeat(65)).is_err());
        assert!(validate_name("Profile", "").is_err());
        assert!(validate_name("Profile", "-lead").is_err());
        assert!(validate_name("Profile", ".lead").is_err());
        assert!(validate_name("Profile", "has space").is_err());
        assert!(validate_name("Profile", "semi;colon").is_err());
        assert!(validate_name("Profile", "quote'").is_err());
        assert!(validate_name("Profile", "ünïcode").is_err());
        assert!(validate_name("Profile", "a/b").is_err());
    }
}
