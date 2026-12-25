//! IPC data-transfer objects. Every struct here is serialized to the
//! frontend and must match the Zod schemas in `src/types/docker.ts`
//! (camelCase on the wire).

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PortMappingDto {
    pub private_port: u16,
    pub public_port: Option<u16>,
    pub ip: Option<String>,
    #[serde(rename = "type")]
    pub typ: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ContainerSummaryDto {
    pub id: String,
    pub names: Vec<String>,
    pub image: String,
    pub image_id: String,
    pub state: String,
    pub status: String,
    pub created: i64,
    pub ports: Vec<PortMappingDto>,
    pub compose_project: Option<String>,
    pub compose_service: Option<String>,
    pub compose_working_dir: Option<String>,
    pub compose_config_files: Option<String>,
}

/// One collector sample for one container. Totals are cumulative since the
/// container started; rates are per second over the previous sample and are
/// `None` on the first sample or after a counter reset (container restart).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MetricSampleDto {
    /// Host time (epoch ms) of the poll that produced this sample.
    pub ts: i64,
    pub cpu_percent: Option<f64>,
    pub online_cpus: u32,
    pub memory_usage: i64,
    pub memory_limit: i64,
    pub net_rx: u64,
    pub net_tx: u64,
    pub block_read: u64,
    pub block_write: u64,
    pub pids: u64,
    pub net_rx_rate: Option<f64>,
    pub net_tx_rate: Option<f64>,
    pub block_read_rate: Option<f64>,
    pub block_write_rate: Option<f64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MetricsLatestDto {
    pub id: String,
    #[serde(flatten)]
    pub sample: MetricSampleDto,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ContainerSeriesDto {
    pub id: String,
    pub samples: Vec<MetricSampleDto>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MetricsSeriesDto {
    /// Spacing between points after downsampling; a larger jump is a gap.
    pub step_ms: i64,
    pub series: Vec<ContainerSeriesDto>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VolumeItemDto {
    pub name: String,
    pub driver: String,
    pub mountpoint: String,
    pub created_at: String,
    /// `None` until the first disk-usage measurement completes.
    pub size_bytes: Option<i64>,
    pub size_measured_at: Option<i64>,
    pub in_use: bool,
    pub ref_count: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VolumeMountDto {
    pub destination: String,
    pub read_only: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VolumeContainerDto {
    pub id: String,
    pub name: String,
    pub image: String,
    pub state: String,
    pub status: String,
    pub mounts: Vec<VolumeMountDto>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VolumeDetailDto {
    pub name: String,
    pub driver: String,
    pub mountpoint: String,
    pub created_at: String,
    pub scope: String,
    pub labels: std::collections::HashMap<String, String>,
    pub options: std::collections::HashMap<String, String>,
    pub containers: Vec<VolumeContainerDto>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageItemDto {
    pub id: String,
    pub repo_tags: Vec<String>,
    /// Manifest digests (`repo@sha256:…`). Under the containerd image store
    /// these, not `id`, are what a container's image reference may name.
    pub repo_digests: Vec<String>,
    pub size: i64,
    pub created: i64,
}

/// Outcome of a prune pass: removals are per-image tolerant, so a failure
/// on one image neither aborts the pass nor hides what was already removed.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PruneImagesResultDto {
    pub removed: usize,
    /// One message per image that could not be removed.
    pub errors: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImagePullProgressDto {
    pub id: String,
    pub status: String,
    pub current_bytes: i64,
    pub total_bytes: i64,
    pub percent: f64,
}

/// One complete log line. `ts` is Docker's RFC 3339 timestamp prefix,
/// empty when the engine did not send one.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LogLineDto {
    pub stream: String,
    pub ts: String,
    pub text: String,
}

/// Messages on a log stream channel: batches of lines, then one `end`.
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum LogEventDto {
    Lines { lines: Vec<LogLineDto> },
    End { error: Option<String> },
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LogStreamOptions {
    /// Last N lines; `None` streams the whole log.
    pub tail: Option<u64>,
    /// Unix seconds; only lines at or after this time.
    pub since: Option<i64>,
    #[serde(default = "default_true")]
    pub follow: bool,
}

fn default_true() -> bool {
    true
}

/// One directory entry. `kind`: dir | file | link | char | block | fifo |
/// socket | other. `mtime` is unix seconds.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FsEntryDto {
    pub name: String,
    pub kind: String,
    pub size: u64,
    pub mode: String,
    pub owner: String,
    pub mtime: i64,
    pub target: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirListingDto {
    pub path: String,
    pub entries: Vec<FsEntryDto>,
    /// More entries exist than the requested limit.
    pub truncated: bool,
}

/// Preview of one path. `content` is set for text files only, cut at the
/// requested byte limit (`truncated`).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileContentDto {
    pub path: String,
    pub kind: String,
    pub size: u64,
    pub mode: String,
    pub mtime: i64,
    pub link_target: Option<String>,
    pub content: Option<String>,
    pub binary: bool,
    pub truncated: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExecStartOptions {
    pub cmd: Vec<String>,
    pub user: Option<String>,
    pub working_dir: Option<String>,
    #[serde(default)]
    pub env: Vec<String>,
    #[serde(default)]
    pub tty: bool,
    #[serde(default)]
    pub cols: u16,
    #[serde(default)]
    pub rows: u16,
}

/// Messages on an exec session channel: output chunks, then one `exit`.
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum ExecEventDto {
    Output {
        stream: String,
        data: String,
    },
    Exit {
        code: Option<i64>,
        error: Option<String>,
    },
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExecProbeDto {
    pub shells: Vec<String>,
    pub users: Vec<String>,
    pub os_id: String,
    pub os_name: String,
    pub hostname: String,
}

/// A path that differs from the image: `A`dded, `C`hanged or `D`eleted.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FsChangeDto {
    pub path: String,
    pub kind: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LayerHistoryItemDto {
    pub id: String,
    pub created: i64,
    pub created_by: String,
    pub size: i64,
    pub tags: Vec<String>,
    pub comment: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DockerEventDto {
    pub resource_type: String,
    pub action: String,
    pub actor_id: String,
    pub time: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DockerContextDto {
    pub name: String,
    pub host: String,
    pub description: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ConnectionKind {
    Unix,
    Npipe,
    Tcp,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionConfig {
    pub kind: ConnectionKind,
    pub value: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ConnectionState {
    Connected,
    Standby,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DockerStatusDto {
    pub endpoint: String,
    pub kind: String,
    pub state: ConnectionState,
    pub engine_version: Option<String>,
    pub api_version: Option<String>,
    pub os: Option<String>,
    pub arch: Option<String>,
    pub ping_ms: Option<u64>,
    pub message: Option<String>,
}

impl DockerStatusDto {
    pub fn standby(endpoint: String, kind: String, message: impl Into<String>) -> Self {
        Self {
            endpoint,
            kind,
            state: ConnectionState::Standby,
            engine_version: None,
            api_version: None,
            os: None,
            arch: None,
            ping_ms: None,
            message: Some(message.into()),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemInfoDto {
    pub docker_version: String,
    pub api_version: String,
    pub os: String,
    pub arch: String,
    pub kernel_version: String,
    pub containers_running: i64,
    pub containers_paused: i64,
    pub containers_stopped: i64,
    pub containers_total: i64,
    pub images_total: i64,
    pub cpus: i64,
    pub memory_total: i64,
    pub ping_ms: u64,
}

/// One compose file as shown in the Config tab.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ComposeFileDto {
    pub name: String,
    pub path: String,
    pub content: String,
}

/// Everything the group page needs for one compose project. `config` is the
/// parsed output of `docker compose config --format json` (fully merged and
/// interpolated); `resolved` is the same document rendered as YAML.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ComposeProjectDto {
    pub project: String,
    pub workdir: String,
    pub files: Vec<ComposeFileDto>,
    pub config_hash: String,
    pub compose_version: String,
    pub config: serde_json::Value,
    pub resolved: String,
}

/// Result of a `docker compose` lifecycle action.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ComposeRunDto {
    pub code: i32,
    pub stdout: String,
    pub stderr: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ComposeActionRequest {
    pub workdir: String,
    pub files: Vec<String>,
    pub action: String,
    pub service: Option<String>,
    pub replicas: Option<u8>,
    #[serde(default)]
    pub profiles: Vec<String>,
    /// Extra service names for multi-service verbs (`rm`). `service` still
    /// covers the single-service verbs.
    #[serde(default)]
    pub services: Vec<String>,
}

/* --------------------------- engine onboarding --------------------------- */

/// One installed WSL distribution.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WslDistroDto {
    pub name: String,
    pub state: String,
    pub version: u32,
    /// The distro already ships a Docker daemon (`dockerd` was found inside).
    pub has_docker: bool,
}

/// Host WSL capability, as reported by `wsl.exe`.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WslReportDto {
    pub installed: bool,
    pub default_version: Option<u32>,
    pub distros: Vec<WslDistroDto>,
    /// Distro names `wsl --install -d <name>` can register (`wsl -l -o`),
    /// filtered to the Docker-supported families. Empty fallback list when
    /// the query is unavailable.
    pub installables: Vec<String>,
}

/// One `podman machine` entry.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PodmanMachineDto {
    pub name: String,
    pub running: bool,
    pub rootless: bool,
}

/// Host capabilities the setup wizard checks before offering an install.
/// Every probe degrades gracefully: missing tools report `None`/`false`.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EnvironmentReportDto {
    pub wsl: WslReportDto,
    /// Firmware virtualization / hypervisor presence; `None` when unknown.
    pub virtualization: Option<bool>,
    /// winget version when available.
    pub winget: Option<String>,
    pub podman_version: Option<String>,
    pub docker_version: Option<String>,
    pub podman_machines: Vec<PodmanMachineDto>,
}

/// Which backend the wizard installs.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum InstallEngine {
    Podman,
    DockerWsl,
}

/// Which WSL distro the Docker Engine install runs in.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DockerTargetKind {
    /// A distro already registered on this machine.
    Existing,
    /// A popular distro to register first via `wsl --install -d`.
    Install,
}

/// Where to install: a tagged distro choice; `None` means create the new
/// dedicated Alpine import (named from the tarball version, e.g.
/// `Alpine-3.22`, and reported back on the install's `end` event).
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DockerTarget {
    pub kind: DockerTargetKind,
    pub name: String,
}

/// Install options collected on the wizard's options step.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallRequest {
    pub engine: InstallEngine,
    /// Podman machine name, or Docker Engine distribution name.
    pub unit_name: String,
    /// Docker Engine only: install into an existing or newly registered
    /// distro instead of importing a new dedicated one.
    #[serde(default)]
    pub target: Option<DockerTarget>,
    /// Podman only; Docker Engine always runs as root inside its distro.
    #[serde(default = "default_true")]
    pub rootless: bool,
    #[serde(default = "default_cpus")]
    pub cpus: u32,
    #[serde(default = "default_memory_mib")]
    pub memory_mib: u32,
    #[serde(default = "default_disk_gib")]
    pub disk_gib: u32,
}

fn default_cpus() -> u32 {
    2
}

fn default_memory_mib() -> u32 {
    2048
}

fn default_disk_gib() -> u32 {
    100
}

/// One line of child-process output (`stream`: stdout | stderr).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessLineDto {
    pub stream: String,
    pub text: String,
}

/// Download progress for large install artifacts (WSL rootfs images).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadProgressDto {
    pub bytes: u64,
    pub total_bytes: Option<u64>,
}

/// Messages on the install channel: phase markers, process output, download
/// progress, then exactly one `end`.
///
/// Variant fields get their own `rename_all`: the container-level
/// `rename_all` only renames the discriminant strings, so `unit_name`
/// would otherwise reach the frontend snake_case and its Zod schema
/// (which requires `unitName`) would reject the terminal event.
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum InstallEventDto {
    Phase {
        index: u32,
        total: u32,
        name: String,
    },
    Line {
        stream: String,
        text: String,
    },
    #[serde(rename_all = "camelCase")]
    Download {
        bytes: u64,
        total_bytes: Option<u64>,
    },
    #[serde(rename_all = "camelCase")]
    End {
        error: Option<String>,
        /// Final machine/distribution name the engine was installed as
        /// (the dedicated Alpine import may resolve `Alpine-<version>`).
        unit_name: Option<String>,
    },
}

/// Which side a Kubernetes cluster lives on: its minikube CLI runs there,
/// and its kubeconfig is read from that side's files.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum KubeSource {
    Windows,
    Wsl,
}

/// A discovered Kubernetes cluster: a kubeconfig context enriched with
/// minikube profile info when the context belongs to a minikube cluster.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KubeClusterDto {
    /// Stable identity: `windows:<context>` or `wsl:<distro>:<context>`.
    pub id: String,
    /// kubeconfig context name.
    pub name: String,
    pub endpoint: String,
    pub source: KubeSource,
    /// WSL distro holding the cluster; `None` on the Windows side.
    pub distro: Option<String>,
    /// "minikube", "kind", or "other".
    pub provider: String,
    /// minikube profile name, when start/stop is supported.
    pub profile: Option<String>,
}

/// Probe target: a kubeconfig context (discovered cluster) or a bare
/// endpoint URL (custom entry, probed anonymously).
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KubeProbeRequest {
    pub endpoint: String,
    #[serde(default)]
    pub context: Option<String>,
    #[serde(default)]
    pub distro: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum KubeConnectionState {
    Connected,
    Unreachable,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KubeStatusDto {
    pub endpoint: String,
    pub state: KubeConnectionState,
    pub version: Option<String>,
    pub message: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum KubeLifecycleAction {
    Start,
    Stop,
}

/// minikube cluster lifecycle from the app (Windows side or inside WSL).
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KubeLifecycleRequest {
    pub action: KubeLifecycleAction,
    pub profile: String,
    #[serde(default)]
    pub distro: Option<String>,
}

/// Messages on the lifecycle channel: process output, then exactly one `end`.
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum KubeLifecycleEventDto {
    Line { stream: String, text: String },
    End { error: Option<String> },
}

/// A cluster-scoped relationship family. `Own` is lifecycle ownership
/// (`ownerReferences`), `Target` points at another object to route to, allow,
/// protect or scale it, and `Use` reads, mounts or authenticates with it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum KubeEdgeFamily {
    Own,
    Target,
    Use,
}

/// One row of the graph/tree hover card. `mono` marks values that should use
/// the monospace face (IPs, selectors, images).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KubeDetailDto {
    pub label: String,
    pub value: String,
    #[serde(default)]
    pub mono: bool,
}

/// Container status of a Pod, flattened for the tree and hover card.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KubeContainerDto {
    pub name: String,
    pub image: String,
    pub ready: bool,
    pub restarts: i32,
    /// RFC 3339 end of the run before the latest restart.
    pub last_restart_at: Option<String>,
    /// Running, Waiting, Terminated or Succeeded.
    pub state: String,
}

/// Engine-neutral summary of one Kubernetes object. The kind-specific data
/// the tree and graph need is normalized into these slots so both projections
/// can share one node set.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KubeNodeDto {
    /// Stable identity: `<kind>/<namespace>/<name>`.
    pub id: String,
    pub namespace: String,
    pub kind: String,
    pub name: String,
    /// RFC 3339 creation timestamp; the UI renders relative age from it.
    pub created_at: Option<String>,
    /// Pod phase, or another one-word health state when one exists.
    pub state: Option<String>,
    /// Workloads: ready replicas. Jobs: succeeded completions.
    pub ready: Option<i32>,
    /// Workloads: desired replicas. Jobs: completions.
    pub desired: Option<i32>,
    /// Pods: restart count across containers.
    pub restarts: Option<i32>,
    /// Pods: scheduled node name.
    pub node: Option<String>,
    /// One-line secondary text for the tree and graph node.
    pub subtitle: Option<String>,
    pub details: Vec<KubeDetailDto>,
    /// Pod containers, in spec order.
    #[serde(default)]
    pub containers: Vec<KubeContainerDto>,
}

/// A relationship between two snapshot nodes. `from` references (`owns`,
/// `targets`, `uses`) `to`.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KubeEdgeDto {
    pub from: String,
    pub to: String,
    pub family: KubeEdgeFamily,
    /// How the relationship is expressed (ownerReference, label selector,
    /// volume mount, …) for the hover card.
    pub mechanism: String,
}

/// One point-in-time read of every object family the workspace renders.
/// Ownership and references are resolved on the backend so the tree and the
/// graph are two projections of the same node set.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KubeSnapshotDto {
    pub namespaces: Vec<String>,
    pub nodes: Vec<KubeNodeDto>,
    pub edges: Vec<KubeEdgeDto>,
    /// Resource types the credentials could not list (RBAC, discovery, …).
    /// The rest of the snapshot is still usable.
    pub warnings: Vec<String>,
}

/// Snapshot target: a kubeconfig context (discovered cluster) or a bare
/// endpoint URL (custom entry, connected anonymously).
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KubeSnapshotRequest {
    pub endpoint: String,
    #[serde(default)]
    pub context: Option<String>,
    #[serde(default)]
    pub distro: Option<String>,
    /// Read only these namespaces' objects. `None` reads every namespace.
    #[serde(default)]
    pub namespaces: Option<Vec<String>>,
}

/* ----------------------- Kubernetes object detail ------------------------ */

/// Target for fetching or mutating a single Kubernetes object.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KubeObjectRequest {
    pub endpoint: String,
    #[serde(default)]
    pub context: Option<String>,
    #[serde(default)]
    pub distro: Option<String>,
    pub kind: String,
    /// Optional `group/version` or `v1` override (used for CRDs / custom kinds).
    #[serde(default)]
    pub api_version: Option<String>,
    /// `None` for cluster-scoped kinds (Node, Namespace, PV, StorageClass, ClusterRole…).
    #[serde(default)]
    pub namespace: Option<String>,
    pub name: String,
}

/// One Kubernetes Event targeting an object (or one of its owned Pods).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KubeEventDto {
    /// `"Normal"` or `"Warning"`.
    pub r#type: String,
    pub reason: String,
    pub message: String,
    pub source: String,
    pub count: i32,
    pub first_seen: Option<String>,
    pub last_seen: Option<String>,
    pub involved_kind: String,
    pub involved_name: String,
}

