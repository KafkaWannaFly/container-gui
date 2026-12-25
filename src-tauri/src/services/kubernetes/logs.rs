//! Live Kubernetes Pod log streaming for one or more Pod/container targets.
//! Each target reads its own HTTP log stream via `kube::Api::<Pod>::log_stream`
//! and forwards parsed RFC 3339 timestamped lines into the shared event sink.

use std::fmt::Display;
use std::sync::Arc;

use futures_util::{AsyncBufReadExt, StreamExt};
use k8s_openapi::api::core::v1::Pod;
use kube::Client;
use kube::api::{Api, LogParams};
use tokio::task::JoinSet;

use crate::error::{AppError, AppResult};
use crate::models::dto::{KubeLogEventDto, KubeLogsRequest, KubePodLogTarget};
use crate::repositories::{IStreamRegistry, StreamTicket};
use crate::services::infrastructure::IEventSink;

enum TargetOutcome {
    Finished,
    SinkClosed,
    Error(String),
}

pub(super) async fn stream_logs(
    client: Client,
    request: KubeLogsRequest,
    stream_id: String,
    streams: Arc<dyn IStreamRegistry>,
    sink: Arc<dyn IEventSink<KubeLogEventDto>>,
) -> AppResult<()> {
    if request.namespace.trim().is_empty() {
        return Err(AppError::Message("Namespace cannot be empty".into()));
    }
    if request.targets.is_empty() {
        return Err(AppError::Message(
            "At least one pod log target is required".into(),
        ));
    }
    if request
        .targets
        .iter()
        .any(|target| target.pod.trim().is_empty())
    {
        return Err(AppError::Message(
            "Pod name in log target cannot be empty".into(),
        ));
    }

    let StreamTicket {
        token,
        mut cancelled,
    } = streams.register(stream_id.clone());

    tokio::spawn(async move {
        let api: Api<Pod> = Api::namespaced(client, &request.namespace);
        let mut readers: JoinSet<TargetOutcome> = JoinSet::new();

        for target in request.targets {
            let params = LogParams {
                container: (!target.container.is_empty()).then(|| target.container.clone()),
                follow: request.follow,
                previous: request.previous,
                timestamps: true,
                tail_lines: request.tail_lines,
                ..Default::default()
            };
            readers.spawn(read_target_logs(api.clone(), target, params, sink.clone()));
        }

        let mut errors: Vec<String> = Vec::new();
        let mut stopped = false;

        loop {
            tokio::select! {
                _ = &mut cancelled => {
                    stopped = true;
                    break;
                }
                next = readers.join_next() => match next {
                    Some(Ok(TargetOutcome::Finished)) => {}
                    Some(Ok(TargetOutcome::SinkClosed)) => {
                        stopped = true;
                        break;
                    }
                    Some(Ok(TargetOutcome::Error(message))) => {
                        errors.push(message);
                    }
                    Some(Err(join_err)) if !join_err.is_cancelled() => {
                        errors.push(format!("Log reader task failed: {join_err}"));
                    }
                    Some(Err(_)) => {}
                    None => break,
                }
            }
        }

        if stopped {
            readers.shutdown().await;
        }

        let error = if stopped || errors.is_empty() {
            None
        } else {
            Some(errors.join("\n"))
        };
        let _ = sink.send(KubeLogEventDto::End { error });
        streams.finish(&stream_id, token);
    });

    Ok(())
}

async fn read_target_logs(
    api: Api<Pod>,
    target: KubePodLogTarget,
    params: LogParams,
    sink: Arc<dyn IEventSink<KubeLogEventDto>>,
) -> TargetOutcome {
    let reader = match api.log_stream(&target.pod, &params).await {
        Ok(reader) => reader,
        Err(err) => return TargetOutcome::Error(format_target_error(&target, &err)),
    };

    let mut lines = std::pin::pin!(reader.lines());
    while let Some(item) = lines.next().await {
        match item {
            Ok(raw_line) => {
                let (timestamp, text) = split_k8s_timestamp(&raw_line);
                let sent = sink.send(KubeLogEventDto::Line {
                    pod: target.pod.clone(),
                    container: target.container.clone(),
                    timestamp,
                    text,
                });
                if !sent {
                    return TargetOutcome::SinkClosed;
                }
            }
            Err(err) => return TargetOutcome::Error(format_target_error(&target, &err)),
        }
    }

    TargetOutcome::Finished
}

