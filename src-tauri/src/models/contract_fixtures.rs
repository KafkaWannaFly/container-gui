//! IPC contract fixture generator & verifier.
//!
//! Serializes representative values of every Rust DTO returned by a Tauri
//! command, streamed through a `Channel`, or emitted as a Tauri event, and
//! compares the JSON against `test-data/ipc/<SchemaName>[.<variant>].json`.
//! The frontend test `src/services/ipcContract.test.ts` parses those same
//! files through its Zod schemas and fails on any schema error or silently
//! dropped field.
//!
//! Regenerate after intentional DTO changes with:
//! `UPDATE_IPC_FIXTURES=1 cargo test --manifest-path src-tauri/Cargo.toml --lib contract_fixtures`

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use serde::Serialize;
use serde_json::json;

use super::dto::{
    ComposeFileDto, ComposeProjectDto, ComposeRunDto, ConnectionConfig, ConnectionKind,
    ConnectionState, ContainerSeriesDto, ContainerSummaryDto, DirListingDto, DockerContextDto,
    DockerEventDto, DockerStatusDto, EnvironmentReportDto, ExecEventDto, ExecProbeDto,
    FileContentDto, FsChangeDto, FsEntryDto, ImageItemDto, ImagePullProgressDto, InstallEventDto,
    KubeBackendHealthDto, KubeChangedDto, KubeChangedResourceDto, KubeClusterDto,
    KubeConnectionState, KubeConsumerDto, KubeContainerDto, KubeDetailDto, KubeEdgeDto,
    KubeEdgeFamily, KubeEventDto, KubeLifecycleEventDto, KubeLogEventDto, KubeLogLineDto,
    KubeNamespaceKindCountDto, KubeNodeDto, KubeObjectDetailDto, KubeObjectRelatedDto,
    KubeRbacRuleDto, KubeRbacSubjectDto, KubeRelatedEndpointDto, KubeRelatedJobDto,
    KubeRelatedNodeDto, KubeRelatedPodDto, KubeRelatedPvcDto, KubeRelatedReplicaSetDto,
    KubeRelatedRoleBindingDto, KubeSnapshotDto, KubeSource, KubeStatusDto, LayerHistoryItemDto,
    LogEventDto, LogLineDto, MetricSampleDto, MetricsLatestDto, MetricsSeriesDto, PodmanMachineDto,
    PortMappingDto, PruneImagesResultDto, SystemInfoDto, VolumeContainerDto, VolumeDetailDto,
    VolumeItemDto, VolumeMountDto, WslDistroDto, WslReportDto,
};

fn fixtures_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("test-data")
        .join("ipc")
}

fn normalize_newlines(input: &str) -> String {
    input.replace("\r\n", "\n")
}

struct FixtureCollector {
    seen: HashSet<String>,
    items: Vec<(String, String)>,
}

impl FixtureCollector {
    fn new() -> Self {
        Self {
            seen: HashSet::new(),
            items: Vec::new(),
        }
    }

    fn push<T: Serialize>(&mut self, name: &str, value: &T) {
        assert!(
            self.seen.insert(name.to_string()),
            "duplicate IPC fixture name: {name}"
        );
        let mut rendered =
            serde_json::to_string_pretty(value).expect("fixture DTO should serialize to JSON");
        rendered.push('\n');
        self.items.push((name.to_string(), rendered));
    }
}

fn sample_metric_full() -> MetricSampleDto {
    MetricSampleDto {
        ts: 1_766_900_000_000,
        cpu_percent: Some(12.5),
        online_cpus: 8,
        memory_usage: 67_108_864,
        memory_limit: 536_870_912,
        net_rx: 1_048_576,
        net_tx: 524_288,
        block_read: 2_097_152,
        block_write: 1_048_576,
        pids: 14,
        net_rx_rate: Some(2048.5),
        net_tx_rate: Some(1024.25),
        block_read_rate: Some(4096.0),
        block_write_rate: Some(512.0),
    }
}

fn sample_metric_first() -> MetricSampleDto {
    MetricSampleDto {
        ts: 1_766_899_998_000,
        cpu_percent: None,
        online_cpus: 8,
        memory_usage: 64_000_000,
        memory_limit: 536_870_912,
        net_rx: 0,
        net_tx: 0,
        block_read: 0,
        block_write: 0,
        pids: 1,
        net_rx_rate: None,
        net_tx_rate: None,
        block_read_rate: None,
        block_write_rate: None,
    }
}

