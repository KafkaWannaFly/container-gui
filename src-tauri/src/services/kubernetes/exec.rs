//! Interactive TTY exec sessions inside a Kubernetes Pod container over the
//! WebSocket exec subresource (`kube::Api::<Pod>::exec`).

use std::sync::Arc;
use std::time::Duration;

use futures_util::SinkExt;
use k8s_openapi::api::core::v1::Pod;
use k8s_openapi::apimachinery::pkg::apis::meta::v1::Status;
use kube::Client;
use kube::api::{Api, AttachParams, TerminalSize};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::sync::mpsc;

use crate::error::{AppError, AppResult};
use crate::models::dto::{ExecEventDto, KubeExecStartRequest};
use crate::repositories::{IKubeExecSessionRepository, IStreamRegistry, StreamTicket};
use crate::services::infrastructure::IEventSink;

const STDOUT_BUF_SIZE: usize = 4096;
const STATUS_TIMEOUT: Duration = Duration::from_secs(2);

fn session_ended() -> AppError {
    AppError::Message("exec session has ended".into())
}

/// Decodes UTF-8 across chunk boundaries: a multi-byte character split
/// between two chunks is held back until its remaining bytes arrive.
#[derive(Default)]
struct Utf8Stream {
    pending: Vec<u8>,
}

impl Utf8Stream {
    fn decode(&mut self, chunk: &[u8]) -> String {
        self.pending.extend_from_slice(chunk);
        let mut out = String::new();
        loop {
            match std::str::from_utf8(&self.pending) {
                Ok(text) => {
                    out.push_str(text);
                    self.pending.clear();
                    return out;
                }
                Err(err) => {
                    let valid = err.valid_up_to();
                    out.push_str(std::str::from_utf8(&self.pending[..valid]).unwrap_or_default());
                    match err.error_len() {
                        // Incomplete trailing sequence: keep it for the next chunk.
                        None => {
                            self.pending.drain(..valid);
                            return out;
                        }
                        Some(bad) => {
                            out.push('\u{FFFD}');
                            self.pending.drain(..valid + bad);
                        }
                    }
                }
            }
        }
    }

    /// Flush any incomplete trailing UTF-8 sequence at EOF as a replacement
    /// character.
    fn flush(&mut self) -> String {
        if self.pending.is_empty() {
            String::new()
        } else {
            self.pending.clear();
            "\u{FFFD}".to_string()
        }
    }
}

