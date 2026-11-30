//! Install orchestration: validate the request, claim the single install
//! slot, register a cancellable stream, then run the chosen engine's install
//! routine. Dropping the routine on cancellation kills any in-flight child
//! process (the runner uses `kill_on_drop`); leftovers the routine recorded
//! (a half-imported distro, a downloaded tarball, installer processes inside
//! the distro) are cleaned up afterwards on a best-effort basis.

use std::collections::VecDeque;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use async_trait::async_trait;

use super::{IProvisionService, docker_wsl, podman};
use crate::error::{AppError, AppResult};
use crate::models::dto::{
    ConnectionConfig, ConnectionKind, DockerStatusDto, InstallEngine, InstallEventDto,
    InstallRequest, ProcessLineDto,
};
use crate::repositories::{IEnginePreferenceRepository, IStreamRegistry};
use crate::services::engine::IEngineConnector;
use crate::services::engine::target::target_from_config;
use crate::services::infrastructure::{IEventSink, IHttpDownloader, IProcessRunner};
use crate::services::session::{IEngineSession, probe};

/// Upper bound for best-effort cleanup after a failed or cancelled install.
const CLEANUP_TIMEOUT: Duration = Duration::from_secs(60);
/// Output lines kept for error messages of commands that fail.
const TAIL_LINES: usize = 20;

const MAX_CPUS: u32 = 256;
const MIN_MEMORY_MIB: u32 = 256;
const MAX_MEMORY_MIB: u32 = 1024 * 1024;
const MAX_DISK_GIB: u32 = 16 * 1024;

pub struct ProvisionService {
    runner: Arc<dyn IProcessRunner>,
    downloader: Arc<dyn IHttpDownloader>,
    session: Arc<dyn IEngineSession>,
    connector: Arc<dyn IEngineConnector>,
    preference: Arc<dyn IEnginePreferenceRepository>,
    streams: Arc<dyn IStreamRegistry>,
    data_dir: PathBuf,
    busy: Arc<AtomicBool>,
}

#[bon::bon]
impl ProvisionService {
    #[builder]
    pub fn new(
        runner: Arc<dyn IProcessRunner>,
        downloader: Arc<dyn IHttpDownloader>,
        session: Arc<dyn IEngineSession>,
        connector: Arc<dyn IEngineConnector>,
        preference: Arc<dyn IEnginePreferenceRepository>,
        streams: Arc<dyn IStreamRegistry>,
        data_dir: PathBuf,
    ) -> Self {
        Self {
            runner,
            downloader,
            session,
            connector,
            preference,
            streams,
            data_dir,
            busy: Arc::new(AtomicBool::new(false)),
        }
    }
}

/// Holds the single install slot; releases it on drop.
struct InstallLease(Arc<AtomicBool>);

impl InstallLease {
    fn acquire(flag: &Arc<AtomicBool>) -> Option<Self> {
        flag.compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .ok()
            .map(|_| Self(flag.clone()))
    }
}