/// Summary row for Pods displayed inside Workload, NetworkPolicy, PDB, or Node detail tabs.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KubeRelatedPodDto {
    pub namespace: String,
    pub name: String,
    pub state: String,
    pub ready: i32,
    pub total: i32,
    pub restarts: i32,
    pub node: Option<String>,
    pub ip: Option<String>,
    pub created_at: Option<String>,
    /// StatefulSet ordinal or Indexed Job completion index, when applicable.
    pub index: Option<String>,
    /// Additional context (e.g., matched selector label, bound PVC, or exit summary).
    pub note: Option<String>,
    #[serde(default)]
    pub containers: Vec<KubeContainerDto>,
}

/// Owned ReplicaSet revision entry for Deployment Rollout history.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KubeRelatedReplicaSetDto {
    pub name: String,
    pub revision: i64,
    pub current: bool,
    pub ready: i32,
    pub desired: i32,
    pub images: Vec<String>,
    pub created_at: Option<String>,
    pub change_cause: Option<String>,
}

/// Spawned Job entry for CronJob Job History.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KubeRelatedJobDto {
    pub name: String,
    pub status: String,
    pub succeeded: i32,
    pub desired: i32,
    pub failed: i32,
    pub active: i32,
    pub started_at: Option<String>,
    pub completed_at: Option<String>,
}

