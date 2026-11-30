//! HTTP downloads for install artifacts (WSL rootfs images). Progress is
//! reported into a sink. Bytes land in `<dest>.part` and are renamed into
//! place only after the transfer (and checksum) succeeds; the partial file
//! is removed on any failure, cancellation, or when the future is dropped.

use std::fmt::Write as _;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use async_trait::async_trait;
use futures_util::StreamExt;
use sha2::{Digest, Sha256};
use tokio::io::AsyncWriteExt;

use crate::error::{AppError, AppResult};
use crate::models::dto::DownloadProgressDto;
use crate::services::infrastructure::IEventSink;

const CONNECT_TIMEOUT: Duration = Duration::from_secs(15);
/// Maximum gap between received chunks, not a cap on the whole transfer.
const READ_TIMEOUT: Duration = Duration::from_secs(60);

#[async_trait]
pub trait IHttpDownloader: Send + Sync {
    /// GET `url` and return the body as text (small listings, manifests).
    async fn text(&self, url: &str) -> AppResult<String>;
    /// Stream `url` into `dest`, reporting byte progress. When `sha256` is
    /// given (lowercase or uppercase hex), the body must match it or the
    /// download fails. A closed sink cancels the download
    /// ([`AppError::Cancelled`]); partial files are removed on any failure.
    async fn download(
        &self,
        url: &str,
        dest: &Path,
        sha256: Option<&str>,
        sink: Arc<dyn IEventSink<DownloadProgressDto>>,
    ) -> AppResult<()>;
}

#[derive(bon::Builder)]
pub struct ReqwestDownloader {
    #[builder(skip = build_client())]
    client: reqwest::Client,
}

fn build_client() -> reqwest::Client {
    reqwest::Client::builder()
        .connect_timeout(CONNECT_TIMEOUT)
        .read_timeout(READ_TIMEOUT)
        .build()
        .unwrap_or_else(|_| reqwest::Client::new())
}

#[async_trait]
impl IHttpDownloader for ReqwestDownloader {
    async fn text(&self, url: &str) -> AppResult<String> {
        let response = self
            .client
            .get(url)
            .send()
            .await
            .and_then(reqwest::Response::error_for_status)
            .map_err(|err| AppError::Message(format!("GET {url} failed: {err}")))?;
        response
            .text()
            .await
            .map_err(|err| AppError::Message(format!("Reading {url} failed: {err}")))
    }

    async fn download(
        &self,
        url: &str,
        dest: &Path,
        sha256: Option<&str>,
        sink: Arc<dyn IEventSink<DownloadProgressDto>>,
    ) -> AppResult<()> {
        if let Some(parent) = dest.parent() {
            tokio::fs::create_dir_all(parent).await.map_err(|err| {
                AppError::Message(format!("Could not create {}: {err}", parent.display()))
            })?;
        }
        let part = dest.with_extension("part");
        // Declared before the file handle inside `transfer`, so the handle is
        // closed first and the removal works on Windows too.
        let guard = PartFileGuard::new(part.clone());
        transfer(&self.client, url, &part, sha256, sink).await?;
        tokio::fs::rename(&part, dest).await.map_err(|err| {
            AppError::Message(format!(
                "Could not move download to {}: {err}",
                dest.display()
            ))
        })?;
        guard.disarm();
        Ok(())
    }
}

/// Removes the partial download on drop (error, cancellation, or the
/// future being dropped mid-transfer) unless disarmed after success.
struct PartFileGuard {
    path: PathBuf,
    armed: bool,
}

impl PartFileGuard {
    fn new(path: PathBuf) -> Self {
        Self { path, armed: true }
    }

    fn disarm(mut self) {
        self.armed = false;
    }
}

impl Drop for PartFileGuard {
    fn drop(&mut self) {
        if self.armed {
            let _ = std::fs::remove_file(&self.path);
        }
    }
}