impl Drop for InstallLease {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

#[async_trait]
impl IProvisionService for ProvisionService {
    async fn install(
        &self,
        request: InstallRequest,
        stream_id: String,
        sink: Arc<dyn IEventSink<InstallEventDto>>,
    ) -> AppResult<()> {
        validate_request(&request)?;
        let lease = InstallLease::acquire(&self.busy).ok_or_else(|| {
            AppError::Message(
                "An engine installation is already in progress — wait for it to finish or cancel it"
                    .to_string(),
            )
        })?;
        let ticket = self.streams.register(stream_id.clone());
        let ctx = InstallCtx {
            runner: self.runner.clone(),
            downloader: self.downloader.clone(),
            session: self.session.clone(),
            connector: self.connector.clone(),
            preference: self.preference.clone(),
            data_dir: self.data_dir.clone(),
            sink: sink.clone(),
            cleanup: Mutex::new(Cleanup::default()),
        };
        let streams = self.streams.clone();
        let mut cancelled = ticket.cancelled;
        let token = ticket.token;

        tokio::spawn(async move {
            let result = tokio::select! {
                _ = &mut cancelled => Err(AppError::Cancelled),
                res = ctx.run(request) => res,
            };
            if let Err(err) = &result {
                let was_cancelled = matches!(err, AppError::Cancelled);
                let _ = tokio::time::timeout(CLEANUP_TIMEOUT, ctx.clean_up(was_cancelled)).await;
            }
            let (error, unit_name) = match result {
                Ok(unit_name) => (None, Some(unit_name)),
                Err(AppError::Cancelled) => (Some("Installation cancelled".to_string()), None),
                Err(err) => (Some(err.to_string()), None),
            };
            // Free the slot before announcing the end so a retry is accepted.
            drop(lease);
            let _ = sink.send(InstallEventDto::End { error, unit_name });
            streams.finish(&stream_id, token);
        });
        Ok(())
    }
}

/// Reject anything that could be misread as an option or shell syntax by
/// wsl.exe/podman before it reaches a command line, and absurd resources.
fn validate_request(request: &InstallRequest) -> AppResult<()> {
    match request.engine {
        InstallEngine::Podman => validate_name("Machine name", &request.unit_name)?,
        InstallEngine::DockerWsl => {
            if let Some(target) = &request.target {
                validate_name("Distribution name", target.name.trim())?;
            }
        }
    }
    let in_range = |label: &str, value: u32, min: u32, max: u32| {
        if (min..=max).contains(&value) {
            Ok(())
        } else {
            Err(AppError::Message(format!(
                "{label} must be between {min} and {max} (got {value})"
            )))
        }
    };
    in_range("CPUs", request.cpus, 1, MAX_CPUS)?;
    in_range(
        "Memory (MiB)",
        request.memory_mib,
        MIN_MEMORY_MIB,
        MAX_MEMORY_MIB,
    )?;
    in_range("Disk size (GiB)", request.disk_gib, 1, MAX_DISK_GIB)?;
    Ok(())
}

/// `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`
pub(super) fn is_valid_name(name: &str) -> bool {
    let bytes = name.as_bytes();
    let Some((first, rest)) = bytes.split_first() else {
        return false;
    };
    bytes.len() <= 64
        && first.is_ascii_alphanumeric()
        && rest
            .iter()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b'-'))
}

fn validate_name(label: &str, name: &str) -> AppResult<()> {
    if is_valid_name(name) {
        Ok(())
    } else {
        Err(AppError::Message(format!(
            "{label} '{name}' is invalid — use 1-64 letters, digits, '.', '_' or '-', starting with a letter or digit"
        )))
    }
}

/// Leftovers an install routine records as it goes, undone after a failure
/// or cancellation.
#[derive(Default)]
pub(super) struct Cleanup {
    /// A distro this install is registering (`wsl --import`/`--install`);
    /// set before the command runs and cleared once it succeeds, so it is
    /// only ever unregistered when its own creation failed or was cancelled.
    pub creating_distro: Option<String>,
    /// Distro whose packages are being installed; installer processes in it
    /// are killed after a cancellation.
    pub active_distro: Option<String>,
    /// Downloaded rootfs tarball to delete.
    pub tarball: Option<PathBuf>,
}

/// Owned handle bundle passed to the per-engine install routines.
pub(super) struct InstallCtx {
    pub runner: Arc<dyn IProcessRunner>,
    pub downloader: Arc<dyn IHttpDownloader>,
    pub session: Arc<dyn IEngineSession>,
    pub connector: Arc<dyn IEngineConnector>,
    pub preference: Arc<dyn IEnginePreferenceRepository>,
    pub data_dir: PathBuf,
    pub sink: Arc<dyn IEventSink<InstallEventDto>>,
    pub cleanup: Mutex<Cleanup>,
}

impl InstallCtx {
    /// Run the chosen engine's install; resolves to the final machine or
    /// distribution name (the dedicated Alpine import derives its own).
    pub async fn run(&self, request: InstallRequest) -> AppResult<String> {
        match request.engine {
            InstallEngine::Podman => podman::install(self, &request).await,
            InstallEngine::DockerWsl => docker_wsl::install(self, &request).await,
        }
    }