fn sample_kube_containers() -> Vec<KubeContainerDto> {
    vec![
        KubeContainerDto {
            name: "app".into(),
            image: "ghcr.io/example/api:1.2.3".into(),
            ready: true,
            restarts: 2,
            last_restart_at: Some("2026-12-25T11:55:00Z".into()),
            state: "Running".into(),
        },
        KubeContainerDto {
            name: "sidecar".into(),
            image: "envoyproxy/envoy:v1.31".into(),
            ready: true,
            restarts: 0,
            last_restart_at: None,
            state: "Running".into(),
        },
    ]
}

fn sample_kube_nodes() -> Vec<KubeNodeDto> {
    vec![
        KubeNodeDto {
            id: "Pod/default/api-7d9f8c6b5-abcde".into(),
            namespace: "default".into(),
            kind: "Pod".into(),
            name: "api-7d9f8c6b5-abcde".into(),
            created_at: Some("2026-12-25T10:00:00Z".into()),
            state: Some("Running".into()),
            ready: Some(2),
            desired: Some(2),
            restarts: Some(2),
            node: Some("minikube".into()),
            subtitle: Some("10.244.0.12".into()),
            details: vec![
                KubeDetailDto {
                    label: "IP".into(),
                    value: "10.244.0.12".into(),
                    mono: true,
                },
                KubeDetailDto {
                    label: "QoS".into(),
                    value: "Burstable".into(),
                    mono: false,
                },
            ],
            containers: sample_kube_containers(),
        },
        KubeNodeDto {
            id: "Service/default/api".into(),
            namespace: "default".into(),
            kind: "Service".into(),
            name: "api".into(),
            created_at: None,
            state: None,
            ready: None,
            desired: None,
            restarts: None,
            node: None,
            subtitle: None,
            details: vec![],
            containers: vec![],
        },
    ]
}

fn sample_kube_edges() -> Vec<KubeEdgeDto> {
    vec![
        KubeEdgeDto {
            from: "ReplicaSet/default/api-7d9f8c6b5".into(),
            to: "Pod/default/api-7d9f8c6b5-abcde".into(),
            family: KubeEdgeFamily::Own,
            mechanism: "ownerReference".into(),
        },
        KubeEdgeDto {
            from: "Service/default/api".into(),
            to: "Pod/default/api-7d9f8c6b5-abcde".into(),
            family: KubeEdgeFamily::Target,
            mechanism: "label selector".into(),
        },
        KubeEdgeDto {
            from: "Pod/default/api-7d9f8c6b5-abcde".into(),
            to: "ConfigMap/default/api-config".into(),
            family: KubeEdgeFamily::Use,
            mechanism: "envFrom".into(),
        },
    ]
}