fn format_target_error(target: &KubePodLogTarget, err: &dyn Display) -> String {
    if target.container.is_empty() {
        format!("{}: {err}", target.pod)
    } else {
        format!("{}/{}: {err}", target.pod, target.container)
    }
}

/// Split Kubernetes' leading RFC 3339 / RFC 3339 Nano timestamp prefix
/// (`"2026-12-25T12:00:00.123456789Z rest of line"`) from the log message.
fn split_k8s_timestamp(line: &str) -> (Option<String>, String) {
    let line = line.trim_end_matches(['\n', '\r']);
    match line.split_once(' ') {
        Some((head, rest)) if looks_like_rfc3339_timestamp(head) => {
            (Some(head.to_string()), rest.to_string())
        }
        _ if looks_like_rfc3339_timestamp(line) => (Some(line.to_string()), String::new()),
        _ => (None, line.to_string()),
    }
}

/// Recognises an RFC 3339 / RFC 3339 Nano timestamp token such as
/// `2026-12-25T12:00:00Z`, `2026-12-25T12:00:00.123456789Z`, or
/// `2026-12-25T12:00:00+02:00`.
fn looks_like_rfc3339_timestamp(token: &str) -> bool {
    let bytes = token.as_bytes();
    if bytes.len() < 20 {
        return false;
    }
    let date_time_ok = bytes[0..4].iter().all(u8::is_ascii_digit)
        && bytes[4] == b'-'
        && bytes[5..7].iter().all(u8::is_ascii_digit)
        && bytes[7] == b'-'
        && bytes[8..10].iter().all(u8::is_ascii_digit)
        && matches!(bytes[10], b'T' | b't')
        && bytes[11..13].iter().all(u8::is_ascii_digit)
        && bytes[13] == b':'
        && bytes[14..16].iter().all(u8::is_ascii_digit)
        && bytes[16] == b':'
        && bytes[17..19].iter().all(u8::is_ascii_digit);
    if !date_time_ok {
        return false;
    }
    let mut rest = &bytes[19..];
    if let Some(after_dot) = rest.strip_prefix(b".") {
        let digits = after_dot
            .iter()
            .take_while(|byte| byte.is_ascii_digit())
            .count();
        if digits == 0 {
            return false;
        }
        rest = &after_dot[digits..];
    }
    matches!(rest, [b'Z' | b'z'])
        || (rest.len() == 6
            && matches!(rest[0], b'+' | b'-')
            && rest[1..3].iter().all(u8::is_ascii_digit)
            && rest[3] == b':'
            && rest[4..6].iter().all(u8::is_ascii_digit))
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use kube::config::{Config, KubeConfigOptions, Kubeconfig};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;
    use tokio::sync::mpsc;

    use super::*;
    use crate::repositories::memory::InMemoryStreamRegistry;

    struct ChannelSink(mpsc::UnboundedSender<KubeLogEventDto>);

    impl IEventSink<KubeLogEventDto> for ChannelSink {
        fn send(&self, event: KubeLogEventDto) -> bool {
            self.0.send(event).is_ok()
        }
    }

    async fn test_client(endpoint: &str) -> Client {
        let yaml = format!(
            "apiVersion: v1\nkind: Config\nclusters:\n- name: test\n  cluster:\n    server: {endpoint}\ncontexts:\n- name: test\n  context:\n    cluster: test\ncurrent-context: test\n"
        );
        let kubeconfig = Kubeconfig::from_yaml(&yaml).unwrap();
        let config = Config::from_custom_kubeconfig(kubeconfig, &KubeConfigOptions::default())
            .await
            .unwrap();
        Client::try_from(config).unwrap()
    }

    fn base_request(endpoint: &str) -> KubeLogsRequest {
        KubeLogsRequest {
            endpoint: endpoint.to_string(),
            context: None,
            distro: None,
            namespace: "default".to_string(),
            targets: vec![KubePodLogTarget {
                pod: "web".to_string(),
                container: "app".to_string(),
            }],
            follow: false,
            previous: false,
            tail_lines: Some(100),
        }
    }

    #[test]
    fn split_k8s_timestamp_extracts_rfc3339_nano_prefix() {
        let (ts, text) = split_k8s_timestamp("2026-12-25T12:00:00.123456789Z rest of line");
        assert_eq!(ts.as_deref(), Some("2026-12-25T12:00:00.123456789Z"));
        assert_eq!(text, "rest of line");
    }

    #[test]
    fn split_k8s_timestamp_extracts_second_precision_and_offset_prefixes() {
        let (ts, text) = split_k8s_timestamp("2026-12-25T12:00:00Z started");
        assert_eq!(ts.as_deref(), Some("2026-12-25T12:00:00Z"));
        assert_eq!(text, "started");

        let (ts, text) = split_k8s_timestamp("2026-12-25T12:00:00.5+02:00 offset msg");
        assert_eq!(ts.as_deref(), Some("2026-12-25T12:00:00.5+02:00"));
        assert_eq!(text, "offset msg");
    }

    #[test]
    fn split_k8s_timestamp_handles_empty_and_timestamp_only_lines() {
        assert_eq!(split_k8s_timestamp(""), (None, String::new()));
        assert_eq!(
            split_k8s_timestamp("2026-12-25T12:00:00.123456789Z"),
            (
                Some("2026-12-25T12:00:00.123456789Z".to_string()),
                String::new()
            )
        );
        assert_eq!(
            split_k8s_timestamp("2026-12-25T12:00:00.123456789Z "),
            (
                Some("2026-12-25T12:00:00.123456789Z".to_string()),
                String::new()
            )
        );
    }

    #[test]
    fn split_k8s_timestamp_keeps_non_timestamp_lines_intact() {
        assert_eq!(
            split_k8s_timestamp("plain message without timestamp"),
            (None, "plain message without timestamp".to_string())
        );
        assert_eq!(
            split_k8s_timestamp("2026-12-25 not-rfc3339"),
            (None, "2026-12-25 not-rfc3339".to_string())
        );
        assert_eq!(
            split_k8s_timestamp("2026-12-25T12:00:00.Z bad fraction"),
            (None, "2026-12-25T12:00:00.Z bad fraction".to_string())
        );
    }

    #[test]
    fn split_k8s_timestamp_preserves_utf8_and_indentation() {
        let (ts, text) = split_k8s_timestamp("2026-12-25T12:00:00Z   héllo ✓ 日本語\r\n");
        assert_eq!(ts.as_deref(), Some("2026-12-25T12:00:00Z"));
        assert_eq!(text, "  héllo ✓ 日本語");
    }

    #[tokio::test]
    async fn stream_logs_rejects_empty_namespace_or_targets() {
        let client = test_client("http://127.0.0.1:1").await;
        let streams: Arc<dyn IStreamRegistry> = Arc::new(InMemoryStreamRegistry::default());
        let (tx, _rx) = mpsc::unbounded_channel();
        let sink: Arc<dyn IEventSink<KubeLogEventDto>> = Arc::new(ChannelSink(tx));

        let empty_ns = KubeLogsRequest {
            namespace: " ".to_string(),
            ..base_request("http://127.0.0.1:1")
        };
        assert!(
            stream_logs(
                client.clone(),
                empty_ns,
                "s1".into(),
                streams.clone(),
                sink.clone(),
            )
            .await
            .is_err()
        );

        let empty_targets = KubeLogsRequest {
            targets: Vec::new(),
            ..base_request("http://127.0.0.1:1")
        };
        assert!(
            stream_logs(
                client.clone(),
                empty_targets,
                "s2".into(),
                streams.clone(),
                sink.clone(),
            )
            .await
            .is_err()
        );

        let empty_pod = KubeLogsRequest {
            targets: vec![KubePodLogTarget {
                pod: String::new(),
                container: "app".to_string(),
            }],
            ..base_request("http://127.0.0.1:1")
        };
        assert!(
            stream_logs(client, empty_pod, "s3".into(), streams, sink)
                .await
                .is_err()
        );
    }

    #[tokio::test]
    async fn stream_logs_reads_lines_and_sends_single_end() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            if let Ok((mut socket, _)) = listener.accept().await {
                let mut req_buf = Vec::new();
                let mut tmp = [0u8; 1024];
                while let Ok(n) = socket.read(&mut tmp).await {
                    if n == 0 {
                        break;
                    }
                    req_buf.extend_from_slice(&tmp[..n]);
                    if req_buf.windows(4).any(|w| w == b"\r\n\r\n") {
                        break;
                    }
                }
                let body = "2026-12-25T12:00:00.123456789Z hello ✓\nplain line\n";
                let response = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
                let _ = socket.write_all(response.as_bytes()).await;
                let _ = socket.shutdown().await;
            }
        });

        let endpoint = format!("http://{addr}");
        let client = test_client(&endpoint).await;
        let streams: Arc<dyn IStreamRegistry> = Arc::new(InMemoryStreamRegistry::default());
        let (tx, mut rx) = mpsc::unbounded_channel();
        let sink: Arc<dyn IEventSink<KubeLogEventDto>> = Arc::new(ChannelSink(tx));

        stream_logs(
            client,
            base_request(&endpoint),
            "logs-1".into(),
            streams,
            sink,
        )
        .await
        .unwrap();

        let events = tokio::time::timeout(Duration::from_secs(5), async {
            let mut collected = Vec::new();
            while let Some(event) = rx.recv().await {
                let is_end = matches!(event, KubeLogEventDto::End { .. });
                collected.push(event);
                if is_end {
                    break;
                }
            }
            collected
        })
        .await
        .expect("log stream events");

        assert_eq!(events.len(), 3);
        match &events[0] {
            KubeLogEventDto::Line {
                pod,
                container,
                timestamp,
                text,
            } => {
                assert_eq!(pod, "web");
                assert_eq!(container, "app");
                assert_eq!(timestamp.as_deref(), Some("2026-12-25T12:00:00.123456789Z"));
                assert_eq!(text, "hello ✓");
            }
            other => panic!("expected first Line, got {other:?}"),
        }
        match &events[1] {
            KubeLogEventDto::Line {
                timestamp, text, ..
            } => {
                assert_eq!(timestamp, &None);
                assert_eq!(text, "plain line");
            }
            other => panic!("expected second Line, got {other:?}"),
        }
        assert!(matches!(events[2], KubeLogEventDto::End { error: None }));
    }

    #[tokio::test]
    async fn stream_logs_cancellation_stops_readers_and_emits_end() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            if let Ok((mut socket, _)) = listener.accept().await {
                let mut req_buf = Vec::new();
                let mut tmp = [0u8; 1024];
                while let Ok(n) = socket.read(&mut tmp).await {
                    if n == 0 {
                        break;
                    }
                    req_buf.extend_from_slice(&tmp[..n]);
                    if req_buf.windows(4).any(|w| w == b"\r\n\r\n") {
                        break;
                    }
                }
                let chunk = "2026-12-25T12:00:00Z first\n";
                let response = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nTransfer-Encoding: chunked\r\n\r\n{:x}\r\n{chunk}\r\n",
                    chunk.len()
                );
                let _ = socket.write_all(response.as_bytes()).await;
                let _ = socket.flush().await;
                // Keep the stream open until the client cancels.
                std::future::pending::<()>().await;
            }
        });

        let endpoint = format!("http://{addr}");
        let client = test_client(&endpoint).await;
        let streams: Arc<dyn IStreamRegistry> = Arc::new(InMemoryStreamRegistry::default());
        let (tx, mut rx) = mpsc::unbounded_channel();
        let sink: Arc<dyn IEventSink<KubeLogEventDto>> = Arc::new(ChannelSink(tx));

        let request = KubeLogsRequest {
            follow: true,
            ..base_request(&endpoint)
        };
        stream_logs(client, request, "logs-cancel".into(), streams.clone(), sink)
            .await
            .unwrap();

        let first = tokio::time::timeout(Duration::from_secs(5), rx.recv())
            .await
            .expect("first line")
            .unwrap();
        assert!(matches!(first, KubeLogEventDto::Line { text, .. } if text == "first"));

        streams.cancel("logs-cancel");

        let end = tokio::time::timeout(Duration::from_secs(5), rx.recv())
            .await
            .expect("end after cancel")
            .unwrap();
        assert!(matches!(end, KubeLogEventDto::End { error: None }));
    }
}