/// One live EndpointSlice address for Service Endpoints.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KubeRelatedEndpointDto {
    pub address: String,
    pub ports: Vec<String>,
    pub ready: bool,
    pub serving: Option<bool>,
    pub terminating: Option<bool>,
    pub target_kind: Option<String>,
    pub target_namespace: Option<String>,
    pub target_name: Option<String>,
    pub node: Option<String>,
    pub zone: Option<String>,
    pub slice: String,
}

/// PVC / PV summary row for StatefulSet Storage, PVC binding, or StorageClass claims.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KubeRelatedPvcDto {
    pub namespace: String,
    pub name: String,
    pub phase: String,
    pub capacity: String,
    pub requested: String,
    pub access_modes: Vec<String>,
    pub storage_class: Option<String>,
    pub volume_name: Option<String>,
}

/// Cluster node row for DaemonSet Node Coverage.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KubeRelatedNodeDto {
    pub name: String,
    pub ready: bool,
    pub roles: Vec<String>,
    pub os_arch: String,
    pub pod_name: Option<String>,
    pub pod_state: Option<String>,
    pub pod_ready: Option<String>,
    pub note: Option<String>,
}

/// One RBAC PolicyRule flattened for Role / ServiceAccount / RoleBinding tabs.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KubeRbacRuleDto {
    pub api_groups: Vec<String>,
    pub resources: Vec<String>,
    pub resource_names: Vec<String>,
    pub verbs: Vec<String>,
}