fn collect_all_fixtures() -> FixtureCollector {
    let mut c = FixtureCollector::new();

    /* ----------------------------- containers ----------------------------- */

    c.push(
        "ContainerSummary",
        &ContainerSummaryDto {
            id: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef".into(),
            names: vec!["/demo-web-1".into()],
            image: "nginx:1.27-alpine".into(),
            image_id: "sha256:abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789"
                .into(),
            state: "running".into(),
            status: "Up 2 hours (healthy)".into(),
            created: 1_766_890_000,
            ports: vec![
                PortMappingDto {
                    private_port: 80,
                    public_port: Some(8080),
                    ip: Some("0.0.0.0".into()),
                    typ: "tcp".into(),
                },
                PortMappingDto {
                    private_port: 443,
                    public_port: None,
                    ip: None,
                    typ: "tcp".into(),
                },
            ],
            compose_project: Some("container-gui".into()),
            compose_service: Some("web".into()),
            compose_working_dir: Some("C:/Projects/demo".into()),
            compose_config_files: Some("C:/Projects/demo/compose.yaml".into()),
        },
    );

    c.push(
        "ContainerSummary.minimal",
        &ContainerSummaryDto {
            id: "fedcba9876543210".into(),
            names: vec!["/standalone".into()],
            image: "alpine:3.21".into(),
            image_id: String::new(),
            state: "exited".into(),
            status: "Exited (0) 5 minutes ago".into(),
            created: 1_766_890_000,
            ports: vec![],
            compose_project: None,
            compose_service: None,
            compose_working_dir: None,
            compose_config_files: None,
        },
    );

    c.push(
        "ContainerStats",
        &MetricsLatestDto {
            id: "0123456789abcdef".into(),
            sample: sample_metric_full(),
        },
    );

    c.push(
        "ContainerStats.first-sample",
        &MetricsLatestDto {
            id: "0123456789abcdef".into(),
            sample: sample_metric_first(),
        },
    );

    c.push(
        "MetricsSeries",
        &MetricsSeriesDto {
            step_ms: 2000,
            series: vec![ContainerSeriesDto {
                id: "0123456789abcdef".into(),
                samples: vec![sample_metric_first(), sample_metric_full()],
            }],
        },
    );

    c.push(
        "LogEvent.lines",
        &LogEventDto::Lines {
            lines: vec![
                LogLineDto {
                    stream: "stdout".into(),
                    ts: "2026-12-28T10:00:00.123456789Z".into(),
                    text: "listening on :8080".into(),
                },
                LogLineDto {
                    stream: "stderr".into(),
                    ts: String::new(),
                    text: "retrying upstream".into(),
                },
            ],
        },
    );

    c.push("LogEvent.end", &LogEventDto::End { error: None });
    c.push(
        "LogEvent.end-error",
        &LogEventDto::End {
            error: Some("container stopped".into()),
        },
    );

    /* -------------------------------- compose ----------------------------- */

    c.push(
        "ComposeProject",
        &ComposeProjectDto {
            project: "container-gui".into(),
            workdir: "C:/Projects/demo".into(),
            files: vec![ComposeFileDto {
                name: "compose.yaml".into(),
                path: "C:/Projects/demo/compose.yaml".into(),
                content: "services:\n  web:\n    image: nginx:1.27-alpine\n".into(),
            }],
            config_hash: "e3b0c44298fc1c14".into(),
            compose_version: "2.32.4".into(),
            config: json!({
                "name": "container-gui",
                "services": {
                    "web": {
                        "image": "nginx:1.27-alpine",
                        "container_name": "demo-web-1",
                        "profiles": ["default"],
                        "depends_on": {
                            "db": { "condition": "service_healthy" }
                        },
                        "environment": { "NODE_ENV": "production" },
                        "ports": [
                            { "target": 80, "published": "8080", "protocol": "tcp" }
                        ],
                        "volumes": [
                            { "type": "volume", "source": "data", "target": "/data", "read_only": false }
                        ],
                        "networks": { "edge": null },
                        "deploy": { "replicas": 1 },
                        "healthcheck": { "test": ["CMD", "curl", "-f", "http://localhost"] },
                        "restart": "unless-stopped"
                    }
                },
                "networks": {
                    "edge": { "name": "cgui-edge", "external": false }
                },
                "volumes": {
                    "data": { "name": "container-gui_data" }
                }
            }),
            resolved: "name: container-gui\nservices:\n  web:\n    image: nginx:1.27-alpine\n"
                .into(),
        },
    );

    c.push(
        "ComposeRun",
        &ComposeRunDto {
            code: 0,
            stdout: "Container demo-web-1 Started\n".into(),
            stderr: String::new(),
        },
    );

    /* -------------------------------- files ------------------------------- */

    c.push(
        "DirListing",
        &DirListingDto {
            path: "/etc/nginx".into(),
            entries: vec![
                FsEntryDto {
                    name: "conf.d".into(),
                    kind: "dir".into(),
                    size: 4096,
                    mode: "drwxr-xr-x".into(),
                    owner: "root:root".into(),
                    mtime: 1_766_890_000,
                    target: None,
                },
                FsEntryDto {
                    name: "nginx.conf".into(),
                    kind: "file".into(),
                    size: 648,
                    mode: "-rw-r--r--".into(),
                    owner: "root:root".into(),
                    mtime: 1_766_890_100,
                    target: None,
                },
                FsEntryDto {
                    name: "current".into(),
                    kind: "link".into(),
                    size: 10,
                    mode: "lrwxrwxrwx".into(),
                    owner: "root:root".into(),
                    mtime: 1_766_890_200,
                    target: Some("nginx.conf".into()),
                },
            ],
            truncated: false,
        },
    );

    c.push(
        "FileContent.text",
        &FileContentDto {
            path: "/etc/nginx/nginx.conf".into(),
            kind: "file".into(),
            size: 18,
            mode: "-rw-r--r--".into(),
            mtime: 1_766_890_100,
            link_target: None,
            content: Some("worker_processes 1;\n".into()),
            binary: false,
            truncated: false,
        },
    );

    c.push(
        "FileContent.symlink",
        &FileContentDto {
            path: "/etc/nginx/current".into(),
            kind: "link".into(),
            size: 10,
            mode: "lrwxrwxrwx".into(),
            mtime: 1_766_890_200,
            link_target: Some("nginx.conf".into()),
            content: None,
            binary: false,
            truncated: false,
        },
    );

    c.push(
        "FsChange",
        &FsChangeDto {
            path: "/var/log/nginx/access.log".into(),
            kind: "A".into(),
        },
    );

    /* --------------------------------- exec -------------------------------- */

    c.push(
        "ExecProbe",
        &ExecProbeDto {
            shells: vec!["/bin/sh".into(), "/bin/bash".into()],
            users: vec!["root".into(), "nginx".into()],
            os_id: "alpine".into(),
            os_name: "Alpine Linux v3.21".into(),
            hostname: "demo-web-1".into(),
        },
    );

    c.push(
        "ExecEvent.output",
        &ExecEventDto::Output {
            stream: "stdout".into(),
            data: "uid=0(root)\r\n".into(),
        },
    );

    c.push(
        "ExecEvent.exit",
        &ExecEventDto::Exit {
            code: Some(0),
            error: None,
        },
    );

    c.push(
        "ExecEvent.exit-error",
        &ExecEventDto::Exit {
            code: None,
            error: Some("exec session closed".into()),
        },
    );

    /* -------------------------------- images ------------------------------ */

    c.push(
        "ImageItem",
        &ImageItemDto {
            id: "sha256:abcdef0123456789".into(),
            repo_tags: vec!["nginx:1.27-alpine".into()],
            repo_digests: vec!["nginx@sha256:1111222233334444".into()],
            size: 45_000_000,
            created: 1_766_800_000,
        },
    );

    c.push(
        "PruneImagesResult",
        &PruneImagesResultDto {
            removed: 2,
            errors: vec!["image in use by stopped container".into()],
        },
    );

    c.push(
        "ImagePullProgress",
        &ImagePullProgressDto {
            id: "a1b2c3d4e5f6".into(),
            status: "Downloading".into(),
            current_bytes: 5_242_880,
            total_bytes: 10_485_760,
            percent: 50.0,
        },
    );

    c.push(
        "LayerHistoryItem",
        &LayerHistoryItemDto {
            id: "sha256:1234567890abcdef".into(),
            created: 1_766_800_000,
            created_by: "CMD [\"nginx\", \"-g\", \"daemon off;\"]".into(),
            size: 0,
            tags: vec!["nginx:1.27-alpine".into()],
            comment: "buildkit.dockerfile.v0".into(),
        },
    );

    /* -------------------------------- volumes ----------------------------- */

    c.push(
        "VolumeItem",
        &VolumeItemDto {
            name: "container-gui_data".into(),
            driver: "local".into(),
            mountpoint: "/var/lib/docker/volumes/container-gui_data/_data".into(),
            created_at: "2026-12-25T10:00:00Z".into(),
            size_bytes: Some(12_345_678),
            size_measured_at: Some(1_766_900_000),
            in_use: true,
            ref_count: 1,
        },
    );

    c.push(
        "VolumeItem.unmeasured",
        &VolumeItemDto {
            name: "unused_vol".into(),
            driver: "local".into(),
            mountpoint: "/var/lib/docker/volumes/unused_vol/_data".into(),
            created_at: "2026-12-25T10:00:00Z".into(),
            size_bytes: None,
            size_measured_at: None,
            in_use: false,
            ref_count: 0,
        },
    );

    // Single-entry HashMaps keep serde_json output deterministic across runs.
    c.push(
        "VolumeDetail",
        &VolumeDetailDto {
            name: "container-gui_data".into(),
            driver: "local".into(),
            mountpoint: "/var/lib/docker/volumes/container-gui_data/_data".into(),
            created_at: "2026-12-25T10:00:00Z".into(),
            scope: "local".into(),
            labels: HashMap::from([("com.docker.compose.project".into(), "container-gui".into())]),
            options: HashMap::from([("type".into(), "none".into())]),
            containers: vec![VolumeContainerDto {
                id: "0123456789abcdef".into(),
                name: "demo-web-1".into(),
                image: "nginx:1.27-alpine".into(),
                state: "running".into(),
                status: "Up 2 hours".into(),
                mounts: vec![
                    VolumeMountDto {
                        destination: "/data".into(),
                        read_only: Some(false),
                    },
                    VolumeMountDto {
                        destination: "/ro".into(),
                        read_only: None,
                    },
                ],
            }],
        },
    );

    c.push(
        "VolumeDetail.minimal",
        &VolumeDetailDto {
            name: "unused_vol".into(),
            driver: "local".into(),
            mountpoint: "/var/lib/docker/volumes/unused_vol/_data".into(),
            created_at: String::new(),
            scope: "local".into(),
            labels: HashMap::new(),
            options: HashMap::new(),
            containers: vec![],
        },
    );

    /* --------------------------- system & context ------------------------- */

    c.push(
        "SystemInfo",
        &SystemInfoDto {
            docker_version: "28.1.0".into(),
            api_version: "1.49".into(),
            os: "Alpine Linux v3.22".into(),
            arch: "x86_64".into(),
            kernel_version: "6.6.75.1-microsoft-standard-WSL2".into(),
            containers_running: 3,
            containers_paused: 0,
            containers_stopped: 2,
            containers_total: 5,
            images_total: 12,
            cpus: 8,
            memory_total: 16_777_216_000,
            ping_ms: 4,
        },
    );

    c.push(
        "DockerStatus.connected",
        &DockerStatusDto {
            endpoint: "npipe:////./pipe/docker_engine".into(),
            kind: "npipe".into(),
            state: ConnectionState::Connected,
            engine_version: Some("28.1.0".into()),
            api_version: Some("1.49".into()),
            os: Some("linux".into()),
            arch: Some("amd64".into()),
            ping_ms: Some(3),
            message: None,
        },
    );

    c.push(
        "DockerStatus.standby",
        &DockerStatusDto::standby(
            "npipe:////./pipe/docker_engine".into(),
            "npipe".into(),
            "Engine is not running",
        ),
    );

    c.push(
        "DockerContext",
        &DockerContextDto {
            name: "desktop-linux".into(),
            host: "npipe:////./pipe/dockerDesktopLinuxEngine".into(),
            description: Some("Docker Desktop".into()),
        },
    );

    c.push(
        "DockerContext.minimal",
        &DockerContextDto {
            name: "default".into(),
            host: "npipe:////./pipe/docker_engine".into(),
            description: None,
        },
    );

    c.push(
        "ConnectionConfig",
        &ConnectionConfig {
            kind: ConnectionKind::Npipe,
            value: "//./pipe/docker_engine".into(),
        },
    );

    c.push(
        "DockerEvent",
        &DockerEventDto {
            resource_type: "container".into(),
            action: "start".into(),
            actor_id: "0123456789abcdef".into(),
            time: 1_766_900_000,
        },
    );

    /* ------------------------------ onboarding ---------------------------- */

    c.push(
        "EnvironmentReport",
        &EnvironmentReportDto {
            wsl: WslReportDto {
                installed: true,
                default_version: Some(2),
                distros: vec![WslDistroDto {
                    name: "Ubuntu".into(),
                    state: "Running".into(),
                    version: 2,
                    has_docker: true,
                }],
                installables: vec!["Ubuntu".into(), "Debian".into()],
            },
            virtualization: Some(true),
            winget: Some("v1.10.340".into()),
            podman_version: Some("5.4.0".into()),
            docker_version: Some("28.1.0".into()),
            podman_machines: vec![PodmanMachineDto {
                name: "podman-machine-default".into(),
                running: true,
                rootless: true,
            }],
        },
    );

    c.push(
        "EnvironmentReport.minimal",
        &EnvironmentReportDto {
            wsl: WslReportDto {
                installed: false,
                default_version: None,
                distros: vec![],
                installables: vec![],
            },
            virtualization: None,
            winget: None,
            podman_version: None,
            docker_version: None,
            podman_machines: vec![],
        },
    );

    c.push(
        "InstallEvent.phase",
        &InstallEventDto::Phase {
            index: 1,
            total: 4,
            name: "Download rootfs".into(),
        },
    );

    c.push(
        "InstallEvent.line",
        &InstallEventDto::Line {
            stream: "stdout".into(),
            text: "Installing docker-ce...".into(),
        },
    );

    c.push(
        "InstallEvent.download",
        &InstallEventDto::Download {
            bytes: 1_048_576,
            total_bytes: Some(4_194_304),
        },
    );

    c.push(
        "InstallEvent.download-unknown-total",
        &InstallEventDto::Download {
            bytes: 65_536,
            total_bytes: None,
        },
    );

    c.push(
        "InstallEvent.end",
        &InstallEventDto::End {
            error: None,
            unit_name: Some("Alpine-3.22".into()),
        },
    );

    c.push(
        "InstallEvent.end-error",
        &InstallEventDto::End {
            error: Some("WSL import failed".into()),
            unit_name: None,
        },
    );

    /* ------------------------------ kubernetes ---------------------------- */

    c.push(
        "KubeCluster.windows",
        &KubeClusterDto {
            id: "windows:minikube".into(),
            name: "minikube".into(),
            endpoint: "https://127.0.0.1:6443".into(),
            source: KubeSource::Windows,
            distro: None,
            provider: "minikube".into(),
            profile: Some("minikube".into()),
        },
    );

    c.push(
        "KubeCluster.wsl",
        &KubeClusterDto {
            id: "wsl:Ubuntu:kind-dev".into(),
            name: "kind-dev".into(),
            endpoint: "https://127.0.0.1:38451".into(),
            source: KubeSource::Wsl,
            distro: Some("Ubuntu".into()),
            provider: "kind".into(),
            profile: None,
        },
    );

    c.push(
        "KubeStatus.connected",
        &KubeStatusDto {
            endpoint: "https://127.0.0.1:6443".into(),
            state: KubeConnectionState::Connected,
            version: Some("v1.32.0".into()),
            message: None,
        },
    );

    c.push(
        "KubeStatus.unreachable",
        &KubeStatusDto {
            endpoint: "https://127.0.0.1:6443".into(),
            state: KubeConnectionState::Unreachable,
            version: None,
            message: Some("connection refused".into()),
        },
    );

    c.push(
        "KubeLifecycleEvent.line",
        &KubeLifecycleEventDto::Line {
            stream: "stdout".into(),
            text: "Starting control plane node...".into(),
        },
    );

    c.push(
        "KubeLifecycleEvent.end",
        &KubeLifecycleEventDto::End { error: None },
    );

    c.push(
        "KubeLifecycleEvent.end-error",
        &KubeLifecycleEventDto::End {
            error: Some("minikube start exited with code 1".into()),
        },
    );

    c.push(
        "KubeSnapshot",
        &KubeSnapshotDto {
            namespaces: vec!["default".into(), "kube-system".into()],
            nodes: sample_kube_nodes(),
            edges: sample_kube_edges(),
            warnings: vec!["Could not list Ingresses: Forbidden".into()],
        },
    );

    c.push(
        "KubeObjectDetail",
        &KubeObjectDetailDto {
            id: "Deployment/default/api".into(),
            kind: "Deployment".into(),
            api_version: "apps/v1".into(),
            namespace: Some("default".into()),
            name: "api".into(),
            object: json!({
                "apiVersion": "apps/v1",
                "kind": "Deployment",
                "metadata": { "name": "api", "namespace": "default" },
                "spec": { "replicas": 2 }
            }),
            events: vec![KubeEventDto {
                r#type: "Normal".into(),
                reason: "ScalingReplicaSet".into(),
                message: "Scaled up replica set api-7d9f8c6b5 to 2".into(),
                source: "deployment-controller".into(),
                count: 1,
                first_seen: Some("2026-12-25T10:00:00Z".into()),
                last_seen: Some("2026-12-25T10:00:05Z".into()),
                involved_kind: "Deployment".into(),
                involved_name: "api".into(),
            }],
            child_events: vec![KubeEventDto {
                r#type: "Warning".into(),
                reason: "BackOff".into(),
                message: "Back-off restarting failed container".into(),
                source: "kubelet".into(),
                count: 3,
                first_seen: None,
                last_seen: None,
                involved_kind: "Pod".into(),
                involved_name: "api-7d9f8c6b5-abcde".into(),
            }],
            related: KubeObjectRelatedDto {
                pods: vec![
                    KubeRelatedPodDto {
                        namespace: "default".into(),
                        name: "api-7d9f8c6b5-abcde".into(),
                        state: "Running".into(),
                        ready: 2,
                        total: 2,
                        restarts: 2,
                        node: Some("minikube".into()),
                        ip: Some("10.244.0.12".into()),
                        created_at: Some("2026-12-25T10:00:00Z".into()),
                        index: Some("0".into()),
                        note: Some("matched app=api".into()),
                        containers: sample_kube_containers(),
                    },
                    KubeRelatedPodDto {
                        namespace: "default".into(),
                        name: "api-7d9f8c6b5-fghij".into(),
                        state: "Pending".into(),
                        ready: 0,
                        total: 2,
                        restarts: 0,
                        node: None,
                        ip: None,
                        created_at: None,
                        index: None,
                        note: None,
                        containers: vec![],
                    },
                ],
                replica_sets: vec![KubeRelatedReplicaSetDto {
                    name: "api-7d9f8c6b5".into(),
                    revision: 4,
                    current: true,
                    ready: 2,
                    desired: 2,
                    images: vec!["ghcr.io/example/api:1.2.3".into()],
                    created_at: Some("2026-12-25T10:00:00Z".into()),
                    change_cause: Some("kubectl set image".into()),
                }],
                jobs: vec![KubeRelatedJobDto {
                    name: "nightly-28901234".into(),
                    status: "Complete".into(),
                    succeeded: 1,
                    desired: 1,
                    failed: 0,
                    active: 0,
                    started_at: Some("2026-12-25T00:00:00Z".into()),
                    completed_at: Some("2026-12-25T00:02:10Z".into()),
                }],
                endpoints: vec![KubeRelatedEndpointDto {
                    address: "10.244.0.12".into(),
                    ports: vec!["http:8080/TCP".into()],
                    ready: true,
                    serving: Some(true),
                    terminating: Some(false),
                    target_kind: Some("Pod".into()),
                    target_namespace: Some("default".into()),
                    target_name: Some("api-7d9f8c6b5-abcde".into()),
                    node: Some("minikube".into()),
                    zone: Some("us-east-1a".into()),
                    slice: "api-abc12".into(),
                }],
                pvcs: vec![KubeRelatedPvcDto {
                    namespace: "default".into(),
                    name: "data-api-0".into(),
                    phase: "Bound".into(),
                    capacity: "10Gi".into(),
                    requested: "10Gi".into(),
                    access_modes: vec!["ReadWriteOnce".into()],
                    storage_class: Some("standard".into()),
                    volume_name: Some("pvc-12345".into()),
                }],
                bound_pv: Some(json!({
                    "apiVersion": "v1",
                    "kind": "PersistentVolume",
                    "metadata": { "name": "pvc-12345" }
                })),
                nodes: vec![KubeRelatedNodeDto {
                    name: "minikube".into(),
                    ready: true,
                    roles: vec!["control-plane".into()],
                    os_arch: "linux/amd64".into(),
                    pod_name: Some("daemon-xyz".into()),
                    pod_state: Some("Running".into()),
                    pod_ready: Some("1/1".into()),
                    note: None,
                }],
                role_bindings: vec![KubeRelatedRoleBindingDto {
                    kind: "RoleBinding".into(),
                    namespace: Some("default".into()),
                    name: "api-reader".into(),
                    role_kind: "Role".into(),
                    role_name: "config-reader".into(),
                    subjects: vec![KubeRbacSubjectDto {
                        kind: "ServiceAccount".into(),
                        name: "api".into(),
                        namespace: Some("default".into()),
                    }],
                    rules: vec![KubeRbacRuleDto {
                        api_groups: vec![String::new()],
                        resources: vec!["configmaps".into()],
                        resource_names: vec!["api-config".into()],
                        verbs: vec!["get".into(), "watch".into()],
                    }],
                }],
                consumers: vec![KubeConsumerDto {
                    kind: "Pod".into(),
                    namespace: "default".into(),
                    name: "api-7d9f8c6b5-abcde".into(),
                    mechanism: "envFrom".into(),
                    container: Some("app".into()),
                    detail: "prefix=API_".into(),
                }],
                backend_health: vec![KubeBackendHealthDto {
                    service_name: "api".into(),
                    exists: true,
                    ready_endpoints: 2,
                    total_endpoints: 2,
                }],
                quotas: vec![json!({
                    "metadata": { "name": "compute-quota" },
                    "status": { "hard": { "pods": "20" } }
                })],
                limit_ranges: vec![json!({
                    "metadata": { "name": "default-limits" },
                    "spec": { "limits": [] }
                })],
                namespace_inventory: vec![KubeNamespaceKindCountDto {
                    kind: "Pod".into(),
                    count: 4,
                    sample_names: vec!["api-7d9f8c6b5-abcde".into()],
                }],
                graph_nodes: sample_kube_nodes(),
                graph_edges: sample_kube_edges(),
                warnings: vec![],
            },
        },
    );

    c.push(
        "KubeObjectDetail.minimal",
        &KubeObjectDetailDto {
            id: "Node//minikube".into(),
            kind: "Node".into(),
            api_version: "v1".into(),
            namespace: None,
            name: "minikube".into(),
            object: json!({
                "apiVersion": "v1",
                "kind": "Node",
                "metadata": { "name": "minikube" }
            }),
            events: vec![],
            child_events: vec![],
            related: KubeObjectRelatedDto::default(),
        },
    );

    c.push(
        "KubeLogEvent.lines",
        &KubeLogEventDto::Lines {
            lines: vec![
                KubeLogLineDto {
                    pod: "api-7d9f8c6b5-abcde".into(),
                    container: "app".into(),
                    timestamp: Some("2026-12-28T10:00:00Z".into()),
                    text: "ready".into(),
                },
                KubeLogLineDto {
                    pod: "api-7d9f8c6b5-abcde".into(),
                    container: "sidecar".into(),
                    timestamp: None,
                    text: "proxy listening".into(),
                },
            ],
        },
    );

    c.push(
        "KubeLogEvent.error",
        &KubeLogEventDto::Error {
            error: "container not found".into(),
        },
    );

    c.push("KubeLogEvent.end", &KubeLogEventDto::End { error: None });
    c.push(
        "KubeLogEvent.end-error",
        &KubeLogEventDto::End {
            error: Some("stream aborted".into()),
        },
    );

    c.push(
        "KubeChanged",
        &KubeChangedDto {
            resources: vec![
                KubeChangedResourceDto {
                    kind: "Pod".into(),
                    namespace: "default".into(),
                },
                KubeChangedResourceDto {
                    kind: "Node".into(),
                    namespace: String::new(),
                },
            ],
        },
    );

    c
}

