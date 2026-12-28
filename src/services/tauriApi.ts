import { Channel } from "@tauri-apps/api/core";
import * as logger from "@tauri-apps/plugin-log";
import { z } from "zod";
import {
  type ComposeActionRequest,
  type ComposeProject,
  ComposeProjectSchema,
  type ComposeRun,
  ComposeRunSchema,
  type ConnectionConfig,
  ConnectionConfigSchema,
  type ContainerInspect,
  ContainerInspectSchema,
  type ContainerStats,
  ContainerStatsSchema,
  type ContainerSummary,
  ContainerSummarySchema,
  type DirListing,
  DirListingSchema,
  type DockerContext,
  DockerContextSchema,
  type DockerStatus,
  DockerStatusSchema,
  type EnvironmentReport,
  EnvironmentReportSchema,
  type ExecEvent,
  ExecEventSchema,
  type ExecProbe,
  ExecProbeSchema,
  type ExecStartOptions,
  type FileContent,
  FileContentSchema,
  type FsChange,
  FsChangeSchema,
  type ImageInspect,
  ImageInspectSchema,
  type ImageItem,
  ImageItemSchema,
  type ImagePullProgress,
  ImagePullProgressSchema,
  type InstallEvent,
  InstallEventSchema,
  type InstallRequest,
  type LayerHistoryItem,
  LayerHistoryItemSchema,
  LogEventSchema,
  type LogLine,
  type LogStreamOptions,
  type MetricsSeries,
  MetricsSeriesSchema,
  type PruneImagesResult,
  PruneImagesResultSchema,
  type SystemInfo,
  SystemInfoSchema,
  type VolumeDetail,
  VolumeDetailSchema,
  type VolumeItem,
  VolumeItemSchema,
} from "../types/docker";
import {
  type KubeApplyRequest,
  type KubeCluster,
  KubeClusterSchema,
  type KubeExecStartRequest,
  type KubeLifecycleEvent,
  KubeLifecycleEventSchema,
  type KubeLifecycleRequest,
  type KubeLogEvent,
  KubeLogEventSchema,
  type KubeLogsRequest,
  type KubeObjectActionRequest,
  type KubeObjectDetail,
  KubeObjectDetailSchema,
  type KubeObjectRequest,
  type KubeProbeRequest,
  type KubeSnapshot,
  KubeSnapshotSchema,
  type KubeSnapshotRequest,
  type KubeStatus,
  KubeStatusSchema,
} from "../types/kubernetes";
import { IPC_METRICS_ENABLED, recordChannelMessage, recordParse, timedInvoke } from "./ipcMetrics";

/**
 * Normalize a Tauri command rejection into a readable Error. Structured
 * `AppError` payloads arrive as `{ kind, message }`.
 */
export function toError(err: unknown): Error {
  if (typeof err === "string") return new Error(err);
  if (err && typeof err === "object" && "message" in err) {
    return new Error(String(err.message));
  }
  return new Error("Unexpected error");
}

async function call<T>(cmd: string, args: Record<string, unknown>, schema: z.ZodType<T>): Promise<T> {
  try {
    const raw = await timedInvoke(cmd, args);
    if (!IPC_METRICS_ENABLED) return schema.parse(raw);
    const start = performance.now();
    const parsed = schema.parse(raw);
    recordParse(cmd, performance.now() - start);
    return parsed;
  } catch (err) {
    throw toError(err);
  }
}

async function callVoid(cmd: string, args: Record<string, unknown> = {}): Promise<void> {
  try {
    await timedInvoke(cmd, args);
  } catch (err) {
    throw toError(err);
  }
}

/* ----------------------------- containers ----------------------------- */

export function listContainers(all = true): Promise<ContainerSummary[]> {
  return call("list_containers", { all }, z.array(ContainerSummarySchema));
}