/// One RBAC Subject (ServiceAccount / User / Group).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KubeRbacSubjectDto {
    pub kind: String,
    pub name: String,
    pub namespace: Option<String>,
}

/// RoleBinding / ClusterRoleBinding summary plus resolved rules from its roleRef.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KubeRelatedRoleBindingDto {
    pub kind: String,
    pub namespace: Option<String>,
    pub name: String,
    pub role_kind: String,
    pub role_name: String,
    pub subjects: Vec<KubeRbacSubjectDto>,
    pub rules: Vec<KubeRbacRuleDto>,
}

/// Consumer reference for ConfigMap / Secret / PVC / ServiceAccount Used By tabs.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KubeConsumerDto {
    pub kind: String,
    pub namespace: String,
    pub name: String,
    pub mechanism: String,
    pub container: Option<String>,
    pub detail: String,
}

/// Ingress backend service health lookup.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KubeBackendHealthDto {
    pub service_name: String,
    pub exists: bool,
    pub ready_endpoints: i32,
    pub total_endpoints: i32,
}

/// Namespace resource inventory row.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KubeNamespaceKindCountDto {
    pub kind: String,
    pub count: i32,
    pub sample_names: Vec<String>,
}

/// Kind-specific companion data fetched alongside the primary object.
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KubeObjectRelatedDto {
    pub pods: Vec<KubeRelatedPodDto>,
    pub replica_sets: Vec<KubeRelatedReplicaSetDto>,
    pub jobs: Vec<KubeRelatedJobDto>,
    pub endpoints: Vec<KubeRelatedEndpointDto>,
    pub pvcs: Vec<KubeRelatedPvcDto>,
    pub bound_pv: Option<serde_json::Value>,
    pub nodes: Vec<KubeRelatedNodeDto>,
    pub role_bindings: Vec<KubeRelatedRoleBindingDto>,
    pub consumers: Vec<KubeConsumerDto>,
    pub backend_health: Vec<KubeBackendHealthDto>,
    pub quotas: Vec<serde_json::Value>,
    pub limit_ranges: Vec<serde_json::Value>,
    pub namespace_inventory: Vec<KubeNamespaceKindCountDto>,
    /// Local neighborhood graph nodes & edges around the inspected object.
    pub graph_nodes: Vec<KubeNodeDto>,
    pub graph_edges: Vec<KubeEdgeDto>,
    /// Non-fatal RBAC or companion-query warnings.
    pub warnings: Vec<String>,
}