pub(super) async fn start_exec(
    client: Client,
    request: KubeExecStartRequest,
    stream_id: String,
    streams: Arc<dyn IStreamRegistry>,
    sessions: Arc<dyn IKubeExecSessionRepository>,
    sink: Arc<dyn IEventSink<ExecEventDto>>,
) -> AppResult<()> {
    if request.namespace.trim().is_empty() {
        return Err(AppError::Message("Namespace cannot be empty".into()));
    }
    if request.pod.trim().is_empty() {
        return Err(AppError::Message("Pod name cannot be empty".into()));
    }
    if request.container.trim().is_empty() {
        return Err(AppError::Message("Container name cannot be empty".into()));
    }
    if request.command.is_empty() || request.command[0].is_empty() {
        return Err(AppError::Message("Exec command cannot be empty".into()));
    }

    let ap = AttachParams::interactive_tty().container(request.container.clone());
    let mut attached = Api::<Pod>::namespaced(client, &request.namespace)
        .exec(&request.pod, request.command, &ap)
        .await
        .map_err(|err| AppError::Message(format!("Failed to start exec session: {err}")))?;

    let stdin = attached.stdin();
    let stdout = attached.stdout();
    let mut terminal_size = attached.terminal_size();
    let status_fut = attached.take_status();

    if request.cols > 0
        && request.rows > 0
        && let Some(resize_tx) = terminal_size.as_mut()
    {
        let _ = resize_tx
            .send(TerminalSize {
                width: request.cols,
                height: request.rows,
            })
            .await;
    }

    let StreamTicket {
        token,
        mut cancelled,
    } = streams.register(stream_id.clone());
    let (input_tx, mut input_rx) = mpsc::unbounded_channel::<Vec<u8>>();
    let (resize_tx, mut resize_rx) = mpsc::unbounded_channel::<(u16, u16)>();
    sessions.insert(stream_id.clone(), token, input_tx, resize_tx);

    let stdin_task = stdin.map(|mut stdin| {
        tokio::spawn(async move {
            while let Some(bytes) = input_rx.recv().await {
                if stdin.write_all(&bytes).await.is_err() || stdin.flush().await.is_err() {
                    break;
                }
            }
            let _ = stdin.shutdown().await;
        })
    });

    let resize_task = terminal_size.map(|mut terminal_size| {
        tokio::spawn(async move {
            while let Some((cols, rows)) = resize_rx.recv().await {
                if cols == 0 || rows == 0 {
                    continue;
                }
                if terminal_size
                    .send(TerminalSize {
                        width: cols,
                        height: rows,
                    })
                    .await
                    .is_err()
                {
                    break;
                }
            }
        })
    });

    tokio::spawn(async move {
        let mut utf8 = Utf8Stream::default();
        let mut buf = [0u8; STDOUT_BUF_SIZE];
        let mut was_cancelled = false;
        let mut sink_closed = false;
        let mut read_error: Option<String> = None;

        if let Some(mut stdout) = stdout {
            loop {
                tokio::select! {
                    _ = &mut cancelled => {
                        was_cancelled = true;
                        break;
                    }
                    res = stdout.read(&mut buf) => match res {
                        Ok(0) => {
                            let tail = utf8.flush();
                            if !tail.is_empty() {
                                let _ = sink.send(ExecEventDto::Output {
                                    stream: "stdout".to_string(),
                                    data: tail,
                                });
                            }
                            break;
                        }
                        Ok(n) => {
                            let data = utf8.decode(&buf[..n]);
                            if !data.is_empty()
                                && !sink.send(ExecEventDto::Output {
                                    stream: "stdout".to_string(),
                                    data,
                                })
                            {
                                sink_closed = true;
                                break;
                            }
                        }
                        Err(err) => {
                            read_error = Some(err.to_string());
                            break;
                        }
                    }
                }
            }
        }

        if let Some(task) = stdin_task {
            task.abort();
        }
        if let Some(task) = resize_task {
            task.abort();
        }

        sessions.remove(&stream_id, token);
        streams.finish(&stream_id, token);

        let (code, error) = if was_cancelled || sink_closed {
            attached.abort();
            (None, None)
        } else {
            let status = match status_fut {
                Some(fut) => tokio::time::timeout(STATUS_TIMEOUT, fut)
                    .await
                    .ok()
                    .flatten(),
                None => None,
            };
            let (code, status_error) = parse_exec_status(status.as_ref());
            let mut error = status_error.or(read_error);
            if error.is_none()
                && status.is_none()
                && let Ok(Err(err)) = tokio::time::timeout(STATUS_TIMEOUT, attached.join()).await
            {
                error = Some(err.to_string());
            }
            (code, error)
        };

        let _ = sink.send(ExecEventDto::Exit { code, error });
    });

    Ok(())
}

pub(super) fn write_input(
    sessions: &Arc<dyn IKubeExecSessionRepository>,
    stream_id: &str,
    data: &str,
) -> AppResult<()> {
    sessions
        .input(stream_id)
        .ok_or_else(session_ended)?
        .send(data.as_bytes().to_vec())
        .map_err(|_| session_ended())
}

pub(super) fn resize_tty(
    sessions: &Arc<dyn IKubeExecSessionRepository>,
    stream_id: &str,
    cols: u16,
    rows: u16,
) -> AppResult<()> {
    let tx = sessions.resize(stream_id).ok_or_else(session_ended)?;
    if cols == 0 || rows == 0 {
        return Ok(());
    }
    tx.send((cols, rows)).map_err(|_| session_ended())
}

/// Extract `(exit_code, error_message)` from Kubernetes' exec status channel
/// payload (`v1.Status`).
fn parse_exec_status(status: Option<&Status>) -> (Option<i64>, Option<String>) {
    let Some(status) = status else {
        return (None, None);
    };
    match status.status.as_deref() {
        Some("Success") => (Some(0), None),
        Some("Failure") => {
            if status.reason.as_deref() == Some("NonZeroExitCode")
                && let Some(code) = extract_exit_code(status)
            {
                return (Some(code), None);
            }
            let message = status
                .message
                .clone()
                .filter(|msg| !msg.is_empty())
                .or_else(|| status.reason.clone().filter(|reason| !reason.is_empty()))
                .unwrap_or_else(|| "exec session failed".to_string());
            (None, Some(message))
        }
        _ => (None, None),
    }
}

fn extract_exit_code(status: &Status) -> Option<i64> {
    status
        .details
        .as_ref()?
        .causes
        .as_deref()?
        .iter()
        .filter(|cause| cause.reason.as_deref() == Some("ExitCode"))
        .find_map(|cause| cause.message.as_deref()?.trim().parse::<i64>().ok())
}