    pub fn track(&self, update: impl FnOnce(&mut Cleanup)) {
        if let Ok(mut cleanup) = self.cleanup.lock() {
            update(&mut cleanup);
        }
    }

    /// Best-effort undo of recorded leftovers. Runs after the install future
    /// was dropped, so no install child process is still running.
    async fn clean_up(&self, cancelled: bool) {
        let cleanup = self
            .cleanup
            .lock()
            .map(|mut cleanup| std::mem::take(&mut *cleanup))
            .unwrap_or_default();
        if let Some(tarball) = &cleanup.tarball {
            let _ = tokio::fs::remove_file(tarball).await;
        }
        if let Some(distro) = &cleanup.creating_distro {
            self.line(
                "stdout",
                format!("Removing partially registered distribution '{distro}'"),
            );
            let _ = self
                .runner
                .output("wsl.exe", &args(&["--unregister", distro]))
                .await;
        } else if cancelled && let Some(distro) = &cleanup.active_distro {
            // Killing wsl.exe does not stop the Linux side; stop package
            // managers/daemon setup that may still be running in the distro.
            let _ = self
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

    pub fn emit(&self, event: InstallEventDto) {
        let _ = self.sink.send(event);
    }

    pub fn phase(&self, index: u32, total: u32, name: &str) {
        self.emit(InstallEventDto::Phase {
            index,
            total,
            name: name.to_string(),
        });
    }

    pub fn line(&self, stream: &str, text: impl Into<String>) {
        self.emit(InstallEventDto::Line {
            stream: stream.to_string(),
            text: text.into(),
        });
    }

    /// Run a child process, forwarding each output line to the install sink.
    pub async fn run_stream(&self, program: &str, args: &[String]) -> AppResult<i32> {
        self.run_stream_tail(program, args)
            .await
            .map(|(code, _)| code)
    }

    /// Like [`Self::run_stream`], but also returns the last output lines
    /// (joined) for error messages.
    pub async fn run_stream_tail(
        &self,
        program: &str,
        args: &[String],
    ) -> AppResult<(i32, String)> {
        let adapter = Arc::new(LineAdapter {
            sink: self.sink.clone(),
            tail: Mutex::new(VecDeque::new()),
        });
        let code = self.runner.stream(program, args, adapter.clone()).await?;
        let tail = adapter
            .tail
            .lock()
            .map(|tail| tail.iter().cloned().collect::<Vec<_>>().join("\n"))
            .unwrap_or_default();
        Ok((code, tail))
    }

    /// Run a short probe and capture output (no streaming).
    pub async fn output(&self, program: &str, args: &[String]) -> AppResult<Probe> {
        let out = self.runner.output(program, args).await?;
        Ok(Probe {
            code: out.code,
            stdout: out.stdout,
        })
    }

    /// Connect and probe `config` without touching the active session.
    pub async fn ready(&self, config: &ConnectionConfig) -> AppResult<DockerStatusDto> {
        let target = target_from_config(config)?;
        let engine = self.connector.connect(&target)?;
        probe(engine.as_ref(), &target.endpoint(), target.kind()).await
    }

    /// Switch the session to `config` and remember it as the installed
    /// endpoint (or clear the preference for the platform-default pipe).
    pub async fn connect(
        &self,
        config: ConnectionConfig,
        remember: Option<String>,
    ) -> AppResult<DockerStatusDto> {
        let status = self.session.apply_config(&config).await?;
        self.preference.set_endpoint(remember).await;
        Ok(status)
    }
}

/// Captured probe result used by the install routines.
pub(super) struct Probe {
    pub code: i32,
    pub stdout: String,
}

impl Probe {
    pub fn success(&self) -> bool {
        self.code == 0
    }
}

/// Forwards runner output lines into the install event sink, keeping the
/// most recent ones.
struct LineAdapter {
    sink: Arc<dyn IEventSink<InstallEventDto>>,
    tail: Mutex<VecDeque<String>>,
}

impl IEventSink<ProcessLineDto> for LineAdapter {
    fn send(&self, line: ProcessLineDto) -> bool {
        if let Ok(mut tail) = self.tail.lock() {
            if tail.len() == TAIL_LINES {
                tail.pop_front();
            }
            tail.push_back(line.text.clone());
        }
        self.sink.send(InstallEventDto::Line {
            stream: line.stream,
            text: line.text,
        })
    }
}

pub(super) fn args(values: &[&str]) -> Vec<String> {
    values.iter().map(|value| value.to_string()).collect()
}

pub(super) fn npipe_config() -> ConnectionConfig {
    ConnectionConfig {
        kind: ConnectionKind::Npipe,
        value: "//./pipe/docker_engine".to_string(),
    }
}

pub(super) fn loopback_tcp_config() -> ConnectionConfig {
    ConnectionConfig {
        kind: ConnectionKind::Tcp,
        value: "127.0.0.1:2375".to_string(),
    }
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use tokio::sync::mpsc;

    use super::*;
    use crate::models::dto::{DockerTarget, DockerTargetKind, DownloadProgressDto};
    use crate::repositories::StreamTicket;
    use crate::repositories::memory::InMemoryStreamRegistry;
    use crate::services::engine::IEngine;
    use crate::services::engine::target::ConnectionTarget;
    use crate::services::infrastructure::ProcessOutput;
    use crate::services::testing::FakeSession;

    /// Probes find nothing; streamed commands exit with `code`, or hang
    /// until cancelled when `None`.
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
            _sink: Arc<dyn IEventSink<ProcessLineDto>>,
        ) -> AppResult<i32> {
            match self.stream_code {
                Some(code) => Ok(code),
                None => std::future::pending().await,
            }
        }
    }