/** Newest backend-collected sample per live container (all, or just `ids`). */
export function metricsLatest(ids?: string[]): Promise<ContainerStats[]> {
  return call("metrics_latest", { ids: ids ?? null }, z.array(ContainerStatsSchema));
}

/** Collected history (up to 30 min), downsampled to at most `maxPoints` per container. */
export function metricsSeries(
  ids: string[],
  options: { since?: number; maxPoints?: number } = {},
): Promise<MetricsSeries> {
  return call(
    "metrics_series",
    { ids, since: options.since ?? null, maxPoints: options.maxPoints ?? null },
    MetricsSeriesSchema,
  );
}

export function inspectContainer(id: string): Promise<ContainerInspect> {
  return call("inspect_container", { id }, ContainerInspectSchema);
}

export type ContainerActionKind = "start" | "stop" | "restart" | "kill" | "pause" | "unpause" | "remove";

export function containerAction(id: string, action: ContainerActionKind): Promise<void> {
  return callVoid("container_action", { id, action });
}

/**
 * Open a backend stream keyed by a fresh stream id. Messages are validated
 * with `schema`; the returned disposer cancels the backend task, so two
 * views on the same container never cancel each other.
 */
function openStream<T>(
  cmd: string,
  args: Record<string, unknown>,
  channelArg: string,
  schema: z.ZodType<T>,
  onMessage: (message: T) => void,
  onError?: (err: Error) => void,
  streamId: string = crypto.randomUUID(),
): () => void {
  const channel = new Channel();
  let active = true;
  // oxlint-disable-next-line unicorn/prefer-add-event-listener -- Tauri Channel only exposes onmessage
  channel.onmessage = (raw) => {
    recordChannelMessage(cmd, raw);
    if (!active) return;
    const parsed = schema.safeParse(raw);
    if (parsed.success) {
      onMessage(parsed.data);
    } else {
      // Never drop terminal/stream events silently — it leaves the UI stuck
      // with no error to find. Log schema/wire mismatches through the Rust
      // log plugin so they also land in the log file in release builds.
      const detail = `${JSON.stringify(raw)} :: ${JSON.stringify(parsed.error.issues)}`;
      void logger.warn(`[${cmd}] malformed stream message dropped: ${detail}`);
      // A malformed terminal event would otherwise leave the caller waiting
      // forever for an end that already happened.
      const kind = typeof raw === "object" && raw !== null ? (raw as { kind?: unknown }).kind : undefined;
      if (kind === "end" || kind === "exit") {
        active = false;
        onError?.(new Error(`Malformed ${kind} event from ${cmd}`));
      }
    }
  };
  timedInvoke(cmd, { ...args, streamId, [channelArg]: channel }, { stream: true }).catch((err) => {
    if (active) onError?.(toError(err));
  });
  return () => {
    active = false;
    void timedInvoke("stop_stream", { streamId }).catch(() => undefined);
  };
}

export type LogStreamHandlers = {
  onLines: (lines: LogLine[]) => void;
  /** Stream finished: container stopped, log ended, or it failed. */
  onEnd?: (error: string | null) => void;
};

/** Stream log line batches. Returns a disposer — call it on unmount. */
export function streamContainerLogs(
  id: string,
  options: LogStreamOptions,
  { onLines, onEnd }: LogStreamHandlers,
): () => void {
  return openStream(
    "stream_container_logs",
    { id, options: { tail: options.tail, since: options.since ?? null, follow: options.follow ?? true } },
    "onEvent",
    LogEventSchema,
    (event) => (event.kind === "lines" ? onLines(event.lines) : onEnd?.(event.error)),
    (err) => onEnd?.(err.message),
  );
}

/** Write the full container log to `dest`; resolves to the path. */
export function saveContainerLogs(id: string, dest: string): Promise<string> {
  return call("save_container_logs", { id, dest }, z.string());
}

/* -------------------------------- compose ----------------------------- */

