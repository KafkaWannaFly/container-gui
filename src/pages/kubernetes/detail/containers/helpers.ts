import { localTime } from "../../../../lib/format";
import { formatProbeHandler, formatProbeTiming } from "../probe";
import { asArray, asBool, asNumber, asRecord, asString, asStringRecord } from "../types";

export type ContainerRole = "init" | "app" | "ephemeral";

export interface ProbeInfo {
  kind: "Startup" | "Readiness" | "Liveness";
  spec: string;
  timing: string;
  statusLabel: string;
  statusTone: string;
}

export interface MountRow {
  key: string;
  volume: string;
  mountPath: string;
  subPath: string;
  mode: "ro" | "rw";
  sourceKind: string | null;
  sourceName: string | null;
  sourceSummary: string;
}

export interface VolumeSourceMeta {
  type: string;
  linkKind: string | null;
  linkName: string | null;
  summary: string;
}

export interface ContainerStatusInfo {
  state: string;
  ready: boolean;
  restarts: number;
  running: Record<string, unknown> | null;
  waiting: Record<string, unknown> | null;
  terminated: Record<string, unknown> | null;
  lastTerminated: Record<string, unknown> | null;
}

export function indexStatusesByName(rawStatuses: unknown): Map<string, Record<string, unknown>> {
  const map = new Map<string, Record<string, unknown>>();
  for (const item of asArray(rawStatuses).map(asRecord)) {
    const name = asString(item.name);
    if (name) map.set(name, item);
  }
  return map;
}

export function describeVolumeSource(vol: Record<string, unknown>): VolumeSourceMeta {
  if ("configMap" in vol && vol.configMap) {
    const name = asString(asRecord(vol.configMap).name);
    return { type: "ConfigMap", linkKind: "ConfigMap", linkName: name || null, summary: name || "ConfigMap" };
  }
  if ("secret" in vol && vol.secret) {
    const name = asString(asRecord(vol.secret).secretName);
    return { type: "Secret", linkKind: "Secret", linkName: name || null, summary: name || "Secret" };
  }
  if ("persistentVolumeClaim" in vol && vol.persistentVolumeClaim) {
    const name = asString(asRecord(vol.persistentVolumeClaim).claimName);
    return { type: "PVC", linkKind: "PVC", linkName: name || null, summary: name || "PVC" };
  }
  if ("projected" in vol && vol.projected) {
    const sources = asArray(asRecord(vol.projected).sources).map(asRecord);
    const parts = sources.map((s) => {
      if ("serviceAccountToken" in s) return "serviceAccountToken";
      if ("configMap" in s) return `ConfigMap/${asString(asRecord(s.configMap).name)}`;
      if ("secret" in s) return `Secret/${asString(asRecord(s.secret).name)}`;
      if ("downwardAPI" in s) return "downwardAPI";
      return Object.keys(s)[0] ?? "source";
    });
    return {
      type: "Projected",
      linkKind: null,
      linkName: null,
      summary: parts.length ? `Projected (${parts.join(", ")})` : "Projected",
    };
  }
  if ("emptyDir" in vol && vol.emptyDir) {
    const ed = asRecord(vol.emptyDir);
    const medium = asString(ed.medium);
    return {
      type: "EmptyDir",
      linkKind: null,
      linkName: null,
      summary: medium ? `EmptyDir (${medium})` : "EmptyDir",
    };
  }
  if ("hostPath" in vol && vol.hostPath) {
    const hp = asRecord(vol.hostPath);
    return {
      type: "HostPath",
      linkKind: null,
      linkName: null,
      summary: `HostPath ${asString(hp.path)}`,
    };
  }
  if ("downwardAPI" in vol && vol.downwardAPI) {
    return { type: "DownwardAPI", linkKind: null, linkName: null, summary: "DownwardAPI" };
  }
  if ("csi" in vol && vol.csi) {
    return {
      type: "CSI",
      linkKind: null,
      linkName: null,
      summary: `CSI ${asString(asRecord(vol.csi).driver)}`,
    };
  }
  const otherKey = Object.keys(vol).find((k) => k !== "name");
  return {
    type: otherKey ?? "Volume",
    linkKind: null,
    linkName: null,
    summary: otherKey ?? "—",
  };
}

export function extractProbes(
  spec: Record<string, unknown>,
  status: Record<string, unknown> | undefined,
  containerState: string,
): ProbeInfo[] {
  const out: ProbeInfo[] = [];
  const ready = status ? asBool(status.ready) : null;
  const started = status ? asBool(status.started) : null;

  const entries: [ProbeInfo["kind"], string][] = [
    ["Startup", "startupProbe"],
    ["Readiness", "readinessProbe"],
    ["Liveness", "livenessProbe"],
  ];
  for (const [kind, field] of entries) {
    const raw = spec[field];
    if (!raw || typeof raw !== "object") continue;
    const probe = asRecord(raw);
    let statusLabel = "Configured";
    let statusTone = "neutral";
    if (kind === "Readiness" && ready !== null) {
      if (ready) {
        statusLabel = "Passing";
        statusTone = "green";
      } else if (containerState === "Running") {
        statusLabel = "Failing";
        statusTone = "coral";
      } else {
        statusLabel = "Not Ready";
        statusTone = "amber";
      }
    } else if (kind === "Startup" && started !== null) {
      statusLabel = started ? "Started" : "Starting";
      statusTone = started ? "green" : "amber";
    } else if (kind === "Liveness" && containerState === "Running") {
      statusLabel = "Active";
      statusTone = "teal";
    }
    out.push({
      kind,
      spec: formatProbeHandler(probe),
      timing: formatProbeTiming(probe),
      statusLabel,
      statusTone,
    });
  }
  return out;
}

