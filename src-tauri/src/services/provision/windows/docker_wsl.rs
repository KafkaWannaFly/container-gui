//! Real Docker Engine (moby) in WSL — backend-only, no Docker Desktop.
//! Targets three sources: an existing user distro, a popular distro to
//! register first via `wsl --install -d` (Ubuntu/Debian get docker-ce from
//! Docker's apt repo), or — when nothing is picked — a fresh minimal Alpine
//! import named after the machine. Exposes the daemon on loopback TCP
//! (127.0.0.1:2375), which WSL2 forwards to the Windows host. Autostart uses
//! a systemd drop-in when systemd runs in the distro, otherwise a
//! `[boot] command` entry in `/etc/wsl.conf` (merged, never clobbered, on
//! user distros). The endpoint is remembered as the installed preference so
//! it survives restarts.

use std::sync::Arc;
use std::time::Duration;

use super::super::provision_service::{InstallCtx, args, loopback_tcp_config};
use crate::error::{AppError, AppResult};
use crate::models::dto::{
    DockerTarget, DockerTargetKind, DownloadProgressDto, InstallEventDto, InstallRequest,
};
use crate::services::environment::is_managed_distro;
use crate::services::infrastructure::IEventSink;

const TOTAL: u32 = 4;
const ALPINE_RELEASES: &str =
    "https://dl-cdn.alpinelinux.org/alpine/latest-stable/releases/x86_64/";
const ALPINE_RELEASES_YAML: &str =
    "https://dl-cdn.alpinelinux.org/alpine/latest-stable/releases/x86_64/latest-releases.yaml";
/// dockerd listen addresses. SECURITY: the TCP endpoint is plain HTTP with
/// no TLS and no authentication — anyone who can reach it is effectively
/// root in the distro. It must stay bound to 127.0.0.1 (WSL2 forwards
/// loopback to the Windows host only), never 0.0.0.0. The install log warns
/// about this. Embedded verbatim in the wsl.conf shell/sed scripts, so it
/// must not contain quotes, backslashes or newlines (see [`merge_wsl_conf`]).
const DOCKERD_HOSTS: &str = "-H unix:///var/run/docker.sock -H tcp://127.0.0.1:2375";
/// How long a cold dockerd (starting its managed containerd) may take to
/// serve the API.
const DAEMON_READY_TIMEOUT: Duration = Duration::from_secs(45);