/// Full detail payload for one Kubernetes object.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KubeObjectDetailDto {
    pub id: String,
    pub kind: String,
    pub api_version: String,
    pub namespace: Option<String>,
    pub name: String,
    /// Full live Kubernetes manifest JSON (including Secret/ConfigMap data on demand).
    pub object: serde_json::Value,
    pub events: Vec<KubeEventDto>,
    /// Events from owned Pods (populated for workloads).
    pub child_events: Vec<KubeEventDto>,
    pub related: KubeObjectRelatedDto,
}

/// Mutation action invoked from a Kubernetes object's detail page.
#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum KubeObjectAction {
    Scale { replicas: i32 },
    Restart,
    Rollback { revision: i64 },
    Trigger,
    Suspend { suspend: bool },
    Rerun,
    Cordon { unschedulable: bool },
    Delete,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KubeObjectActionRequest {
    pub endpoint: String,
    #[serde(default)]
    pub context: Option<String>,
    #[serde(default)]
    pub distro: Option<String>,
    pub kind: String,
    #[serde(default)]
    pub api_version: Option<String>,
    #[serde(default)]
    pub namespace: Option<String>,
    pub name: String,
    pub action: KubeObjectAction,
}

/// Apply an edited manifest JSON back to the cluster.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KubeApplyRequest {
    pub endpoint: String,
    #[serde(default)]
    pub context: Option<String>,
    #[serde(default)]
    pub distro: Option<String>,
    pub kind: String,
    #[serde(default)]
    pub api_version: Option<String>,
    #[serde(default)]
    pub namespace: Option<String>,
    pub name: String,
    pub object: serde_json::Value,
}