    struct FakeDownloader;

    #[async_trait]
    impl IHttpDownloader for FakeDownloader {
        async fn text(&self, _url: &str) -> AppResult<String> {
            Err(AppError::Message("offline".into()))
        }

        async fn download(
            &self,
            _url: &str,
            _dest: &Path,
            _sha256: Option<&str>,
            _sink: Arc<dyn IEventSink<DownloadProgressDto>>,
        ) -> AppResult<()> {
            Err(AppError::Message("offline".into()))
        }
    }

    struct FakeConnector;

    #[async_trait]
    impl IEngineConnector for FakeConnector {
        fn platform_default(&self) -> ConnectionTarget {
            ConnectionTarget::NamedPipe("npipe:////./pipe/docker_engine".into())
        }
        async fn default_target(&self) -> ConnectionTarget {
            self.platform_default()
        }
        fn connect(&self, _target: &ConnectionTarget) -> AppResult<Arc<dyn IEngine>> {
            Err(AppError::Message("no engine".into()))
        }
    }

    struct NoPreference;

    #[async_trait]
    impl IEnginePreferenceRepository for NoPreference {
        async fn endpoint(&self) -> Option<String> {
            None
        }
        async fn set_endpoint(&self, _endpoint: Option<String>) {}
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

    struct ChannelSink(mpsc::UnboundedSender<InstallEventDto>);

    impl IEventSink<InstallEventDto> for ChannelSink {
        fn send(&self, event: InstallEventDto) -> bool {
            self.0.send(event).is_ok()
        }
    }

    fn service(stream_code: Option<i32>) -> (ProvisionService, Arc<RecordingStreams>) {
        let streams = Arc::new(RecordingStreams::default());
        let service = ProvisionService::builder()
            .runner(Arc::new(FakeRunner { stream_code }))
            .downloader(Arc::new(FakeDownloader))
            .session(Arc::new(FakeSession::disconnected()))
            .connector(Arc::new(FakeConnector))
            .preference(Arc::new(NoPreference))
            .streams(streams.clone())
            .data_dir(std::env::temp_dir().join("container-gui-provision-test"))
            .build();
        (service, streams)
    }

    fn podman_request(name: &str) -> InstallRequest {
        InstallRequest {
            engine: InstallEngine::Podman,
            unit_name: name.into(),
            target: None,
            rootless: true,
            cpus: 2,
            memory_mib: 2048,
            disk_gib: 100,
        }
    }