pub(super) async fn install(ctx: &InstallCtx, req: &InstallRequest) -> AppResult<String> {
    // Which distro, and where it comes from.
    let target = req.target.as_ref().map(|t| DockerTarget {
        kind: t.kind,
        name: t.name.trim().to_string(),
    });
    if let Some(target) = &target
        && is_managed_distro(&target.name)
    {
        return Err(AppError::Message(format!(
            "'{name}' is managed by another tool — pick a different distribution or create a new one",
            name = target.name
        )));
    }
    // The dedicated import resolves its name from the tarball version
    // (`Alpine-3.22`), so it starts unknown.
    let mut distro = match &target {
        Some(t) => t.name.clone(),
        None => String::new(),
    };
    // `Install` degrades to `Existing` when the distro is already registered.
    let mut mode = target.as_ref().map(|t| t.kind);
    if mode == Some(DockerTargetKind::Install) && distro_exists(ctx, &distro).await {
        mode = Some(DockerTargetKind::Existing);
    }
    let is_import = mode.is_none();

    // Phase 0 — prepare the WSL distro.
    ctx.phase(0, TOTAL, "Prepare WSL distro");
    if is_import {
        if let Some(existing) = find_existing_alpine(ctx).await {
            distro = existing;
            ctx.line(
                "stdout",
                format!("Alpine distribution '{distro}' already registered — skipping import"),
            );
        } else {
            let rootfs = alpine_rootfs(ctx).await?;
            let filename = rootfs.file;
            let url = format!("{ALPINE_RELEASES}{filename}");
            distro = derive_alpine_name(&filename).ok_or_else(|| {
                AppError::Message(format!(
                    "Could not derive an Alpine version from '{filename}'"
                ))
            })?;
            ctx.line("stdout", format!("Registering distribution '{distro}'"));
            let downloads = ctx.data_dir.join("downloads");
            let tarball = downloads.join(&filename);
            ctx.line("stdout", format!("Downloading {url}"));
            let adapter = Arc::new(DownloadAdapter {
                sink: ctx.sink.clone(),
            });
            ctx.track(|c| c.tarball = Some(tarball.clone()));
            ctx.downloader
                .download(&url, &tarball, Some(&rootfs.sha256), adapter)
                .await?;
            ctx.line("stdout", format!("Verified SHA-256 {}", rootfs.sha256));

            let install_dir = ctx.data_dir.join("wsl").join(&distro);
            // wsl --import does not create the install location (nor its
            // parents) and fails with Wsl/ERROR_PATH_NOT_FOUND when missing.
            tokio::fs::create_dir_all(&install_dir)
                .await
                .map_err(|err| {
                    AppError::Message(format!("Could not create {}: {err}", install_dir.display()))
                })?;
            ctx.track(|c| c.creating_distro = Some(distro.clone()));
            let (code, output) = ctx
                .run_stream_tail(
                    "wsl.exe",
                    &args(&[
                        "--import",
                        &distro,
                        &install_dir.to_string_lossy(),
                        &tarball.to_string_lossy(),
                        "--version",
                        "2",
                    ]),
                )
                .await?;
            if code != 0 {
                return Err(AppError::Message(with_output(
                    format!("wsl --import exited with {code}"),
                    &output,
                )));
            }
            ctx.track(|c| c.creating_distro = None);
            let _ = tokio::fs::remove_file(&tarball).await;
            ctx.track(|c| c.tarball = None);
        }
    } else if mode == Some(DockerTargetKind::Install) {
        ctx.line(
            "stdout",
            format!("Registering '{distro}' — wsl --install -d {distro}"),
        );
        ctx.track(|c| c.creating_distro = Some(distro.clone()));
        let (code, output) = ctx
            .run_stream_tail(
                "wsl.exe",
                &args(&["--install", "-d", &distro, "--no-launch"]),
            )
            .await?;
        if code != 0 || !distro_exists(ctx, &distro).await {
            return Err(AppError::Message(with_output(
                format!(
                    "wsl --install -d {distro} failed (exit {code}) — is the name in 'wsl -l -o'?"
                ),
                &output,
            )));
        }
        ctx.track(|c| c.creating_distro = None);
    } else if !distro_exists(ctx, &distro).await {
        return Err(AppError::Message(format!(
            "Distribution '{distro}' was not found on this machine"
        )));
    } else {
        ctx.line("stdout", format!("Using existing distribution '{distro}'"));
    }
    ctx.track(|c| c.active_distro = Some(distro.clone()));

    let (pkg, os_label) = detect_pkg(ctx, &distro).await?;
    ctx.line("stdout", format!("Target: {os_label}"));
    let systemd = has_systemd(ctx, &distro).await;

    // Phase 1 — install the Docker daemon inside the distro.
    ctx.phase(1, TOTAL, "Install Docker Engine");
    if has_dockerd(ctx, &distro).await {
        ctx.line(
            "stdout",
            "Docker is already installed — skipping package install",
        );
    } else {
        let script = match pkg {
            Pkg::Apt => APT_INSTALL,
            Pkg::Apk => APK_INSTALL,
        };
        let code = ctx
            .run_stream("wsl.exe", &wsl_shell(&distro, script))
            .await?;
        if !has_dockerd(ctx, &distro).await {
            return Err(AppError::Message(format!(
                "Docker install failed (exit {code}) — dockerd is not present in '{distro}'"
            )));
        }
    }

    // Phase 2 — configure the loopback API and autostart.
    ctx.phase(2, TOTAL, "Configure API");
    ctx.line(
        "stderr",
        "Warning: the Docker API listens on tcp://127.0.0.1:2375 without TLS or authentication — \
         any local process on this PC can control the engine (root in the distro)",
    );
    let script = if systemd {
        &systemd_configure(DOCKERD_HOSTS)
    } else if is_import {
        &write_wsl_conf(DOCKERD_HOSTS)
    } else {
        &merge_wsl_conf(DOCKERD_HOSTS)
    };
    let code = ctx
        .run_stream("wsl.exe", &wsl_shell(&distro, script))
        .await?;
    if code != 0 {
        return Err(AppError::Message(format!(
            "configuring the Docker service exited with {code}"
        )));
    }

    // Phase 3 — start dockerd and connect.
    ctx.phase(3, TOTAL, "Start & verify");
    let script = if systemd {
        SYSTEMD_START
    } else {
        &start_dockerd(DOCKERD_HOSTS)
    };
    let code = ctx
        .run_stream("wsl.exe", &wsl_shell(&distro, script))
        .await?;
    if code != 0 {
        return Err(AppError::Message(format!(
            "starting dockerd exited with {code}"
        )));
    }
    let status = connect_tcp(ctx).await?;
    ctx.line(
        "stdout",
        format!(
            "Engine: {} · API {} · loopback TCP",
            status.engine_version.unwrap_or_default(),
            status.api_version.unwrap_or_default(),
        ),
    );
    // Best-effort smoke container inside the distro.
    let _ = ctx
        .run_stream(
            "wsl.exe",
            &wsl_shell(&distro, "docker run --rm hello-world || true"),
        )
        .await;
    Ok(distro)
}