/** Merged config, raw files and metadata for one compose project. */
export function getComposeProject(workdir: string, files: string[]): Promise<ComposeProject> {
  return call("compose_project", { workdir, files }, ComposeProjectSchema);
}

/** Run an allow-listed `docker compose` lifecycle action. */
export function composeAction(request: ComposeActionRequest): Promise<ComposeRun> {
  return call("compose_action", { request }, ComposeRunSchema);
}

/* -------------------------------- files ------------------------------- */

export function listContainerDir(id: string, path: string, limit?: number): Promise<DirListing> {
  return call("list_container_dir", { id, path, limit: limit ?? null }, DirListingSchema);
}

export function readContainerFile(id: string, path: string, maxBytes?: number): Promise<FileContent> {
  return call("read_container_file", { id, path, maxBytes: maxBytes ?? null }, FileContentSchema);
}

export function containerChanges(id: string): Promise<FsChange[]> {
  return call("container_changes", { id }, z.array(FsChangeSchema));
}

/** Save a file — or a directory as .tar — to `dest`; resolves to the path. */
export function saveContainerPath(
  id: string,
  path: string,
  asArchive: boolean,
  dest: string,
): Promise<string> {
  return call("save_container_path", { id, path, asArchive, dest }, z.string());
}

/** Write text to a path the user picked; resolves to the path. */
export function saveTextToFile(dest: string, contents: string): Promise<string> {
  return call("save_text_to_file", { dest, contents }, z.string());
}

/* -------------------------------- images ------------------------------ */

export function listImages(): Promise<ImageItem[]> {
  return call("list_images", {}, z.array(ImageItemSchema));
}

export function pullImage(
  imageName: string,
  onProgress: (progress: ImagePullProgress) => void,
  onEnd?: (error?: Error) => void,
): () => void {
  const channel = new Channel();
  let active = true;
  // oxlint-disable-next-line unicorn/prefer-add-event-listener -- Tauri Channel only exposes onmessage
  channel.onmessage = (raw) => {
    recordChannelMessage("pull_image", raw);
    if (!active) return;
    const parsed = ImagePullProgressSchema.safeParse(raw);
    if (parsed.success) onProgress(parsed.data);
  };
  timedInvoke("pull_image", { imageName, onProgress: channel }, { stream: true }).then(
    () => {
      if (active) onEnd?.();
    },
    (err: unknown) => {
      if (active) onEnd?.(toError(err));
    },
  );
  return () => {
    active = false;
    void timedInvoke("cancel_pull", { imageName }).catch(() => undefined);
  };
}

export function imageHistory(ref: string): Promise<LayerHistoryItem[]> {
  return call("image_history", { image: ref }, z.array(LayerHistoryItemSchema));
}

export function inspectImage(ref: string): Promise<ImageInspect> {
  return call("inspect_image", { image: ref }, ImageInspectSchema);
}

export function tagImage(id: string, repo: string, tag: string): Promise<void> {
  return callVoid("tag_image", { id, repo, tag });
}

export function removeImage(id: string, force = false): Promise<void> {
  return callVoid("remove_image", { id, force });
}

/**
 * Removes every image no container references (by ID, digest, or — under
 * the containerd store — plain tag). Per-image failures don't abort the
 * pass; they come back in `errors`.
 */
export async function pruneImages(): Promise<PruneImagesResult> {
  return call("prune_images", {}, PruneImagesResultSchema);
}

/* -------------------------------- volumes ----------------------------- */

export function listVolumes(): Promise<VolumeItem[]> {
  return call("list_volumes", {}, z.array(VolumeItemSchema));
}

/** Slow disk-usage pass; updates the cached sizes that `listVolumes` returns. */
export function refreshVolumeSizes(): Promise<void> {
  return callVoid("refresh_volume_sizes", {});
}

export function getVolumeDetail(name: string): Promise<VolumeDetail> {
  return call("volume_detail", { name }, VolumeDetailSchema);
}