/// Target Pod(s) and options for live Kubernetes log streaming.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KubePodLogTarget {
    pub pod: String,
    pub container: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KubeLogsRequest {
    pub endpoint: String,
    #[serde(default)]
    pub context: Option<String>,
    #[serde(default)]
    pub distro: Option<String>,
    pub namespace: String,
    pub targets: Vec<KubePodLogTarget>,
    #[serde(default = "default_true")]
    pub follow: bool,
    #[serde(default)]
    pub previous: bool,
    #[serde(default)]
    pub tail_lines: Option<i64>,
}

/// One parsed line from a Pod log stream.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KubeLogLineDto {
    pub pod: String,
    pub container: String,
    pub timestamp: Option<String>,
    pub text: String,
}

/// Messages on the Kubernetes log stream channel.
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum KubeLogEventDto {
    /// Batched log lines (size or ~50ms), already ordered by timestamp.
    #[serde(rename_all = "camelCase")]
    Lines { lines: Vec<KubeLogLineDto> },
    /// A single target failed while other targets keep streaming.
    #[serde(rename_all = "camelCase")]
    Error { error: String },
    #[serde(rename_all = "camelCase")]
    End { error: Option<String> },
}

/// One object family + namespace touched by a watch event.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct KubeChangedResourceDto {
    pub kind: String,
    pub namespace: String,
}