/// `wsl -d <distro> -u root -e sh -c <script>`. `-e` (exec) is required:
/// with `--` wsl.exe re-parses the tail through the distro's default shell,
/// double-splitting `sh -c` scripts (drops `. os-release;`, corrupts quotes).
fn wsl_shell(distro: &str, script: &str) -> Vec<String> {
    args(&["-d", distro, "-u", "root", "-e", "sh", "-c", script])
}

/// `alpine-minirootfs-3.22.1-x86_64.tar.gz` → `Alpine-3.22`, following the
/// `Ubuntu-26.04` name convention (major.minor, no patch).
pub(super) fn derive_alpine_name(filename: &str) -> Option<String> {
    let rest = filename.strip_prefix("alpine-minirootfs-")?;
    let version = rest.split('-').next().filter(|v| !v.is_empty())?;
    let mut parts = version.split('.');
    let major = parts.next()?.parse::<u32>().ok()?;
    let minor = parts.next()?.parse::<u32>().ok()?;
    Some(format!("Alpine-{major}.{minor}"))
}

/// All registered distro names.
async fn distro_names(ctx: &InstallCtx) -> Vec<String> {
    ctx.output("wsl.exe", &args(&["-l", "-q"]))
        .await
        .map(|probe| {
            probe
                .stdout
                .lines()
                .map(|line| line.trim().trim_matches('\0').to_string())
                .filter(|line| !line.is_empty())
                .collect()
        })
        .unwrap_or_default()
}

/// Reuse an already-imported/installed Alpine instead of re-downloading:
/// the highest `Alpine-<version>` match, plain `Alpine` as a last resort.
async fn find_existing_alpine(ctx: &InstallCtx) -> Option<String> {
    distro_names(ctx)
        .await
        .into_iter()
        .filter(|name| name.to_ascii_lowercase().starts_with("alpine"))
        .max_by_key(|name| alpine_version_key(name))
}

/// Sort key from the name's leading version, e.g. `Alpine-3.22` → `(3, 22)`.
fn alpine_version_key(name: &str) -> (u32, u32) {
    let rest = name.to_ascii_lowercase();
    let rest = rest.trim_start_matches("alpine").trim_start_matches('-');
    let mut parts = rest.split('.');
    let major = parts.next().and_then(|part| part.parse().ok()).unwrap_or(0);
    let minor = parts.next().and_then(|part| part.parse().ok()).unwrap_or(0);
    (major, minor)
}