#[cfg(test)]
mod tests {
    use std::collections::HashMap;
    use std::sync::Mutex;

    use k8s_openapi::apimachinery::pkg::apis::meta::v1::{StatusCause, StatusDetails};
    use kube::config::{Config, KubeConfigOptions, Kubeconfig};

    use super::*;
    use crate::repositories::memory::InMemoryStreamRegistry;

    struct FakeEntry {
        token: u64,
        input: mpsc::UnboundedSender<Vec<u8>>,
        resize: mpsc::UnboundedSender<(u16, u16)>,
    }

    #[derive(Default)]
    struct FakeSessions {
        entries: Mutex<HashMap<String, FakeEntry>>,
    }

    impl IKubeExecSessionRepository for FakeSessions {
        fn insert(
            &self,
            stream_id: String,
            token: u64,
            input: mpsc::UnboundedSender<Vec<u8>>,
            resize: mpsc::UnboundedSender<(u16, u16)>,
        ) {
            self.entries.lock().unwrap().insert(
                stream_id,
                FakeEntry {
                    token,
                    input,
                    resize,
                },
            );
        }

        fn remove(&self, stream_id: &str, token: u64) {
            let mut entries = self.entries.lock().unwrap();
            if entries
                .get(stream_id)
                .is_some_and(|entry| entry.token == token)
            {
                entries.remove(stream_id);
            }
        }

        fn input(&self, stream_id: &str) -> Option<mpsc::UnboundedSender<Vec<u8>>> {
            self.entries
                .lock()
                .unwrap()
                .get(stream_id)
                .map(|entry| entry.input.clone())
        }

        fn resize(&self, stream_id: &str) -> Option<mpsc::UnboundedSender<(u16, u16)>> {
            self.entries
                .lock()
                .unwrap()
                .get(stream_id)
                .map(|entry| entry.resize.clone())
        }
    }

    struct DummySink;

    impl IEventSink<ExecEventDto> for DummySink {
        fn send(&self, _event: ExecEventDto) -> bool {
            true
        }
    }

    async fn test_client() -> Client {
        let yaml = "apiVersion: v1\nkind: Config\nclusters:\n- name: test\n  cluster:\n    server: http://127.0.0.1:1\ncontexts:\n- name: test\n  context:\n    cluster: test\ncurrent-context: test\n";
        let kubeconfig = Kubeconfig::from_yaml(yaml).unwrap();
        let config = Config::from_custom_kubeconfig(kubeconfig, &KubeConfigOptions::default())
            .await
            .unwrap();
        Client::try_from(config).unwrap()
    }

    fn base_request() -> KubeExecStartRequest {
        KubeExecStartRequest {
            endpoint: "http://127.0.0.1:1".to_string(),
            context: None,
            distro: None,
            namespace: "default".to_string(),
            pod: "web".to_string(),
            container: "app".to_string(),
            command: vec!["/bin/sh".to_string()],
            cols: 80,
            rows: 24,
        }
    }

    #[test]
    fn utf8_stream_holds_split_multibyte_characters() {
        let mut dec = Utf8Stream::default();
        let bytes = "héllo ✓ 🚀".as_bytes();
        // Split across 2-byte 'é' and 3-byte '✓'.
        let (a, rest) = bytes.split_at(2);
        let (b, c) = rest.split_at(7);
        let first = dec.decode(a);
        let second = dec.decode(b);
        let third = dec.decode(c);
        assert_eq!(first, "h");
        assert_eq!(format!("{first}{second}{third}"), "héllo ✓ 🚀");
        assert_eq!(dec.flush(), "");
    }

    #[test]
    fn utf8_stream_replaces_invalid_bytes_and_flushes_truncated_tail() {
        let mut dec = Utf8Stream::default();
        assert_eq!(dec.decode(&[b'a', 0xff, b'b']), "a\u{FFFD}b");

        // Feed the first two bytes of 3-byte '✓' (0xE2, 0x9C, 0x93) and EOF.
        assert_eq!(dec.decode(&[0xE2, 0x9C]), "");
        assert_eq!(dec.flush(), "\u{FFFD}");
        assert_eq!(dec.flush(), "");
    }

    #[test]
    fn parse_exec_status_handles_success() {
        let status = Status {
            status: Some("Success".to_string()),
            ..Default::default()
        };
        assert_eq!(parse_exec_status(Some(&status)), (Some(0), None));
    }