async fn transfer(
    client: &reqwest::Client,
    url: &str,
    part: &Path,
    sha256: Option<&str>,
    sink: Arc<dyn IEventSink<DownloadProgressDto>>,
) -> AppResult<()> {
    let response = client
        .get(url)
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(|err| AppError::Message(format!("GET {url} failed: {err}")))?;
    let total_bytes = response.content_length();
    let mut stream = response.bytes_stream();
    let mut file = tokio::fs::File::create(part)
        .await
        .map_err(|err| AppError::Message(format!("Could not create {}: {err}", part.display())))?;
    let mut hasher = Sha256::new();
    let mut bytes: u64 = 0;
    let _ = sink.send(DownloadProgressDto { bytes, total_bytes });
    while let Some(chunk) = stream.next().await {
        let chunk =
            chunk.map_err(|err| AppError::Message(format!("Download {url} failed: {err}")))?;
        hasher.update(&chunk);
        file.write_all(&chunk).await.map_err(|err| {
            AppError::Message(format!("Writing {} failed: {err}", part.display()))
        })?;
        bytes += chunk.len() as u64;
        if !sink.send(DownloadProgressDto { bytes, total_bytes }) {
            return Err(AppError::Cancelled);
        }
    }
    file.flush()
        .await
        .map_err(|err| AppError::Message(format!("Writing {} failed: {err}", part.display())))?;
    drop(file);
    if let Some(expected) = sha256 {
        let actual = to_hex(hasher.finalize().as_slice());
        if !actual.eq_ignore_ascii_case(expected.trim()) {
            return Err(AppError::Message(format!(
                "Checksum mismatch for {url}: expected {expected}, got {actual}"
            )));
        }
    }
    Ok(())
}

fn to_hex(digest: &[u8]) -> String {
    let mut hex = String::with_capacity(digest.len() * 2);
    for &byte in digest {
        let _ = write!(hex, "{byte:02x}");
    }
    hex
}

#[cfg(test)]
mod tests {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    use super::*;

    struct OpenSink;

    impl IEventSink<DownloadProgressDto> for OpenSink {
        fn send(&self, _event: DownloadProgressDto) -> bool {
            true
        }
    }

    /// Serve one fixed HTTP response on loopback; returns the URL.
    async fn serve_once(body: &'static [u8]) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut buf = [0u8; 1024];
            let _ = socket.read(&mut buf).await;
            let head = format!(
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                body.len()
            );
            let _ = socket.write_all(head.as_bytes()).await;
            let _ = socket.write_all(body).await;
            let _ = socket.shutdown().await;
        });
        format!("http://{addr}/rootfs.tar.gz")
    }

    fn temp_dest(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("container-gui-dl-{name}-{}", std::process::id()));
        dir.join("rootfs.tar.gz")
    }

    fn sha_of(body: &[u8]) -> String {
        to_hex(Sha256::digest(body).as_slice())
    }

    #[tokio::test]
    async fn checksum_match_renames_part_into_place() {
        let body: &'static [u8] = b"alpine rootfs bytes";
        let url = serve_once(body).await;
        let dest = temp_dest("ok");
        let downloader = ReqwestDownloader::builder().build();
        downloader
            .download(&url, &dest, Some(&sha_of(body)), Arc::new(OpenSink))
            .await
            .unwrap();
        assert_eq!(std::fs::read(&dest).unwrap(), body);
        assert!(!dest.with_extension("part").exists());
        let _ = std::fs::remove_dir_all(dest.parent().unwrap());
    }

    #[tokio::test]
    async fn checksum_mismatch_removes_partial_file() {
        let url = serve_once(b"tampered bytes").await;
        let dest = temp_dest("bad");
        let downloader = ReqwestDownloader::builder().build();
        let err = downloader
            .download(&url, &dest, Some(&"0".repeat(64)), Arc::new(OpenSink))
            .await
            .unwrap_err();
        assert!(err.to_string().contains("Checksum mismatch"));
        assert!(!dest.exists());
        assert!(!dest.with_extension("part").exists());
        let _ = std::fs::remove_dir_all(dest.parent().unwrap());
    }

    #[test]
    fn guard_removes_file_unless_disarmed() {
        let path = temp_dest("guard").with_extension("part");
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, b"x").unwrap();
        drop(PartFileGuard::new(path.clone()));
        assert!(!path.exists());
        std::fs::write(&path, b"x").unwrap();
        PartFileGuard::new(path.clone()).disarm();
        assert!(path.exists());
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }
}