export function formatResourceMap(map: Record<string, string>): string {
  const entries = Object.entries(map);
  if (!entries.length) return "none";
  return entries.map(([k, v]) => `${k}: ${v}`).join(" · ");
}

export function formatResources(resources: Record<string, unknown>): { req: string; lim: string } {
  return {
    req: formatResourceMap(asStringRecord(resources.requests)),
    lim: formatResourceMap(asStringRecord(resources.limits)),
  };
}

export function formatSecurityContext(sc: Record<string, unknown>): string {
  const parts: string[] = [];
  const privileged = asBool(sc.privileged);
  const runAsNonRoot = asBool(sc.runAsNonRoot);
  const runAsUser = asNumber(sc.runAsUser);
  const runAsGroup = asNumber(sc.runAsGroup);
  const roRoot = asBool(sc.readOnlyRootFilesystem);
  const allowPrivEsc = asBool(sc.allowPrivilegeEscalation);
  const procMount = asString(sc.procMount);
  const caps = asRecord(sc.capabilities);
  const addCaps = asArray(caps.add)
    .map((v) => asString(v))
    .filter(Boolean);
  const dropCaps = asArray(caps.drop)
    .map((v) => asString(v))
    .filter(Boolean);
  const seccompType = asString(asRecord(sc.seccompProfile).type);

  if (privileged !== null) parts.push(`privileged: ${String(privileged)}`);
  if (runAsNonRoot !== null) parts.push(`runAsNonRoot: ${String(runAsNonRoot)}`);
  if (runAsUser !== null) parts.push(`uid: ${runAsUser}`);
  if (runAsGroup !== null) parts.push(`gid: ${runAsGroup}`);
  if (roRoot !== null) parts.push(`readOnlyRootFilesystem: ${String(roRoot)}`);
  if (allowPrivEsc !== null) parts.push(`allowPrivilegeEscalation: ${String(allowPrivEsc)}`);
  if (procMount) parts.push(`procMount: ${procMount}`);
  if (addCaps.length) parts.push(`add: [${addCaps.join(", ")}]`);
  if (dropCaps.length) parts.push(`drop: [${dropCaps.join(", ")}]`);
  if (seccompType) parts.push(`seccomp: ${seccompType}`);
  return parts.join(" · ");
}

export function deriveContainerStatus(status: Record<string, unknown> | undefined): ContainerStatusInfo {
  const stateObj = asRecord(status?.state);
  const lastStateObj = asRecord(status?.lastState);
  const running = "running" in stateObj && stateObj.running ? asRecord(stateObj.running) : null;
  const waiting = "waiting" in stateObj && stateObj.waiting ? asRecord(stateObj.waiting) : null;
  const terminated = "terminated" in stateObj && stateObj.terminated ? asRecord(stateObj.terminated) : null;
  const lastTerminated =
    "terminated" in lastStateObj && lastStateObj.terminated ? asRecord(lastStateObj.terminated) : null;

  let state = "Waiting";
  if (running) {
    state = "Running";
  } else if (waiting) {
    state = asString(waiting.reason) || "Waiting";
  } else if (terminated) {
    const exitCode = asNumber(terminated.exitCode);
    const reason = asString(terminated.reason);
    if (reason === "Completed" || exitCode === 0) state = "Succeeded";
    else state = reason || "Terminated";
  }

  return {
    state,
    ready: status ? Boolean(asBool(status.ready)) : false,
    restarts: status ? (asNumber(status.restartCount) ?? 0) : 0,
    running,
    waiting,
    terminated,
    lastTerminated,
  };
}

export function formatTermination(term: Record<string, unknown>): string {
  const reason = asString(term.reason) || "Terminated";
  const exitCode = asNumber(term.exitCode);
  const signal = asNumber(term.signal);
  const startedAt = asString(term.startedAt);
  const finishedAt = asString(term.finishedAt);
  const message = asString(term.message);

  const bits: string[] = [reason];
  if (exitCode !== null) bits.push(`exit code ${exitCode}`);
  if (signal !== null && signal > 0) bits.push(`signal ${signal}`);
  let line = bits.join(" · ");
  if (startedAt || finishedAt) {
    line += ` (${startedAt ? localTime(startedAt) : "—"} → ${finishedAt ? localTime(finishedAt) : "—"})`;
  }
  if (message) line += ` — ${message}`;
  return line;
}

export function buildMountRows(rawMounts: unknown, volumeMap: Map<string, VolumeSourceMeta>): MountRow[] {
  return asArray(rawMounts).map((raw, idx) => {
    const m = asRecord(raw);
    const volName = asString(m.name);
    const mountPath = asString(m.mountPath);
    const subPath = asString(m.subPath);
    const meta = volumeMap.get(volName);
    return {
      key: `${volName}:${mountPath}:${subPath}:${idx}`,
      volume: volName,
      mountPath,
      subPath,
      mode: asBool(m.readOnly) ? "ro" : "rw",
      sourceKind: meta?.linkKind ?? null,
      sourceName: meta?.linkName ?? null,
      sourceSummary: meta?.summary ?? "—",
    };
  });
}