/// Docker's official apt repository (signed with Docker's key), per
/// https://docs.docker.com/engine/install/ubuntu/ and .../debian/.
/// Ubuntu derivatives use `UBUNTU_CODENAME`; other Debian derivatives fall
/// back to their own `VERSION_CODENAME`.
const APT_INSTALL: &str = concat!(
    "set -e; export DEBIAN_FRONTEND=noninteractive; . /etc/os-release; ",
    "case \" $ID $ID_LIKE \" in *\" ubuntu \"*) DIST=ubuntu;; *) DIST=debian;; esac; ",
    "if [ \"$DIST\" = ubuntu ]; then CODENAME=\"${UBUNTU_CODENAME:-$VERSION_CODENAME}\"; ",
    "else CODENAME=\"$VERSION_CODENAME\"; fi; ",
    "apt-get update; apt-get install -y ca-certificates curl; ",
    "install -m 0755 -d /etc/apt/keyrings; ",
    "curl -fsSL \"https://download.docker.com/linux/$DIST/gpg\" -o /etc/apt/keyrings/docker.asc; ",
    "chmod a+r /etc/apt/keyrings/docker.asc; ",
    "echo \"deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] ",
    "https://download.docker.com/linux/$DIST $CODENAME stable\" ",
    "> /etc/apt/sources.list.d/docker.list; ",
    "apt-get update; apt-get install -y docker-ce docker-ce-cli containerd.io",
);

const APK_INSTALL: &str = concat!(
    "printf '%s\\n' ",
    "'https://dl-cdn.alpinelinux.org/alpine/latest-stable/main' ",
    "'https://dl-cdn.alpinelinux.org/alpine/latest-stable/community' ",
    "> /etc/apk/repositories && ",
    "apk update && apk add --no-cache docker docker-cli containerd",
);

/// Drop-in that rewrites `docker.service`'s ExecStart so the daemon listens
/// on the loopback endpoint as well, under systemd management.
fn systemd_configure(hosts: &str) -> String {
    format!(
        "mkdir -p /etc/systemd/system/docker.service.d && \
         printf '[Service]\\nExecStart=\\nExecStart=/usr/bin/dockerd {hosts}\\n' \
         > /etc/systemd/system/docker.service.d/container-gui.conf && systemctl daemon-reload"
    )
}

const SYSTEMD_START: &str = "systemctl enable docker >/dev/null 2>&1; systemctl restart docker";

fn start_dockerd(hosts: &str) -> String {
    // Health-check the API, not just the pid: a dockerd wedged in early
    // startup (boot race on fresh WSL distros) is alive but never binds.
    // If _ping fails, kill any stale daemon and start a fresh one.
    format!(
        "wget -q -T 3 -O /dev/null http://127.0.0.1:2375/_ping 2>/dev/null || \
         {{ pkill -9 dockerd >/dev/null 2>&1; sleep 1; rm -f /var/run/docker.pid; \
         nohup dockerd {hosts} >/var/log/dockerd.log 2>&1 & }}"
    )
}

fn boot_command(hosts: &str) -> String {
    // Delayed start: dockerd launched exactly at boot can wedge on WSL's
    // late-initialising 9p/DNS plumbing (stuck in folio_wait page I/O).
    format!("(sleep 5; nohup dockerd {hosts} >/var/log/dockerd.log 2>&1) &")
}

/// New dedicated distro: write a plain `[boot]` autostart entry.
fn write_wsl_conf(hosts: &str) -> String {
    format!(
        "printf '[boot]\\ncommand = \"{}\"\\n' > /etc/wsl.conf",
        boot_command(hosts)
    )
}