    fn docker_request(name: &str) -> InstallRequest {
        InstallRequest {
            engine: InstallEngine::DockerWsl,
            unit_name: String::new(),
            target: Some(DockerTarget {
                kind: DockerTargetKind::Existing,
                name: name.into(),
            }),
            ..podman_request("unused")
        }
    }

    fn sink() -> (Arc<ChannelSink>, mpsc::UnboundedReceiver<InstallEventDto>) {
        let (tx, rx) = mpsc::unbounded_channel();
        (Arc::new(ChannelSink(tx)), rx)
    }

    async fn end_error(rx: &mut mpsc::UnboundedReceiver<InstallEventDto>) -> Option<String> {
        let wait = async {
            while let Some(event) = rx.recv().await {
                if let InstallEventDto::End { error, .. } = event {
                    return error;
                }
            }
            panic!("sink closed without End");
        };
        tokio::time::timeout(Duration::from_secs(10), wait)
            .await
            .expect("End event")
    }

    #[tokio::test]
    async fn cancel_reports_cancelled_and_finishes_stream() {
        let (service, streams) = service(None);
        let (sink, mut rx) = sink();
        service
            .install(podman_request("podman-machine-default"), "s1".into(), sink)
            .await
            .unwrap();
        streams.cancel("s1");
        assert_eq!(
            end_error(&mut rx).await.as_deref(),
            Some("Installation cancelled")
        );
        tokio::task::yield_now().await;
        assert_eq!(*streams.finished.lock().unwrap(), vec!["s1".to_string()]);
    }

    #[tokio::test]
    async fn non_zero_exit_ends_with_error() {
        let (service, _) = service(Some(1));
        let (sink, mut rx) = sink();
        service
            .install(podman_request("podman-machine-default"), "s".into(), sink)
            .await
            .unwrap();
        let error = end_error(&mut rx).await.expect("error");
        assert!(error.contains("exited with 1"), "{error}");
    }

    #[tokio::test]
    async fn managed_distro_is_rejected() {
        let (service, _) = service(Some(0));
        let (sink, mut rx) = sink();
        service
            .install(docker_request("docker-desktop"), "s".into(), sink)
            .await
            .unwrap();
        let error = end_error(&mut rx).await.expect("error");
        assert!(error.contains("managed by another tool"), "{error}");
    }

    #[tokio::test]
    async fn invalid_names_and_resources_are_rejected() {
        let (service, _) = service(Some(0));
        for request in [
            podman_request("bad name"),
            podman_request("--rm"),
            podman_request(""),
            podman_request(&"a".repeat(65)),
            docker_request("-d"),
            docker_request("Ubuntu;rm -rf /"),
            InstallRequest {
                cpus: 0,
                ..podman_request("ok")
            },
            InstallRequest {
                memory_mib: 0,
                ..podman_request("ok")
            },
            InstallRequest {
                disk_gib: 0,
                ..podman_request("ok")
            },
        ] {
            let (sink, _rx) = sink();
            let err = service
                .install(request, "s".into(), sink)
                .await
                .unwrap_err();
            assert!(matches!(err, AppError::Message(_)));
        }
        assert!(is_valid_name("Ubuntu-24.04"));
        assert!(is_valid_name("podman_machine.default"));
    }

    #[tokio::test]
    async fn concurrent_install_is_rejected_until_the_first_ends() {
        let (service, streams) = service(None);
        let (first, mut rx) = sink();
        service
            .install(podman_request("one"), "a".into(), first)
            .await
            .unwrap();
        let (second, _rx2) = sink();
        let err = service
            .install(podman_request("two"), "b".into(), second)
            .await
            .unwrap_err();
        assert!(err.to_string().contains("already in progress"));

        streams.cancel("a");
        end_error(&mut rx).await;
        let (third, _rx3) = sink();
        service
            .install(podman_request("three"), "c".into(), third)
            .await
            .unwrap();
        streams.cancel("c");
    }
}