    #[test]
    fn parse_exec_status_extracts_nonzero_exit_code() {
        let status = Status {
            status: Some("Failure".to_string()),
            reason: Some("NonZeroExitCode".to_string()),
            message: Some("command terminated with exit code 127".to_string()),
            details: Some(StatusDetails {
                causes: Some(vec![
                    StatusCause {
                        reason: Some("Other".to_string()),
                        message: Some("ignored".to_string()),
                        ..Default::default()
                    },
                    StatusCause {
                        reason: Some("ExitCode".to_string()),
                        message: Some("127".to_string()),
                        ..Default::default()
                    },
                ]),
                ..Default::default()
            }),
            ..Default::default()
        };
        assert_eq!(parse_exec_status(Some(&status)), (Some(127), None));
    }

    #[test]
    fn parse_exec_status_reports_failure_without_exit_code() {
        let internal = Status {
            status: Some("Failure".to_string()),
            reason: Some("InternalError".to_string()),
            message: Some("executable file not found in $PATH".to_string()),
            ..Default::default()
        };
        assert_eq!(
            parse_exec_status(Some(&internal)),
            (None, Some("executable file not found in $PATH".to_string()))
        );

        let reason_only = Status {
            status: Some("Failure".to_string()),
            reason: Some("Forbidden".to_string()),
            message: None,
            ..Default::default()
        };
        assert_eq!(
            parse_exec_status(Some(&reason_only)),
            (None, Some("Forbidden".to_string()))
        );

        let bare_failure = Status {
            status: Some("Failure".to_string()),
            ..Default::default()
        };
        assert_eq!(
            parse_exec_status(Some(&bare_failure)),
            (None, Some("exec session failed".to_string()))
        );
    }

    #[test]
    fn parse_exec_status_handles_none_and_unknown_status() {
        assert_eq!(parse_exec_status(None), (None, None));
        let empty = Status::default();
        assert_eq!(parse_exec_status(Some(&empty)), (None, None));
    }

    #[test]
    fn write_input_and_resize_tty_forward_and_reject_ended_sessions() {
        let sessions: Arc<dyn IKubeExecSessionRepository> = Arc::new(FakeSessions::default());
        assert!(write_input(&sessions, "missing", "hi").is_err());
        assert!(resize_tty(&sessions, "missing", 80, 24).is_err());

        let (input_tx, mut input_rx) = mpsc::unbounded_channel();
        let (resize_tx, mut resize_rx) = mpsc::unbounded_channel();
        sessions.insert("s1".into(), 1, input_tx, resize_tx);

        write_input(&sessions, "s1", "echo hi\n").unwrap();
        resize_tty(&sessions, "s1", 100, 30).unwrap();
        // Zero dimensions on a live session are ignored without failing.
        resize_tty(&sessions, "s1", 0, 30).unwrap();

        assert_eq!(input_rx.try_recv().unwrap(), b"echo hi\n");
        assert_eq!(resize_rx.try_recv().unwrap(), (100, 30));
        assert!(resize_rx.try_recv().is_err());

        // Dropping receivers reports session ended.
        drop(input_rx);
        drop(resize_rx);
        assert!(write_input(&sessions, "s1", "x").is_err());
        assert!(resize_tty(&sessions, "s1", 80, 24).is_err());
    }

    #[tokio::test]
    async fn start_exec_validates_required_fields() {
        let client = test_client().await;
        let streams: Arc<dyn IStreamRegistry> = Arc::new(InMemoryStreamRegistry::default());
        let sessions: Arc<dyn IKubeExecSessionRepository> = Arc::new(FakeSessions::default());
        let sink: Arc<dyn IEventSink<ExecEventDto>> = Arc::new(DummySink);

        let invalid_cases = [
            KubeExecStartRequest {
                namespace: String::new(),
                ..base_request()
            },
            KubeExecStartRequest {
                pod: "  ".to_string(),
                ..base_request()
            },
            KubeExecStartRequest {
                container: String::new(),
                ..base_request()
            },
            KubeExecStartRequest {
                command: Vec::new(),
                ..base_request()
            },
            KubeExecStartRequest {
                command: vec![String::new()],
                ..base_request()
            },
        ];

        for request in invalid_cases {
            let err = start_exec(
                client.clone(),
                request,
                "s".into(),
                streams.clone(),
                sessions.clone(),
                sink.clone(),
            )
            .await
            .unwrap_err();
            assert!(matches!(err, AppError::Message(_)));
        }
    }
}
