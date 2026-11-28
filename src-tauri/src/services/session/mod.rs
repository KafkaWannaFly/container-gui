//! Engine session: the active engine client, connection metadata, and a
//! generation counter that background workers watch for endpoint switches.

mod engine_session;

use std::sync::Arc;
use std::time::{Duration, Instant};

use async_trait::async_trait;
pub use engine_session::EngineSession;
use tokio::sync::watch;

use crate::error::{AppError, AppResult};
use crate::models::dto::{ConnectionConfig, ConnectionState, DockerStatusDto};
use crate::services::engine::IEngine;

const PING_TIMEOUT: Duration = Duration::from_secs(5);

#[async_trait]
pub trait IEngineSession: Send + Sync {
    /// The connected engine, or [`AppError::NotConnected`].
    async fn engine(&self) -> AppResult<Arc<dyn IEngine>>;
    /// The connected engine, if any.
    async fn current(&self) -> Option<Arc<dyn IEngine>>;
    /// Resolve the default endpoint and try to connect. Never fails: on error
    /// the session stays in standby so the UI can render a retry screen.
    async fn connect_default(&self);
    /// Connect to `config`, replacing the active engine on success.
    async fn apply_config(&self, config: &ConnectionConfig) -> AppResult<DockerStatusDto>;
    /// Retry the last-known target (used by the reconnect backoff loop).
    async fn reconnect(&self) -> AppResult<DockerStatusDto>;
    /// Current live status. Probes the daemon; degrades to standby when the
    /// daemon has gone away.
    async fn status(&self) -> DockerStatusDto;
    async fn mark_standby(&self, message: String);
    /// Bumped on every endpoint switch.
    fn subscribe(&self) -> watch::Receiver<u64>;
    /// Endpoint of the current (or last attempted) target.
    async fn endpoint(&self) -> String;
}

/// Ping the engine and collect version metadata into a status payload.
pub async fn probe(engine: &dyn IEngine, endpoint: &str, kind: &str) -> AppResult<DockerStatusDto> {
    let system = engine.system();
    let started = Instant::now();
    // Every call is bounded: an un-timed version()/info() over a half-open
    // endpoint (e.g. a WSL port forward whose daemon died) would hang while
    // holding the session's connect lock and deadlock every later connect.
    let ping = async {
        tokio::time::timeout(PING_TIMEOUT, system.ping())
            .await
            .map_err(|_| AppError::DaemonUnreachable {
                message: "ping timed out".to_string(),
            })??;
        Ok::<_, AppError>(started.elapsed().as_millis() as u64)
    };
    let version = async {
        tokio::time::timeout(PING_TIMEOUT, system.version())
            .await
            .map_err(|_| AppError::DaemonUnreachable {
                message: "version timed out".to_string(),
            })?
    };
    let info = async {
        Ok::<_, AppError>(
            tokio::time::timeout(PING_TIMEOUT, system.info())
                .await
                .ok()
                .and_then(Result::ok),
        )
    };
    let (ping_ms, version, info) = tokio::try_join!(ping, version, info)?;
    // /version's "Os" is only the kernel type ("linux"); /info's
    // OperatingSystem carries the engine's real identity (e.g. "Alpine Linux",
    // "Docker Desktop"), which the settings view shows as an endpoint's origin.
    let os = info
        .as_ref()
        .and_then(|info| info.operating_system.clone())
        .or(version.os)
        .or_else(|| info.as_ref().and_then(|info| info.os_type.clone()));

    Ok(DockerStatusDto {
        endpoint: endpoint.to_string(),
        kind: kind.to_string(),
        state: ConnectionState::Connected,
        engine_version: version.version,
        api_version: version.api_version,
        os,
        arch: version.arch,
        ping_ms: Some(ping_ms),
        message: None,
    })
}