/// Existing user distro: add our boot command only when wsl.conf has none.
///
/// `hosts` lands inside a single-quoted `sh -c` string, a double-quoted
/// wsl.conf value and sed `a` text, so quotes, backslashes and newlines
/// would break out of (or corrupt) the script. `/` is safe: sed's `a` text
/// is not delimiter-terminated, and `printf` only interprets `%`/`\`.
fn merge_wsl_conf(hosts: &str) -> String {
    debug_assert!(
        !hosts.contains(['\'', '"', '\\', '\n', '%']),
        "dockerd hosts must not contain quotes, backslashes, newlines or '%'"
    );
    format!(
        "if [ -f /etc/wsl.conf ] && grep -q '^\\[boot\\]' /etc/wsl.conf; then \
             if grep -qE '^[[:space:]]*command[[:space:]]*=' /etc/wsl.conf; then \
             echo 'wsl.conf already has a boot command - leaving it unchanged; dockerd must be started manually after Windows restarts'; \
         else sed -i '/^\\[boot\\]/a command = \"{cmd}\"' /etc/wsl.conf; fi; \
         else printf '[boot]\\ncommand = \"{cmd}\"\\n' >> /etc/wsl.conf; fi",
        cmd = boot_command(hosts)
    )
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Pkg {
    Apt,
    Apk,
}

/// Read the distro's `os-release` to choose the install method, and report
/// the resolved release (the picker's catalog names may omit versions, e.g.
/// plain `Debian`).
async fn detect_pkg(ctx: &InstallCtx, distro: &str) -> AppResult<(Pkg, String)> {
    let probe = ctx
        .output(
            "wsl.exe",
            &wsl_shell(
                distro,
                r#". /etc/os-release; echo "$ID $ID_LIKE|$NAME|$VERSION_ID|$VERSION_CODENAME""#,
            ),
        )
        .await
        .map_err(|_| AppError::Message(format!("Could not start the distribution '{distro}'")))?;
    classify_os_probe(&probe.stdout).ok_or_else(|| {
        AppError::Message(format!(
            "Distribution '{distro}' is not supported — pick an Ubuntu, Debian or Alpine distro, or create a new one"
        ))
    })
}

/// Classify from `ID`/`ID_LIKE` tokens and build a human label like
/// `Debian 13 (trixie)`; derivatives (mint, pop) match via their `ID_LIKE`.
fn classify_os_probe(stdout: &str) -> Option<(Pkg, String)> {
    let line = stdout.lines().map(str::trim).find(|l| l.contains('|'))?;
    let (ids, rest) = line.split_once('|')?;
    let pkg = pkg_from_os_release(ids)?;
    let mut fields = rest.split('|').map(str::trim);
    let name = fields.next().unwrap_or_default();
    let version = fields.next().unwrap_or_default();
    let codename = fields.next().unwrap_or_default();
    let fallback = ids.split_whitespace().next().unwrap_or_default();
    let mut pretty = if name.is_empty() {
        fallback.to_string()
    } else {
        name.to_string()
    };
    if !version.is_empty() {
        pretty.push(' ');
        pretty.push_str(version);
    }
    if !codename.is_empty() {
        pretty.push_str(&format!(" ({codename})"));
    }
    Some((pkg, pretty))
}

/// Classify from `ID`/`ID_LIKE` tokens.
fn pkg_from_os_release(text: &str) -> Option<Pkg> {
    let lower = text.to_ascii_lowercase();
    let tokens: Vec<&str> = lower.split_whitespace().collect();
    if tokens.contains(&"alpine") {
        return Some(Pkg::Apk);
    }
    if tokens
        .iter()
        .any(|token| *token == "ubuntu" || *token == "debian")
    {
        return Some(Pkg::Apt);
    }
    None
}

async fn has_dockerd(ctx: &InstallCtx, distro: &str) -> bool {
    ctx.output("wsl.exe", &wsl_shell(distro, "command -v dockerd"))
        .await
        .map(|probe| probe.success())
        .unwrap_or(false)
}

async fn has_systemd(ctx: &InstallCtx, distro: &str) -> bool {
    ctx.output("wsl.exe", &wsl_shell(distro, "[ -d /run/systemd/system ]"))
        .await
        .map(|probe| probe.success())
        .unwrap_or(false)
}

async fn distro_exists(ctx: &InstallCtx, name: &str) -> bool {
    distro_names(ctx)
        .await
        .iter()
        .any(|distro| distro.eq_ignore_ascii_case(name))
}

/// The current Alpine minirootfs tarball and its published checksum.
#[derive(Debug, PartialEq, Eq)]
pub(super) struct AlpineRootfs {
    pub file: String,
    pub sha256: String,
}

/// Resolve the current minirootfs from Alpine's release manifest.
async fn alpine_rootfs(ctx: &InstallCtx) -> AppResult<AlpineRootfs> {
    let manifest = ctx.downloader.text(ALPINE_RELEASES_YAML).await?;
    parse_latest_releases(&manifest)
        .ok_or_else(|| AppError::Message("Could not locate an Alpine minirootfs image".to_string()))
}

/// Parse `latest-releases.yaml` (a YAML list of flat `key: value` maps)
/// without a YAML dependency: pick the `flavor: alpine-minirootfs` entry and
/// return its `file` and `sha256`. Rejects file names that are not a plain
/// `alpine-minirootfs-*.tar.gz` and checksums that are not 64 hex digits.
pub(super) fn parse_latest_releases(yaml: &str) -> Option<AlpineRootfs> {
    let mut entries: Vec<Vec<(String, String)>> = Vec::new();
    for raw in yaml.lines() {
        let line = raw.trim_end();
        let trimmed = line.trim_start();
        if trimmed == "---" || trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let field = if let Some(rest) = trimmed.strip_prefix('-') {
            entries.push(Vec::new());
            rest.trim_start()
        } else {
            trimmed
        };
        let Some((key, value)) = field.split_once(':') else {
            continue;
        };
        let value = value.trim().trim_matches(['"', '\'']).to_string();
        if let Some(entry) = entries.last_mut() {
            entry.push((key.trim().to_string(), value));
        }
    }
    entries.into_iter().find_map(|entry| {
        let get = |name: &str| {
            entry
                .iter()
                .find(|(key, _)| key == name)
                .map(|(_, value)| value.clone())
        };
        if get("flavor")? != "alpine-minirootfs" {
            return None;
        }
        let file = get("file")?;
        let sha256 = get("sha256")?.to_ascii_lowercase();
        let file_ok = file.starts_with("alpine-minirootfs-")
            && file.ends_with(".tar.gz")
            && file
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'));
        let sha_ok = sha256.len() == 64 && sha256.chars().all(|c| c.is_ascii_hexdigit());
        (file_ok && sha_ok).then_some(AlpineRootfs { file, sha256 })
    })
}

/// dockerd takes a moment to bind: poll readiness with throwaway clients
/// (leaving the session alone), then switch the session over exactly once.
async fn connect_tcp(ctx: &InstallCtx) -> AppResult<crate::models::dto::DockerStatusDto> {
    let config = loopback_tcp_config();
    let deadline = tokio::time::Instant::now() + DAEMON_READY_TIMEOUT;
    loop {
        match ctx.ready(&config).await {
            Ok(_) => break,
            Err(err) if tokio::time::Instant::now() >= deadline => {
                return Err(AppError::Message(format!(
                    "dockerd did not become reachable on 127.0.0.1:2375: {err}"
                )));
            }
            Err(_) => tokio::time::sleep(Duration::from_secs(1)).await,
        }
    }
    ctx.connect(config, Some("tcp://127.0.0.1:2375".to_string()))
        .await
}

/// Append captured command output to an error message.
fn with_output(message: String, output: &str) -> String {
    let output = output.trim();
    if output.is_empty() {
        message
    } else {
        format!("{message}:\n{output}")
    }
}

/// Forwards download progress into the install event sink.
struct DownloadAdapter {
    sink: Arc<dyn IEventSink<InstallEventDto>>,
}

impl IEventSink<DownloadProgressDto> for DownloadAdapter {
    fn send(&self, progress: DownloadProgressDto) -> bool {
        self.sink.send(InstallEventDto::Download {
            bytes: progress.bytes,
            total_bytes: progress.total_bytes,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_minirootfs_from_release_manifest() {
        let yaml = "---\n\
-\n  title: \"Standard\"\n  flavor: alpine-standard\n  file: alpine-standard-3.22.1-x86_64.iso\n  sha256: 1111111111111111111111111111111111111111111111111111111111111111\n\
-\n  title: \"Mini root filesystem\"\n  branch: v3.22\n  arch: x86_64\n  version: 3.22.1\n  flavor: alpine-minirootfs\n  file: alpine-minirootfs-3.22.1-x86_64.tar.gz\n  sha256: ABCDEF0123456789abcdef0123456789abcdef0123456789abcdef0123456789\n";
        assert_eq!(
            parse_latest_releases(yaml),
            Some(AlpineRootfs {
                file: "alpine-minirootfs-3.22.1-x86_64.tar.gz".into(),
                sha256: "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789".into(),
            })
        );
    }

    #[test]
    fn rejects_missing_or_unsafe_minirootfs_entries() {
        assert!(parse_latest_releases("<html>nothing here</html>").is_none());
        let no_sha =
            "-\n  flavor: alpine-minirootfs\n  file: alpine-minirootfs-3.22.1-x86_64.tar.gz\n";
        assert!(parse_latest_releases(no_sha).is_none());
        let bad_file = format!(
            "- flavor: alpine-minirootfs\n  file: ../evil.tar.gz\n  sha256: {}\n",
            "a".repeat(64)
        );
        assert!(parse_latest_releases(&bad_file).is_none());
        let short_sha = "- flavor: alpine-minirootfs\n  file: alpine-minirootfs-3.22.1-x86_64.tar.gz\n  sha256: abc\n";
        assert!(parse_latest_releases(short_sha).is_none());
    }

    #[test]
    fn package_scripts_use_https_and_signed_repos() {
        assert!(!APK_INSTALL.contains("http://"));
        assert!(APT_INSTALL.contains("signed-by=/etc/apt/keyrings/docker.asc"));
        assert!(APT_INSTALL.contains("https://download.docker.com/linux/$DIST/gpg"));
        assert!(APT_INSTALL.contains("docker-ce docker-ce-cli containerd.io"));
        assert!(!APT_INSTALL.contains("get.docker.com"));
    }

    #[test]
    fn install_errors_include_command_output() {
        assert_eq!(with_output("failed".into(), "  "), "failed");
        assert_eq!(with_output("failed".into(), "boom\n"), "failed:\nboom");
    }

    #[test]
    fn alpine_name_follows_ubuntu_convention() {
        assert_eq!(
            derive_alpine_name("alpine-minirootfs-3.22.1-x86_64.tar.gz").as_deref(),
            Some("Alpine-3.22")
        );
        assert_eq!(
            derive_alpine_name("alpine-minirootfs-3.23.0-x86_64.tar.gz").as_deref(),
            Some("Alpine-3.23")
        );
        assert_eq!(
            derive_alpine_name("ubuntu-noble-wsl-amd64-wsl.rootfs.tar.gz"),
            None
        );
        assert_eq!(derive_alpine_name("alpine-minirootfs-x86_64.tar.gz"), None);
    }

    #[test]
    fn alpine_version_key_orders_names() {
        assert!(alpine_version_key("Alpine-3.22") > alpine_version_key("Alpine-3.21"));
        assert!(alpine_version_key("Alpine-3.21") > alpine_version_key("Alpine-3.9"));
        assert!(alpine_version_key("Alpine-3.22") > alpine_version_key("Alpine"));
    }

    #[test]
    fn wsl_shell_targets_root() {
        let argv = wsl_shell("container-gui-engine", "echo hi");
        assert_eq!(argv[0], "-d");
        assert_eq!(argv[1], "container-gui-engine");
        assert_eq!(argv[2], "-u");
        assert_eq!(argv[3], "root");
        // `-e` execs the script in one shell pass; `--` would double-parse it.
        assert_eq!(argv[4], "-e");
        assert_eq!(argv[5], "sh");
        assert_eq!(argv[6], "-c");
        assert_eq!(argv.last().unwrap(), "echo hi");
    }

    #[test]
    fn classifies_distro_families() {
        assert_eq!(pkg_from_os_release("ubuntu debian"), Some(Pkg::Apt));
        assert_eq!(pkg_from_os_release("debian"), Some(Pkg::Apt));
        assert_eq!(pkg_from_os_release("alpine"), Some(Pkg::Apk));
        // Derivatives classify through ID_LIKE.
        assert_eq!(
            pkg_from_os_release("linuxmint ubuntu debian"),
            Some(Pkg::Apt)
        );
        assert_eq!(pkg_from_os_release("pop ubuntu debian"), Some(Pkg::Apt));
        assert_eq!(pkg_from_os_release("fedora"), None);
        assert_eq!(pkg_from_os_release(""), None);
    }

    #[test]
    fn builds_os_release_labels() {
        let (pkg, pretty) = classify_os_probe("ubuntu debian|Ubuntu|24.04|noble").expect("ubuntu");
        assert_eq!(pkg, Pkg::Apt);
        assert_eq!(pretty, "Ubuntu 24.04 (noble)");

        let (_, pretty) = classify_os_probe("debian|Debian|13|trixie").expect("debian");
        assert_eq!(pretty, "Debian 13 (trixie)");

        // Missing codename or version degrades gracefully.
        let (pkg, pretty) = classify_os_probe("alpine|Alpine Linux|3.22.1|").expect("alpine");
        assert_eq!(pkg, Pkg::Apk);
        assert_eq!(pretty, "Alpine Linux 3.22.1");

        assert!(classify_os_probe("fedora|Fedora Linux|41|").is_none());
        assert!(classify_os_probe("garbage").is_none());
    }

    #[test]
    fn merge_wsl_conf_keeps_existing_boot_command() {
        let script = merge_wsl_conf(DOCKERD_HOSTS);
        assert!(script.contains("leaving it unchanged"));
        assert!(script.contains("sed -i"));
        assert!(script.contains("nohup dockerd -H unix:///var/run/docker.sock"));
    }

    #[test]
    fn start_dockerd_replaces_wedged_daemon() {
        // Health check via the API, and pkill+restart when it fails — a
        // pidof-only check accepted a dockerd stuck in early boot.
        let script = start_dockerd(DOCKERD_HOSTS);
        assert!(script.contains("http://127.0.0.1:2375/_ping"));
        assert!(script.contains("pkill -9 dockerd"));
        assert!(script.contains("rm -f /var/run/docker.pid"));
        assert!(script.contains("nohup dockerd -H unix:///var/run/docker.sock"));
    }

    #[test]
    fn boot_command_defers_dockerd_past_boot_race() {
        let cmd = boot_command(DOCKERD_HOSTS);
        assert!(cmd.starts_with("(sleep 5;"));
        assert!(cmd.ends_with(") &"));
        assert!(cmd.contains("nohup dockerd"));
    }

    #[test]
    fn systemd_configures_drop_in() {
        let script = systemd_configure(DOCKERD_HOSTS);
        assert!(script.contains("/etc/systemd/system/docker.service.d/container-gui.conf"));
        assert!(script.contains("ExecStart="));
        assert!(script.contains("systemctl daemon-reload"));
    }
}