export function removeVolume(name: string, force = false): Promise<void> {
  return callVoid("remove_volume", { name, force });
}

export async function pruneVolumes(): Promise<number> {
  return call("prune_volumes", {}, z.number());
}

/* -------------------------------- system ------------------------------ */

export function getSystemInfo(): Promise<SystemInfo> {
  return call("system_info", {}, SystemInfoSchema);
}

export function getDockerStatus(): Promise<DockerStatus> {
  return call("docker_status", {}, DockerStatusSchema);
}

export function listDockerContexts(): Promise<DockerContext[]> {
  return call("list_contexts", {}, z.array(DockerContextSchema));
}

export function testConnection(config: ConnectionConfig): Promise<DockerStatus> {
  const parsed = ConnectionConfigSchema.parse(config);
  return call("test_connection", { config: parsed }, DockerStatusSchema);
}

export function switchDockerEndpoint(config: ConnectionConfig): Promise<DockerStatus> {
  const parsed = ConnectionConfigSchema.parse(config);
  return call("switch_docker_endpoint", { config: parsed }, DockerStatusSchema);
}

/* ----------------------------- app settings ---------------------------- */

/** Whether closing the main window hides it to the tray instead of exiting. */
export function setCloseToTray(enabled: boolean): Promise<void> {
  return callVoid("set_close_to_tray", { enabled });
}

/** Register (or remove) the app to launch at login, hidden in the tray. */
export function setAutostart(enabled: boolean): Promise<void> {
  return callVoid("set_autostart", { enabled });
}

export function getAutostartEnabled(): Promise<boolean> {
  return call("autostart_enabled", {}, z.boolean());
}

/* ------------------------------ onboarding ----------------------------- */

/** Host capabilities the setup wizard checks before offering an install. */
export function getEnvironmentReport(): Promise<EnvironmentReport> {
  return call("environment_report", {}, EnvironmentReportSchema);
}

/** Endpoint persisted by the setup wizard / last applied connection. */
export function getInstalledEndpoint(): Promise<string | null> {
  return call("get_installed_endpoint", {}, z.string().nullable());
}

/**
 * Install a backend-only engine, streaming phases/output into `onEvent`.
 * Returns a disposer that cancels the backend install (call it on unmount or
 * when the user aborts). The final event is always `{ kind: "end" }`.
 */
export function installEngine(
  request: InstallRequest,
  onEvent: (event: InstallEvent) => void,
  onError?: (err: Error) => void,
): () => void {
  return openStream("install_engine", { request }, "onEvent", InstallEventSchema, onEvent, onError);
}

/* ------------------------------ kubernetes ----------------------------- */

/**
 * Discover clusters: kubeconfig contexts + minikube profiles. Windows only
 * unless `includeWsl` is set — WSL reads go through the \\wsl.localhost
 * share and boot stopped distros, so ask for them only on open/scan.
 */
export function listKubeClusters(includeWsl: boolean): Promise<KubeCluster[]> {
  return call("kubernetes_clusters", { includeWsl }, z.array(KubeClusterSchema));
}

/** Probe one cluster (or bare endpoint) with a real kube client. */
export function probeKubeCluster(request: KubeProbeRequest): Promise<KubeStatus> {
  return call("kubernetes_probe", { request }, KubeStatusSchema);
}

/** One point-in-time object graph for the Kubernetes workspace. */
export function getKubeSnapshot(request: KubeSnapshotRequest): Promise<KubeSnapshot> {
  return call("kubernetes_snapshot", { request }, KubeSnapshotSchema);
}

/**
 * Start/stop a minikube cluster, streaming output into `onEvent`. Returns a
 * disposer that cancels the backend command. The final event is `{ kind: "end" }`.
 */