/// Payload of `kubernetes://changed`, used to invalidate only matching detail queries.
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KubeChangedDto {
    pub resources: Vec<KubeChangedResourceDto>,
}

/// Start an interactive TTY exec session inside a Kubernetes Pod container.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KubeExecStartRequest {
    pub endpoint: String,
    #[serde(default)]
    pub context: Option<String>,
    #[serde(default)]
    pub distro: Option<String>,
    pub namespace: String,
    pub pod: String,
    pub container: String,
    pub command: Vec<String>,
    #[serde(default)]
    pub cols: u16,
    #[serde(default)]
    pub rows: u16,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn install_end_event_is_camel_case() {
        let json = serde_json::to_value(InstallEventDto::End {
            error: None,
            unit_name: Some("Alpine-3.24".to_string()),
        })
        .unwrap();
        assert_eq!(
            json,
            serde_json::json!({ "kind": "end", "error": null, "unitName": "Alpine-3.24" })
        );
    }

    #[test]
    fn install_download_event_is_camel_case() {
        let json = serde_json::to_value(InstallEventDto::Download {
            bytes: 42,
            total_bytes: None,
        })
        .unwrap();
        assert_eq!(
            json,
            serde_json::json!({ "kind": "download", "bytes": 42, "totalBytes": null })
        );
    }

    #[test]
    fn kube_lifecycle_end_event_is_camel_case() {
        let json = serde_json::to_value(KubeLifecycleEventDto::End { error: None }).unwrap();
        assert_eq!(json, serde_json::json!({ "kind": "end", "error": null }));
    }

    #[test]
    fn kube_log_event_is_camel_case() {
        let json = serde_json::to_value(KubeLogEventDto::Lines {
            lines: vec![KubeLogLineDto {
                pod: "checkout-1".into(),
                container: "app".into(),
                timestamp: Some("2026-12-25T12:00:00Z".into()),
                text: "hello".into(),
            }],
        })
        .unwrap();
        assert_eq!(
            json,
            serde_json::json!({
                "kind": "lines",
                "lines": [{
                    "pod": "checkout-1",
                    "container": "app",
                    "timestamp": "2026-12-25T12:00:00Z",
                    "text": "hello"
                }]
            })
        );
        let error = serde_json::to_value(KubeLogEventDto::Error {
            error: "boom".into(),
        })
        .unwrap();
        assert_eq!(json_error_kind(&error), "error");
    }

    fn json_error_kind(value: &serde_json::Value) -> &str {
        value
            .get("kind")
            .and_then(|kind| kind.as_str())
            .unwrap_or("")
    }

    #[test]
    fn kube_object_action_deserializes_camel_case() {
        let scale: KubeObjectAction =
            serde_json::from_value(serde_json::json!({ "kind": "scale", "replicas": 3 })).unwrap();
        assert!(matches!(scale, KubeObjectAction::Scale { replicas: 3 }));
        let cordon: KubeObjectAction =
            serde_json::from_value(serde_json::json!({ "kind": "cordon", "unschedulable": true }))
                .unwrap();
        assert!(matches!(
            cordon,
            KubeObjectAction::Cordon {
                unschedulable: true
            }
        ));
    }
}