#[test]
fn ipc_contract_fixtures_match_checked_in_files() {
    let dir = fixtures_dir();
    let update = std::env::var("UPDATE_IPC_FIXTURES").ok().as_deref() == Some("1");
    let collector = collect_all_fixtures();

    if update {
        std::fs::create_dir_all(&dir).expect("create test-data/ipc directory");
        for (name, content) in &collector.items {
            let path = dir.join(format!("{name}.json"));
            std::fs::write(&path, content)
                .unwrap_or_else(|e| panic!("failed to write {}: {e}", path.display()));
        }
        return;
    }

    let mut failures = Vec::new();
    for (name, expected) in &collector.items {
        let path = dir.join(format!("{name}.json"));
        match std::fs::read_to_string(&path) {
            Ok(actual) => {
                if normalize_newlines(&actual) != *expected {
                    failures.push(format!(
                        "test-data/ipc/{name}.json differs from current Rust DTO serialization"
                    ));
                }
            }
            Err(err) => {
                failures.push(format!(
                    "test-data/ipc/{name}.json could not be read: {err}"
                ));
            }
        }
    }

    assert!(
        failures.is_empty(),
        "IPC contract fixture mismatch:\n  - {}\n\nRun `UPDATE_IPC_FIXTURES=1 cargo test --manifest-path src-tauri/Cargo.toml --lib contract_fixtures` to regenerate.",
        failures.join("\n  - ")
    );
}