export function kubeLifecycle(
  request: KubeLifecycleRequest,
  onEvent: (event: KubeLifecycleEvent) => void,
  onError?: (err: Error) => void,
): () => void {
  return openStream(
    "kubernetes_lifecycle",
    { request },
    "onEvent",
    KubeLifecycleEventSchema,
    onEvent,
    onError,
  );
}

/** Fetch the live manifest, events, and kind-specific companion data for one Kubernetes object. */
export function getKubeObjectDetail(request: KubeObjectRequest): Promise<KubeObjectDetail> {
  return call("kubernetes_object_detail", { request }, KubeObjectDetailSchema);
}

/** Run a lifecycle/control mutation (scale, restart, rollback, trigger, suspend, rerun, cordon, delete). */
export function kubeObjectAction(request: KubeObjectActionRequest): Promise<string> {
  return call("kubernetes_object_action", { request }, z.string());
}

/** Replace/apply an edited Kubernetes manifest JSON back to the cluster. */
export function applyKubeObject(request: KubeApplyRequest): Promise<Record<string, unknown>> {
  return call("kubernetes_apply_object", { request }, z.record(z.string(), z.unknown()));
}

/** Reveal a Secret's full manifest/data after an explicit user action. */
export function revealKubeSecret(request: KubeObjectRequest): Promise<Record<string, unknown>> {
  return call("kubernetes_reveal_secret", { request }, z.record(z.string(), z.unknown()));
}

/** Stream live logs from one or more Kubernetes Pod containers. Returns a cancel disposer. */
export function streamKubeLogs(
  request: KubeLogsRequest,
  onEvent: (event: KubeLogEvent) => void,
  onError?: (err: Error) => void,
): () => void {
  return openStream("kubernetes_stream_logs", { request }, "onEvent", KubeLogEventSchema, onEvent, onError);
}

/** Start an interactive TTY exec session inside a Kubernetes Pod container. */
export function startKubeExec(
  request: KubeExecStartRequest,
  onEvent: (event: ExecEvent) => void,
): ExecSession {
  const streamId = crypto.randomUUID();
  const close = openStream(
    "kubernetes_exec_start",
    { request },
    "onEvent",
    ExecEventSchema,
    onEvent,
    (err) => onEvent({ kind: "exit", code: null, error: err.message }),
    streamId,
  );
  let queue: Promise<unknown> = Promise.resolve();
  return {
    write: (data) => {
      queue = queue
        .then(() => timedInvoke("kubernetes_exec_input", { streamId, data }))
        .catch(() => undefined);
    },
    resize: (cols, rows) =>
      void timedInvoke("kubernetes_exec_resize", { streamId, cols, rows }).catch(() => undefined),
    close,
  };
}

/* --------------------------------- exec -------------------------------- */

export function execProbe(id: string): Promise<ExecProbe> {
  return call("exec_probe", { id }, ExecProbeSchema);
}

export type ExecSession = {
  write: (data: string) => void;
  resize: (cols: number, rows: number) => void;
  close: () => void;
};

/** Start an interactive exec session; `onEvent` gets output, then one exit. */
export function startExec(
  id: string,
  options: ExecStartOptions,
  onEvent: (event: ExecEvent) => void,
): ExecSession {
  const streamId = crypto.randomUUID();
  const close = openStream(
    "exec_start",
    { id, options: { env: [], tty: false, cols: 0, rows: 0, ...options } },
    "onEvent",
    ExecEventSchema,
    onEvent,
    (err) => onEvent({ kind: "exit", code: null, error: err.message }),
    streamId,
  );
  // Commands run concurrently on the backend, so keystrokes sent as
  // separate invokes can overtake each other. Chain them to keep order.
  let queue: Promise<unknown> = Promise.resolve();
  return {
    write: (data) => {
      queue = queue.then(() => timedInvoke("exec_input", { streamId, data })).catch(() => undefined);
    },
    resize: (cols, rows) => void timedInvoke("exec_resize", { streamId, cols, rows }).catch(() => undefined),
    close,
  };
}
