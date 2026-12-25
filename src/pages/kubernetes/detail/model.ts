import YAML from "yaml";
import { compactDuration } from "../../../lib/format";
import type { KubeObjectDetail } from "../../../types/kubernetes";
import { normalizeKubeKind, relativeAge } from "../model";
import { asArray, asBool, asNumber, asRecord, asString, asStringRecord } from "./types";

/* ------------------------------------------------------------------ *
 * Tab Registry (4 Universal Shared Tabs + Kind-Specific Tabs)
 * ------------------------------------------------------------------ */

export interface KubeTabDef {
  key: string;
  label: string;
  scope: "shared" | "specific";
  icon: string;
}

export const SHARED_BEFORE_TABS: KubeTabDef[] = [
  { key: "overview", label: "Overview", scope: "shared", icon: "info" },
];

export const SHARED_AFTER_TABS: KubeTabDef[] = [
  { key: "relationships", label: "Relationships", scope: "shared", icon: "graph" },
  { key: "events", label: "Events", scope: "shared", icon: "bell" },
  { key: "yaml", label: "YAML", scope: "shared", icon: "code" },
];

const SPECIFIC_TABS: Record<string, Omit<KubeTabDef, "scope">[]> = {
  Pod: [
    { key: "containers", label: "Containers", icon: "layers" },
    { key: "logs", label: "Logs", icon: "logs" },
    { key: "exec", label: "Exec", icon: "term" },
    { key: "env-volumes", label: "Env & Volumes", icon: "sliders" },
  ],
  Deployment: [
    { key: "pods", label: "Pods", icon: "layers" },
    { key: "rollout", label: "Rollout", icon: "history" },
    { key: "template", label: "Pod Template", icon: "sliders" },
    { key: "logs", label: "Logs", icon: "logs" },
  ],
  StatefulSet: [
    { key: "pods", label: "Pods", icon: "layers" },
    { key: "sts-storage", label: "Storage", icon: "sliders" },
    { key: "template", label: "Pod Template", icon: "sliders" },
    { key: "logs", label: "Logs", icon: "logs" },
  ],
  DaemonSet: [
    { key: "ds-nodes", label: "Node Coverage", icon: "layers" },
    { key: "template", label: "Pod Template", icon: "sliders" },
    { key: "logs", label: "Logs", icon: "logs" },
  ],
  ReplicaSet: [
    { key: "pods", label: "Pods", icon: "layers" },
    { key: "template", label: "Pod Template", icon: "sliders" },
    { key: "logs", label: "Logs", icon: "logs" },
  ],
  Job: [
    { key: "pods", label: "Pods", icon: "layers" },
    { key: "template", label: "Pod Template", icon: "sliders" },
    { key: "logs", label: "Logs", icon: "logs" },
  ],
  CronJob: [
    { key: "cj-history", label: "Job History", icon: "history" },
    { key: "template", label: "Job Template", icon: "sliders" },
  ],
  Ingress: [
    { key: "ing-rules", label: "Rules & Backends", icon: "link" },
    { key: "ing-tls", label: "TLS", icon: "shield" },
  ],
  Service: [
    { key: "svc-ports", label: "Ports", icon: "link" },
    { key: "svc-endpoints", label: "Endpoints", icon: "layers" },
  ],
  NetworkPolicy: [
    { key: "np-rules", label: "Rules", icon: "shield" },
    { key: "pods", label: "Affected Pods", icon: "layers" },
  ],
  ConfigMap: [
    { key: "cm-data", label: "Data", icon: "logs" },
    { key: "used-by", label: "Used By", icon: "link" },
  ],
  Secret: [
    { key: "sec-data", label: "Data", icon: "shield" },
    { key: "used-by", label: "Used By", icon: "link" },
  ],
  PVC: [
    { key: "pvc-binding", label: "Volume & Binding", icon: "sliders" },
    { key: "used-by", label: "Mounted By", icon: "link" },
  ],
  PV: [{ key: "pv-source", label: "Source & CSI", icon: "sliders" }],
  StorageClass: [{ key: "sc-claims", label: "Claims & Volumes", icon: "layers" }],
  HPA: [
    { key: "hpa-metrics", label: "Metrics & Targets", icon: "sliders" },
    { key: "hpa-behavior", label: "Scaling Behavior", icon: "history" },
  ],
  PDB: [{ key: "pods", label: "Protected Pods", icon: "layers" }],
  ResourceQuota: [{ key: "rq-quotas", label: "Quotas", icon: "sliders" }],
  LimitRange: [{ key: "lr-limits", label: "Limits", icon: "sliders" }],
  ServiceAccount: [
    { key: "sa-rbac", label: "Permissions (RBAC)", icon: "shield" },
    { key: "used-by", label: "Used By", icon: "link" },
  ],
  Role: [
    { key: "rbac-rules", label: "Rules", icon: "shield" },
    { key: "rbac-bindings", label: "Bindings", icon: "link" },
  ],
  ClusterRole: [
    { key: "rbac-rules", label: "Rules", icon: "shield" },
    { key: "rbac-bindings", label: "Bindings", icon: "link" },
  ],
  RoleBinding: [{ key: "rb-subjects", label: "Subjects & Rules", icon: "shield" }],
  ClusterRoleBinding: [{ key: "rb-subjects", label: "Subjects & Rules", icon: "shield" }],
  Namespace: [
    { key: "ns-resources", label: "Resources", icon: "layers" },
    { key: "ns-quotas", label: "Quotas & Limits", icon: "sliders" },
  ],
  Node: [
    { key: "node-capacity", label: "Capacity & Allocatable", icon: "sliders" },
    { key: "pods", label: "Pods", icon: "layers" },
  ],
};

export function isKnownKubeKind(kind: string): boolean {
  return Object.prototype.hasOwnProperty.call(SPECIFIC_TABS, normalizeKubeKind(kind));
}

export function tabsForKind(kind: string): {
  before: KubeTabDef[];
  specific: KubeTabDef[];
  after: KubeTabDef[];
  all: KubeTabDef[];
} {
  const shortKind = normalizeKubeKind(kind);
  const specific: KubeTabDef[] = (SPECIFIC_TABS[shortKind] ?? []).map((tab) => ({
    ...tab,
    scope: "specific",
  }));
  return {
    before: SHARED_BEFORE_TABS,
    specific,
    after: SHARED_AFTER_TABS,
    all: [...SHARED_BEFORE_TABS, ...specific, ...SHARED_AFTER_TABS],
  };
}

export function pluralKind(label: string): string {
  if (!label || label.endsWith(" (CRD)")) return label;
  if (/[^aeiou]y$/i.test(label)) return `${label.slice(0, -1)}ies`;
  if (/(?:s|x|z|ch|sh)$/i.test(label)) return `${label}es`;
  return `${label}s`;
}

/* ------------------------------------------------------------------ *
 * Formatting helpers (quantities, selectors, cron, tones)
 * ------------------------------------------------------------------ */

export function toneColor(tone: string): string {
  switch (tone) {
    case "green":
      return "var(--green)";
    case "coral":
      return "var(--coral)";
    case "amber":
      return "var(--amber)";
    case "teal":
      return "var(--teal)";
    case "lav":
      return "var(--lav)";
    case "violet":
      return "var(--violet)";
    default:
      return "var(--fog)";
  }
}

export function abbreviateAccessMode(mode: string): string {
  switch (mode) {
    case "ReadWriteOnce":
      return "RWO";
    case "ReadOnlyMany":
      return "ROX";
    case "ReadWriteMany":
      return "RWX";
    case "ReadWriteOncePod":
      return "RWOP";
    default:
      return mode;
  }
}

export function formatSelector(selector: Record<string, unknown> | undefined): string {
  if (!selector) return "—";
  if ("matchLabels" in selector || "matchExpressions" in selector) {
    const parts: string[] = [];
    const matchLabels = asStringRecord(selector.matchLabels);
    for (const [key, value] of Object.entries(matchLabels).sort(([a], [b]) => a.localeCompare(b))) {
      parts.push(`${key}=${value}`);
    }
    for (const raw of asArray(selector.matchExpressions)) {
      const expr = asRecord(raw);
      const key = asString(expr.key);
      const operator = asString(expr.operator);
      const values = asArray(expr.values).map((v) => asString(v));
      if (!key) continue;
      if (operator === "In") parts.push(`${key} In [${values.join(", ")}]`);
      else if (operator === "NotIn") parts.push(`${key} NotIn [${values.join(", ")}]`);
      else if (operator === "Exists") parts.push(key);
      else if (operator === "DoesNotExist") parts.push(`!${key}`);
      else parts.push(`${key} ${operator} ${values.join(", ")}`.trim());
    }
    return parts.length > 0 ? parts.join(", ") : "{}";
  }
  const flat = asStringRecord(selector);
  const entries = Object.entries(flat).sort(([a], [b]) => a.localeCompare(b));
  return entries.length > 0 ? entries.map(([k, v]) => `${k}=${v}`).join(", ") : "{}";
}

const WEEKDAYS: Record<string, string> = {
  "0": "Sunday",
  "7": "Sunday",
  "1": "Monday",
  "2": "Tuesday",
  "3": "Wednesday",
  "4": "Thursday",
  "5": "Friday",
  "6": "Saturday",
  SUN: "Sunday",
  MON: "Monday",
  TUE: "Tuesday",
  WED: "Wednesday",
  THU: "Thursday",
  FRI: "Friday",
  SAT: "Saturday",
};

const MONTHS = ["", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function pad2(value: string): string {
  return value.padStart(2, "0");
}

function isInt(value: string): boolean {
  return /^\d+$/.test(value);
}

export function describeCron(expr: string): string {
  const trimmed = expr.trim();
  if (!trimmed) return "—";
  switch (trimmed.toLowerCase()) {
    case "@yearly":
    case "@annually":
      return "Yearly (Jan 1 at 00:00)";
    case "@monthly":
      return "Monthly (day 1 at 00:00)";
    case "@weekly":
      return "Every Sunday at 00:00";
    case "@daily":
    case "@midnight":
      return "Daily at 00:00";
    case "@hourly":
      return "Every hour";
    default:
      break;
  }

  const fields = trimmed.split(/\s+/);
  if (fields.length !== 5) return trimmed;
  const [min, hour, dom, month, dow] = fields;

  if (hour === "*" && dom === "*" && month === "*" && dow === "*") {
    if (min === "*" || min === "*/1") return "Every minute";
    const step = /^\*\/(\d+)$/.exec(min);
    if (step) return `Every ${step[1]} minutes`;
    if (isInt(min)) return min === "0" ? "Every hour" : `Hourly at :${pad2(min)}`;
  }

  if (dom === "*" && month === "*" && dow === "*") {
    const hourStep = /^\*\/(\d+)$/.exec(hour);
    if (hourStep && isInt(min)) {
      const n = Number(hourStep[1]);
      const base = n === 1 ? "Every hour" : `Every ${n} hours`;
      return min === "0" ? base : `${base} at :${pad2(min)}`;
    }
    if (isInt(min) && isInt(hour)) {
      return `Daily at ${pad2(hour)}:${pad2(min)}`;
    }
  }

  if (dom === "*" && month === "*" && isInt(min) && isInt(hour)) {
    const time = `${pad2(hour)}:${pad2(min)}`;
    if (dow === "1-5" || dow.toUpperCase() === "MON-FRI") return `Weekdays at ${time}`;
    if (dow === "0,6" || dow === "6,0" || dow === "6-7" || dow.toUpperCase() === "SAT,SUN") {
      return `Weekends at ${time}`;
    }
    const dayName = WEEKDAYS[dow.toUpperCase()];
    if (dayName) return `Every ${dayName} at ${time}`;
  }

  if (month === "*" && dow === "*" && isInt(min) && isInt(hour) && isInt(dom)) {
    return `Monthly on day ${dom} at ${pad2(hour)}:${pad2(min)}`;
  }

  if (dow === "*" && isInt(min) && isInt(hour) && isInt(dom) && isInt(month)) {
    const monthName = MONTHS[Number(month)];
    if (monthName) return `Yearly on ${monthName} ${dom} at ${pad2(hour)}:${pad2(min)}`;
  }

  return trimmed;
}

const BYTE_UNITS: Record<string, number> = {
  "": 1,
  k: 1e3,
  M: 1e6,
  G: 1e9,
  T: 1e12,
  P: 1e15,
  E: 1e18,
  Ki: 1024,
  Mi: 1024 ** 2,
  Gi: 1024 ** 3,
  Ti: 1024 ** 4,
  Pi: 1024 ** 5,
  Ei: 1024 ** 6,
};

function parseKubeBytes(raw: string): number | null {
  const match = /^(\d+(?:\.\d+)?)\s*(Ki|Mi|Gi|Ti|Pi|Ei|k|M|G|T|P|E)?$/.exec(raw.trim());
  if (!match) return null;
  const value = Number(match[1]);
  const unit = match[2] ?? "";
  const mult = BYTE_UNITS[unit];
  return Number.isFinite(value) && mult ? value * mult : null;
}

function parseKubeCpuMillis(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.endsWith("m")) {
    const v = Number(trimmed.slice(0, -1));
    return Number.isFinite(v) ? v : null;
  }
  if (trimmed.endsWith("n")) {
    const v = Number(trimmed.slice(0, -1));
    return Number.isFinite(v) ? v / 1_000_000 : null;
  }
  const v = Number(trimmed);
  return Number.isFinite(v) ? v * 1000 : null;
}

function formatCpuMillis(millis: number): string {
  if (millis >= 1000 && millis % 1000 === 0) {
    const cores = millis / 1000;
    return `${cores} cpu${cores === 1 ? "" : "s"}`;
  }
  if (millis >= 1000) return `${(millis / 1000).toFixed(1)} cpus`;
  return `${Math.round(millis)}m`;
}

function formatBinaryBytes(bytes: number): string {
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kib = bytes / 1024;
  if (kib < 1024) return `${kib < 10 ? kib.toFixed(1) : Math.round(kib)} KiB`;
  const mib = kib / 1024;
  if (mib < 1024) return `${mib < 10 ? mib.toFixed(1) : Math.round(mib)} MiB`;
  const gib = mib / 1024;
  if (gib < 1024) return `${gib < 10 ? gib.toFixed(1) : Math.round(gib)} GiB`;
  return `${(gib / 1024).toFixed(1)} TiB`;
}

function parseNumericQuantity(raw: string): number | null {
  const cpu = parseKubeCpuMillis(raw);
  if (cpu != null && raw.trim().endsWith("m")) return cpu;
  const bytes = parseKubeBytes(raw);
  if (bytes != null) return bytes;
  const num = Number(raw);
  return Number.isFinite(num) ? num : null;
}

function quotaUsagePct(used: string, hard: string): number | null {
  const u = parseNumericQuantity(used);
  const h = parseNumericQuantity(hard);
  if (u == null || h == null || h <= 0) return null;
  return Math.round((u / h) * 1000) / 10;
}

/* ------------------------------------------------------------------ *
 * Condition & Pod status helpers
 * ------------------------------------------------------------------ */

interface ParsedCondition {
  type: string;
  status: string;
  reason: string;
  message: string;
  lastTransitionTime: string;
}

function readConditions(obj: Record<string, unknown>): ParsedCondition[] {
  const status = asRecord(obj.status);
  return asArray(status.conditions).map((entry) => {
    const rec = asRecord(entry);
    return {
      type: asString(rec.type),
      status: asString(rec.status),
      reason: asString(rec.reason),
      message: asString(rec.message),
      lastTransitionTime: asString(rec.lastTransitionTime || rec.lastUpdateTime),
    };
  });
}

const CONTAINER_ERROR_REASONS = new Set([
  "CrashLoopBackOff",
  "ImagePullBackOff",
  "ErrImagePull",
  "InvalidImageName",
  "CreateContainerConfigError",
  "CreateContainerError",
  "RunContainerError",
  "OOMKilled",
]);

interface PodContainerProblem {
  container: string;
  reason: string;
  message: string;
  exitCode: number | null;
  isInit: boolean;
}

function inspectPodContainerProblem(obj: Record<string, unknown>): PodContainerProblem | null {
  const status = asRecord(obj.status);
  const scan = (list: unknown[], isInit: boolean): PodContainerProblem | null => {
    for (const item of list) {
      const rec = asRecord(item);
      const name = asString(rec.name, "container");
      const state = asRecord(rec.state);
      const waiting = asRecord(state.waiting);
      const waitReason = asString(waiting.reason);
      if (waitReason && CONTAINER_ERROR_REASONS.has(waitReason)) {
        const lastTerm = asRecord(asRecord(rec.lastState).terminated);
        return {
          container: name,
          reason: waitReason,
          message: asString(waiting.message),
          exitCode: asNumber(lastTerm.exitCode),
          isInit,
        };
      }
      const terminated = asRecord(state.terminated);
      const termReason = asString(terminated.reason);
      const exitCode = asNumber(terminated.exitCode);
      if (termReason && (termReason === "OOMKilled" || (termReason === "Error" && exitCode !== 0))) {
        return {
          container: name,
          reason: termReason,
          message: asString(terminated.message),
          exitCode,
          isInit,
        };
      }
    }
    return null;
  };
  return scan(asArray(status.initContainerStatuses), true) ?? scan(asArray(status.containerStatuses), false);
}

/* ------------------------------------------------------------------ *
 * Headline Object State
 * ------------------------------------------------------------------ */

export function objectState(detail: KubeObjectDetail): { label: string; tone: string } {
  const kind = normalizeKubeKind(detail.kind);
  const obj = detail.object;
  const meta = asRecord(obj.metadata);
  const spec = asRecord(obj.spec);
  const status = asRecord(obj.status);
  const conditions = readConditions(obj);

  if (meta.deletionTimestamp) {
    return { label: "Terminating", tone: "amber" };
  }

  switch (kind) {
    case "Pod": {
      const problem = inspectPodContainerProblem(obj);
      if (problem) {
        return {
          label: problem.isInit ? `Init:${problem.reason}` : problem.reason,
          tone: "coral",
        };
      }
      for (const item of [...asArray(status.initContainerStatuses), ...asArray(status.containerStatuses)]) {
        const waitReason = asString(asRecord(asRecord(asRecord(item).state).waiting).reason);
        if (waitReason === "ContainerCreating" || waitReason === "PodInitializing") {
          return { label: waitReason, tone: "amber" };
        }
      }
      const phase = asString(status.phase, "Unknown");
      if (phase === "Running") return { label: "Running", tone: "green" };
      if (phase === "Succeeded") return { label: "Succeeded", tone: "teal" };
      if (phase === "Failed") return { label: "Failed", tone: "coral" };
      if (phase === "Pending") return { label: "Pending", tone: "amber" };
      return { label: phase, tone: "neutral" };
    }

    case "Deployment":
    case "StatefulSet":
    case "ReplicaSet": {
      const desired =
        asNumber(spec.replicas) ?? (kind === "ReplicaSet" ? (asNumber(status.replicas) ?? 0) : 1);
      const ready = asNumber(status.readyReplicas) ?? 0;
      const available = asNumber(status.availableReplicas);
      const updated = asNumber(status.updatedReplicas);
      if (desired === 0) return { label: "Scaled to 0", tone: "neutral" };
      const allReady =
        ready >= desired &&
        (available == null || available >= desired) &&
        (updated == null || updated >= desired);
      if (allReady) return { label: "Healthy", tone: "green" };
      if (conditions.some((c) => c.type === "ReplicaFailure" && c.status === "True")) {
        return { label: "Degraded", tone: "coral" };
      }
      if (
        updated != null &&
        updated < desired &&
        conditions.some((c) => c.type === "Progressing" && c.status === "True")
      ) {
        return { label: "Progressing", tone: "amber" };
      }
      return { label: "Degraded", tone: "amber" };
    }

    case "DaemonSet": {
      const desired = asNumber(status.desiredNumberScheduled) ?? 0;
      const ready = asNumber(status.numberReady) ?? 0;
      const misscheduled = asNumber(status.numberMisscheduled) ?? 0;
      if (desired === 0) return { label: "Scaled to 0", tone: "neutral" };
      if (ready >= desired && misscheduled === 0) return { label: "Healthy", tone: "green" };
      return { label: "Degraded", tone: "amber" };
    }

    case "Job": {
      if (asBool(spec.suspend) === true) return { label: "Suspended", tone: "neutral" };
      if (conditions.some((c) => c.type === "Complete" && c.status === "True")) {
        return { label: "Succeeded", tone: "teal" };
      }
      if (conditions.some((c) => c.type === "Failed" && c.status === "True")) {
        return { label: "Failed", tone: "coral" };
      }
      if (conditions.some((c) => c.type === "Suspended" && c.status === "True")) {
        return { label: "Suspended", tone: "neutral" };
      }
      const succeeded = asNumber(status.succeeded) ?? 0;
      const failed = asNumber(status.failed) ?? 0;
      const active = asNumber(status.active) ?? 0;
      const completions = asNumber(spec.completions) ?? 1;
      if (failed > 0 && active === 0) return { label: "Failed", tone: "coral" };
      if (succeeded >= completions && completions > 0) return { label: "Succeeded", tone: "teal" };
      if (active > 0) return { label: "Active", tone: "green" };
      return { label: "Pending", tone: "amber" };
    }

    case "CronJob":
      return asBool(spec.suspend) === true
        ? { label: "Suspended", tone: "neutral" }
        : { label: "Active", tone: "green" };

    case "Ingress": {
      const health = detail.related.backendHealth;
      if (health.some((b) => !b.exists)) return { label: "Missing Backend", tone: "coral" };
      if (health.some((b) => b.totalEndpoints === 0 || b.readyEndpoints === 0)) {
        return { label: "Degraded", tone: "amber" };
      }
      return { label: "Healthy", tone: "green" };
    }

    case "Service": {
      const svcType = asString(spec.type, "ClusterIP");
      const clusterIP = asString(spec.clusterIP);
      if (svcType === "ExternalName") return { label: "ExternalName", tone: "lav" };
      const hasSelector = Object.keys(asRecord(spec.selector)).length > 0;
      if (hasSelector) {
        const total = detail.related.endpoints.length;
        const ready = detail.related.endpoints.filter((e) => e.ready).length;
        if (total === 0) return { label: "0/0 Endpoints", tone: "amber" };
        if (ready === 0) return { label: `0/${total} Endpoints`, tone: "amber" };
      }
      if (clusterIP === "None") return { label: "Headless", tone: "neutral" };
      if (svcType === "LoadBalancer") return { label: "LoadBalancer", tone: "teal" };
      if (svcType === "NodePort") return { label: "NodePort", tone: "teal" };
      return { label: "ClusterIP", tone: "teal" };
    }

    case "ConfigMap":
    case "Secret":
      return asBool(obj.immutable) === true
        ? { label: "Immutable", tone: "violet" }
        : { label: "Active", tone: "green" };

    case "PVC": {
      const phase = asString(status.phase, "Pending");
      if (phase === "Bound") return { label: "Bound", tone: "green" };
      if (phase === "Pending") return { label: "Pending", tone: "amber" };
      if (phase === "Lost") return { label: "Lost", tone: "coral" };
      return { label: phase, tone: "neutral" };
    }

    case "PV": {
      const phase = asString(status.phase, "Available");
      if (phase === "Bound") return { label: "Bound", tone: "green" };
      if (phase === "Available") return { label: "Available", tone: "teal" };
      if (phase === "Released") return { label: "Released", tone: "amber" };
      if (phase === "Failed") return { label: "Failed", tone: "coral" };
      return { label: phase, tone: "neutral" };
    }

    case "HPA": {
      const degraded = conditions.some(
        (c) => (c.type === "ScalingActive" || c.type === "AbleToScale") && c.status === "False",
      );
      return degraded ? { label: "Degraded", tone: "amber" } : { label: "Active", tone: "green" };
    }

    case "PDB": {
      const expected = asNumber(status.expectedPods) ?? 0;
      const current = asNumber(status.currentHealthy) ?? 0;
      const desired = asNumber(status.desiredHealthy) ?? 0;
      if (expected > 0 && current < desired) return { label: "Degraded", tone: "amber" };
      return { label: "Healthy", tone: "green" };
    }

    case "Namespace": {
      const phase = asString(status.phase, "Active");
      return phase === "Active"
        ? { label: "Active", tone: "green" }
        : { label: phase, tone: phase === "Terminating" ? "amber" : "neutral" };
    }

    case "Node": {
      const readyCond = conditions.find((c) => c.type === "Ready");
      if (readyCond && readyCond.status !== "True") return { label: "NotReady", tone: "coral" };
      if (asBool(spec.unschedulable) === true) return { label: "SchedulingDisabled", tone: "amber" };
      return { label: "Ready", tone: "green" };
    }

    case "NetworkPolicy":
    case "StorageClass":
    case "ResourceQuota":
    case "LimitRange":
    case "ServiceAccount":
    case "Role":
    case "ClusterRole":
    case "RoleBinding":
    case "ClusterRoleBinding":
      return { label: "Active", tone: "green" };

    default: {
      const readyCond = conditions.find((c) => c.type === "Ready" || c.type === "Available");
      if (readyCond) {
        if (readyCond.status === "True") return { label: "Ready", tone: "green" };
        if (readyCond.status === "False") return { label: "NotReady", tone: "coral" };
      }
      const phase = asString(status.phase || status.state);
      if (phase) {
        const lower = phase.toLowerCase();
        if (["ready", "running", "active", "bound", "healthy", "synced"].includes(lower)) {
          return { label: phase, tone: "green" };
        }
        if (["failed", "error", "degraded", "lost"].includes(lower)) {
          return { label: phase, tone: "coral" };
        }
        if (["pending", "progressing", "waiting"].includes(lower)) {
          return { label: phase, tone: "amber" };
        }
        return { label: phase, tone: "neutral" };
      }
      return { label: "Active", tone: "neutral" };
    }
  }
}

/* ------------------------------------------------------------------ *
 * Header KPI Stats (4-6 per kind)
 * ------------------------------------------------------------------ */

export interface HeaderStat {
  k: string;
  v: string;
  small?: string;
  color?: string;
  bar?: string[];
  tip?: string;
}

function replicaBar(ready: number, desired: number, okColor = "green", pendingColor = "amber"): string[] {
  const total = Math.min(Math.max(desired, ready, 0), 8);
  if (total === 0) return [];
  const ok = Math.min(ready, total);
  return Array.from({ length: total }, (_, idx) => (idx < ok ? okColor : pendingColor));
}

function extractNodeRoles(labels: Record<string, string>): string[] {
  const roles: string[] = [];
  for (const key of Object.keys(labels)) {
    if (key.startsWith("node-role.kubernetes.io/")) {
      const role = key.slice("node-role.kubernetes.io/".length);
      if (role) roles.push(role);
    }
  }
  return roles.sort();
}

function sumPodRequests(spec: Record<string, unknown>): { cpuMillis: number; memBytes: number } {
  let cpuMillis = 0;
  let memBytes = 0;
  for (const raw of asArray(spec.containers)) {
    const req = asRecord(asRecord(asRecord(raw).resources).requests);
    const cpu = parseKubeCpuMillis(asString(req.cpu));
    const mem = parseKubeBytes(asString(req.memory));
    if (cpu != null) cpuMillis += cpu;
    if (mem != null) memBytes += mem;
  }
  return { cpuMillis, memBytes };
}

export function buildHeaderStats(detail: KubeObjectDetail): HeaderStat[] {
  const kind = normalizeKubeKind(detail.kind);
  const obj = detail.object;
  const meta = asRecord(obj.metadata);
  const spec = asRecord(obj.spec);
  const status = asRecord(obj.status);
  const labels = asStringRecord(meta.labels);
  const annotations = asStringRecord(meta.annotations);
  const createdAt = asString(meta.creationTimestamp) || null;
  const state = objectState(detail);

  switch (kind) {
    case "Pod": {
      const appStatuses = asArray(status.containerStatuses).map(asRecord);
      const initStatuses = asArray(status.initContainerStatuses).map(asRecord);
      const specContainers = asArray(spec.containers);
      const total = appStatuses.length || specContainers.length;
      const ready = appStatuses.filter((c) => asBool(c.ready) === true).length;
      const restarts = appStatuses.reduce((sum, c) => sum + (asNumber(c.restartCount) ?? 0), 0);
      const initDone = initStatuses.filter(
        (c) => asNumber(asRecord(asRecord(c.state).terminated).exitCode) === 0,
      ).length;
      const qos = asString(status.qosClass);
      const phase = asString(status.phase, "Unknown");
      const nodeName = asString(spec.nodeName);
      const hostIP = asString(status.hostIP);
      const podIP = asString(status.podIP);
      const restartPolicy = asString(spec.restartPolicy, "Always");
      const { cpuMillis, memBytes } = sumPodRequests(spec);

      const stats: HeaderStat[] = [
        {
          k: state.label === phase ? "Phase" : "State",
          v: state.label,
          small: qos ? `QoS: ${qos}` : `phase: ${phase}`,
          color: toneColor(state.tone),
          tip: "Current Pod phase or container waiting reason, and Quality of Service class.",
        },
        {
          k: "Containers",
          v: `${ready} / ${total}`,
          small: initStatuses.length
            ? `${initDone}/${initStatuses.length} init succeeded`
            : ready === total && total > 0
              ? "all ready"
              : "not all ready",
          tip: "Ready app containers out of total app containers.",
        },
        {
          k: "Restarts",
          v: restarts > 0 ? `↻ ${restarts}` : "0",
          small: `policy: ${restartPolicy}`,
          color: restarts > 0 ? "var(--coral)" : undefined,
          tip: "Total container restarts across this Pod.",
        },
        {
          k: "Node",
          v: nodeName || "unscheduled",
          small: hostIP || "—",
          tip: "Cluster node where this Pod is scheduled.",
        },
        {
          k: "Pod IP",
          v: podIP || "—",
          small: asBool(spec.hostNetwork) ? "hostNetwork" : "cluster network",
          tip: "IP address assigned to this Pod inside the cluster.",
        },
      ];
      if (cpuMillis > 0 || memBytes > 0) {
        stats.push({
          k: "Requests",
          v: `${cpuMillis > 0 ? formatCpuMillis(cpuMillis) : "—"} / ${memBytes > 0 ? formatBinaryBytes(memBytes) : "—"}`,
          small: "CPU / Memory",
          tip: "Sum of CPU and memory requests declared by app containers.",
        });
      } else {
        stats.push({
          k: "Age",
          v: relativeAge(createdAt),
          small: "since creation",
          tip: "Elapsed time since this Pod was created.",
        });
      }
      return stats;
    }

    case "Deployment": {
      const desired = asNumber(spec.replicas) ?? 1;
      const ready = asNumber(status.readyReplicas) ?? 0;
      const updated = asNumber(status.updatedReplicas) ?? 0;
      const available = asNumber(status.availableReplicas) ?? 0;
      const unavailable = asNumber(status.unavailableReplicas) ?? Math.max(0, desired - available);
      const strategy = asRecord(spec.strategy);
      const strategyType = asString(strategy.type, "RollingUpdate");
      const rolling = asRecord(strategy.rollingUpdate);
      const rev = annotations["deployment.kubernetes.io/revision"];
      const sel = formatSelector(asRecord(spec.selector));
      return [
        {
          k: "Replicas",
          v: `${ready} / ${desired}`,
          small: desired === 0 ? "scaled down" : "ready",
          bar: replicaBar(ready, desired),
          tip: "Ready replicas versus desired replica count.",
        },
        {
          k: "Updated",
          v: `${updated} / ${desired}`,
          small: rev ? `revision #${rev}` : "template revision",
          tip: "Replicas running the latest Pod template.",
        },
        {
          k: "Available",
          v: String(available),
          small: `${unavailable} unavailable`,
          color: unavailable > 0 ? "var(--amber)" : undefined,
          tip: "Replicas available for at least minReadySeconds.",
        },
        {
          k: "Strategy",
          v: strategyType,
          small:
            strategyType === "RollingUpdate"
              ? `surge ${asString(rolling.maxSurge, "25%")} · unavail ${asString(rolling.maxUnavailable, "25%")}`
              : "replace all at once",
          tip: "Rollout update strategy.",
        },
        {
          k: "Selector",
          v: sel,
          small: `${Object.keys(asRecord(asRecord(spec.selector).matchLabels)).length} matchLabel(s)`,
          tip: "Label selector matching owned Pods.",
        },
        {
          k: "Age",
          v: relativeAge(createdAt),
          small: detail.related.replicaSets.length
            ? `${detail.related.replicaSets.length} revision(s)`
            : undefined,
          tip: "Time since Deployment creation.",
        },
      ];
    }

    case "StatefulSet": {
      const desired = asNumber(spec.replicas) ?? 1;
      const ready = asNumber(status.readyReplicas) ?? 0;
      const serviceName = asString(spec.serviceName, "—");
      const podPolicy = asString(spec.podManagementPolicy, "OrderedReady");
      const updateStrategy = asRecord(spec.updateStrategy);
      const updateType = asString(updateStrategy.type, "RollingUpdate");
      const partition = asNumber(asRecord(updateStrategy.rollingUpdate).partition);
      const vcts = asArray(spec.volumeClaimTemplates);
      const firstVct = vcts.length > 0 ? asRecord(vcts[0]) : null;
      const firstSize = firstVct
        ? asString(asRecord(asRecord(asRecord(firstVct.spec).resources).requests).storage)
        : "";
      return [
        {
          k: "Replicas",
          v: `${ready} / ${desired}`,
          small: desired === 0 ? "scaled down" : "ready",
          bar: replicaBar(ready, desired),
          tip: "Ready ordinal Pods versus desired replicas.",
        },
        {
          k: "Service Name",
          v: serviceName,
          small: "headless DNS",
          tip: "Governing headless Service providing stable Pod hostnames.",
        },
        {
          k: "Pod Policy",
          v: podPolicy,
          small: desired > 0 ? `ordinals 0..${desired - 1}` : "0 pods",
          tip: "Whether Pods launch in strict ordinal order or in parallel.",
        },
        {
          k: "Update",
          v: updateType,
          small: partition != null ? `partition: ${partition}` : "all ordinals",
          tip: "StatefulSet update strategy and canary partition ordinal.",
        },
        {
          k: "Claim Templates",
          v: String(vcts.length),
          small: firstSize ? `${firstSize} per ordinal` : "ephemeral only",
          tip: "volumeClaimTemplates provisioned per Pod ordinal.",
        },
      ];
    }

    case "DaemonSet": {
      const desired = asNumber(status.desiredNumberScheduled) ?? 0;
      const ready = asNumber(status.numberReady) ?? 0;
      const updated = asNumber(status.updatedNumberScheduled) ?? 0;
      const misscheduled = asNumber(status.numberMisscheduled) ?? 0;
      const updateStrategy = asRecord(spec.updateStrategy);
      const updateType = asString(updateStrategy.type, "RollingUpdate");
      const maxUnavail = asString(asRecord(updateStrategy.rollingUpdate).maxUnavailable, "1");
      const tolerations = asArray(asRecord(asRecord(spec.template).spec).tolerations);
      return [
        {
          k: "Desired",
          v: String(desired),
          small: "eligible nodes",
          tip: "Nodes that should run this DaemonSet Pod.",
        },
        {
          k: "Ready",
          v: `${ready} / ${desired}`,
          small: `${misscheduled} misscheduled`,
          bar: replicaBar(ready, desired),
          tip: "Nodes with a Ready DaemonSet Pod.",
        },
        {
          k: "Updated",
          v: String(updated),
          small: updateType,
          tip: "Nodes running the current Pod template.",
        },
        {
          k: "Max Unavail",
          v: maxUnavail,
          small: "update throttle",
          tip: "Maximum nodes allowed unavailable during rolling update.",
        },
        {
          k: "Tolerations",
          v: String(tolerations.length),
          small: tolerations.length
            ? asString(asRecord(tolerations[0]).key, "wildcard").split("/").pop()
            : "none",
          tip: "Taint tolerations configured on the Pod template.",
        },
      ];
    }

    case "ReplicaSet": {
      const desired = asNumber(spec.replicas) ?? asNumber(status.replicas) ?? 0;
      const ready = asNumber(status.readyReplicas) ?? 0;
      const fullyLabeled = asNumber(status.fullyLabeledReplicas) ?? 0;
      const available = asNumber(status.availableReplicas) ?? 0;
      const ownerRefs = asArray(meta.ownerReferences).map(asRecord);
      const owner = ownerRefs[0];
      return [
        {
          k: "Replicas",
          v: `${ready} / ${desired}`,
          small: desired === 0 ? "scaled down" : "ready",
          bar: replicaBar(ready, desired),
          tip: "Ready Pods versus desired ReplicaSet count.",
        },
        {
          k: "Fully Labeled",
          v: String(fullyLabeled),
          small: `available: ${available}`,
          tip: "Pods matching the full template label set.",
        },
        {
          k: "Controller",
          v: owner ? `${asString(owner.kind)}/${asString(owner.name)}` : "Standalone",
          small: owner ? "managed owner" : "no Deployment owner",
          tip: "Parent controller managing this ReplicaSet.",
        },
        {
          k: "Selector",
          v: formatSelector(asRecord(spec.selector)),
          small: `age ${relativeAge(createdAt)}`,
          tip: "Label selector matching owned Pods.",
        },
      ];
    }

    case "Job": {
      const completions = asNumber(spec.completions) ?? 1;
      const parallelism = asNumber(spec.parallelism) ?? 1;
      const backoffLimit = asNumber(spec.backoffLimit) ?? 6;
      const ttl = asNumber(spec.ttlSecondsAfterFinished);
      const mode = asString(spec.completionMode, "NonIndexed");
      const succeeded = asNumber(status.succeeded) ?? 0;
      const failed = asNumber(status.failed) ?? 0;
      const startTime = asString(status.startTime);
      const completionTime = asString(status.completionTime);
      let durationNote = state.label === "Failed" ? "check Events / Pods" : "in progress";
      if (startTime && completionTime) {
        const ms = new Date(completionTime).getTime() - new Date(startTime).getTime();
        if (Number.isFinite(ms) && ms >= 0) durationNote = `completed in ${compactDuration(ms)}`;
      }
      const barColor = state.label === "Failed" ? "coral" : "teal";
      const bar =
        state.label === "Failed"
          ? Array.from({ length: Math.min(Math.max(failed, 1), 8) }, () => "coral")
          : replicaBar(succeeded, completions, barColor, "amber");
      return [
        {
          k: "Status",
          v: state.label,
          small: durationNote,
          color: toneColor(state.tone),
          tip: "Overall Job execution status and elapsed duration.",
        },
        {
          k: "Completions",
          v: `${succeeded} / ${completions}`,
          small: `${mode} mode`,
          bar,
          tip: "Successful completions out of desired completions.",
        },
        {
          k: "Parallelism",
          v: String(parallelism),
          small: "max concurrent pods",
          tip: "Maximum Pods that can run in parallel.",
        },
        {
          k: "Backoff Limit",
          v: String(backoffLimit),
          small: `${failed} failed attempt${failed === 1 ? "" : "s"}`,
          color: failed > 0 ? "var(--coral)" : undefined,
          tip: "Retries permitted before marking the Job failed.",
        },
        {
          k: "TTL Cleanup",
          v: ttl != null ? `${ttl}s` : "None",
          small: ttl != null ? "auto-delete after finish" : "kept until deleted",
          tip: "Automatic deletion delay after completion.",
        },
      ];
    }

    case "CronJob": {
      const schedule = asString(spec.schedule, "—");
      const suspended = asBool(spec.suspend) === true;
      const concurrency = asString(spec.concurrencyPolicy, "Allow");
      const activeJobs = asArray(status.active).length;
      const lastSchedule = asString(status.lastScheduleTime) || null;
      const succLimit = asNumber(spec.successfulJobsHistoryLimit) ?? 3;
      const failLimit = asNumber(spec.failedJobsHistoryLimit) ?? 1;
      return [
        {
          k: "Schedule",
          v: schedule,
          small: describeCron(schedule),
          tip: "Cron schedule expression and plain-language summary.",
        },
        {
          k: "State",
          v: suspended ? "Suspended" : "Active",
          small: `suspend: ${suspended}`,
          color: suspended ? "var(--fog)" : "var(--green)",
          tip: "Whether scheduled Job creation is active or paused.",
        },
        {
          k: "Active Jobs",
          v: String(activeJobs),
          small: `policy: ${concurrency}`,
          tip: "Currently running Jobs and concurrency policy.",
        },
        {
          k: "Last Scheduled",
          v: lastSchedule ? `${relativeAge(lastSchedule)} ago` : "never",
          small: detail.related.jobs.length ? `${detail.related.jobs.length} recorded run(s)` : "—",
          tip: "Time elapsed since the most recent scheduled run.",
        },
        {
          k: "History Limits",
          v: `${succLimit} ok / ${failLimit} fail`,
          small: asString(spec.timeZone) || "controller timezone",
          tip: "Retained successful and failed Job history counts.",
        },
      ];
    }

    case "Ingress": {
      const className =
        asString(spec.ingressClassName) || annotations["kubernetes.io/ingress.class"] || "default";
      const lbIngress = asArray(asRecord(status.loadBalancer).ingress).map(asRecord);
      const addr = lbIngress.map((i) => asString(i.ip || i.hostname)).filter(Boolean)[0] ?? "";
      const rules = asArray(spec.rules).map(asRecord);
      const hosts = rules.map((r) => asString(r.host, "*"));
      const totalPaths = rules.reduce((sum, r) => sum + asArray(asRecord(r.http).paths).length, 0);
      const broken = detail.related.backendHealth.filter((b) => !b.exists).length;
      const tls = asArray(spec.tls).map(asRecord);
      const tlsSecrets = tls.map((t) => asString(t.secretName)).filter(Boolean);
      return [
        {
          k: "Class",
          v: className,
          small: "ingressClassName",
          tip: "Ingress controller class handling this Ingress.",
        },
        {
          k: "Address",
          v: addr || "Pending",
          small: addr ? "load balancer" : "awaiting controller",
          tip: "External IP or hostname assigned by the Ingress controller.",
        },
        {
          k: "Hosts",
          v: String(hosts.length),
          small: hosts.slice(0, 2).join(" · ") || "wildcard",
          tip: "Configured virtual hosts.",
        },
        {
          k: "Paths",
          v: String(totalPaths),
          small: broken > 0 ? `${broken} broken backend${broken === 1 ? "" : "s"}` : "all backends valid",
          color: broken > 0 ? "var(--coral)" : undefined,
          tip: "Total HTTP path rules and backend validation status.",
        },
        {
          k: "TLS",
          v: tls.length ? `${tls.length} cert${tls.length === 1 ? "" : "s"}` : "None",
          small: tlsSecrets.length ? tlsSecrets.slice(0, 2).join(", ") : "HTTP only",
          color: tls.length ? "var(--teal)" : undefined,
          tip: "TLS certificates bound to this Ingress.",
        },
      ];
    }

    case "Service": {
      const svcType = asString(spec.type, "ClusterIP");
      const clusterIP = asString(spec.clusterIP, "None");
      const ports = asArray(spec.ports).map(asRecord);
      const portSummary =
        ports.length === 0
          ? "—"
          : ports.length === 1
            ? `${asString(ports[0].port)} → ${asString(ports[0].targetPort || ports[0].port)}`
            : `${ports.length} ports`;
      const protos = [...new Set(ports.map((p) => asString(p.protocol, "TCP")))].join(", ");
      const eps = detail.related.endpoints;
      const readyEps = eps.filter((e) => e.ready).length;
      const isExt = svcType === "ExternalName";
      return [
        {
          k: "Type",
          v: svcType,
          small: isExt
            ? "DNS CNAME alias"
            : clusterIP === "None"
              ? "headless service"
              : svcType === "ClusterIP"
                ? "internal VIP"
                : svcType === "NodePort"
                  ? "node-level port"
                  : "external LB",
          color: isExt ? "var(--lav)" : undefined,
          tip: "Kubernetes Service exposure type.",
        },
        isExt
          ? {
              k: "External Name",
              v: asString(spec.externalName, "—"),
              small: "resolved by CoreDNS",
              tip: "CNAME target returned by cluster DNS.",
            }
          : {
              k: "Cluster IP",
              v: clusterIP,
              small: asString(spec.ipFamilyPolicy, "SingleStack"),
              tip: "Cluster-internal virtual IP address.",
            },
        {
          k: "Ports",
          v: portSummary,
          small: protos || "no ports",
          tip: "Service port to target container port mapping.",
        },
        {
          k: "Endpoints",
          v: isExt ? "N/A" : `${readyEps} / ${eps.length}`,
          small: isExt
            ? "no selector"
            : eps.length === 0
              ? "no pods matched"
              : readyEps === eps.length
                ? "all ready"
                : `${eps.length - readyEps} not ready`,
          color: isExt
            ? undefined
            : readyEps === 0
              ? "var(--amber)"
              : readyEps === eps.length
                ? "var(--green)"
                : "var(--amber)",
          tip: "Ready backend endpoints out of total EndpointSlice addresses.",
        },
        {
          k: "Session Affinity",
          v: asString(spec.sessionAffinity, "None"),
          small: asString(spec.internalTrafficPolicy, "Cluster"),
          tip: "Client session stickiness and internal traffic routing policy.",
        },
      ];
    }

    case "NetworkPolicy": {
      const types = asArray(spec.policyTypes).map((t) => asString(t));
      const effectiveTypes = types.length ? types : ["Ingress"];
      const sel = formatSelector(asRecord(spec.podSelector));
      const ingressRules = asArray(spec.ingress);
      const egressRules = asArray(spec.egress);
      const hasIngress = effectiveTypes.includes("Ingress");
      const hasEgress = effectiveTypes.includes("Egress");
      return [
        {
          k: "Policy Types",
          v: effectiveTypes.join(", "),
          small: hasIngress && hasEgress ? "both directions isolated" : "single direction",
          tip: "Traffic directions restricted by this NetworkPolicy.",
        },
        {
          k: "Pod Selector",
          v: sel === "{}" ? "{} (All Pods)" : sel,
          small: sel === "{}" ? "namespace-wide" : "selected pods",
          color: sel === "{}" ? "var(--amber)" : undefined,
          tip: "Label selector choosing which Pods this policy isolates.",
        },
        {
          k: "Affected Pods",
          v: String(detail.related.pods.length),
          small: detail.namespace ? `in ${detail.namespace}` : undefined,
          tip: "Pods currently matched by podSelector.",
        },
        {
          k: "Ingress Rules",
          v: hasIngress ? String(ingressRules.length) : "Open",
          small: hasIngress
            ? ingressRules.length === 0
              ? "deny all inbound"
              : "allow rule(s)"
            : "not isolated",
          color: hasIngress && ingressRules.length === 0 ? "var(--coral)" : undefined,
          tip: "Number of allowed inbound rules.",
        },
        {
          k: "Egress Rules",
          v: hasEgress ? String(egressRules.length) : "Open",
          small: hasEgress
            ? egressRules.length === 0
              ? "deny all outbound"
              : "allow rule(s)"
            : "not isolated",
          color: hasEgress && egressRules.length === 0 ? "var(--coral)" : undefined,
          tip: "Number of allowed outbound rules.",
        },
      ];
    }

    case "ConfigMap": {
      const data = asStringRecord(obj.data);
      const binaryData = asStringRecord(obj.binaryData);
      const dataKeys = Object.keys(data);
      const binKeys = Object.keys(binaryData);
      let totalBytes = 0;
      for (const v of Object.values(data)) totalBytes += new TextEncoder().encode(v).length;
      for (const v of Object.values(binaryData)) totalBytes += Math.floor((v.length * 3) / 4);
      const consumers = detail.related.consumers;
      return [
        {
          k: "Keys",
          v: String(dataKeys.length + binKeys.length),
          small: `${dataKeys.length} data · ${binKeys.length} binaryData`,
          tip: "Total text and binary entries in this ConfigMap.",
        },
        {
          k: "Total Size",
          v: formatBinaryBytes(totalBytes),
          small: "1 MiB API limit",
          tip: "Approximate payload size of all keys.",
        },
        {
          k: "Immutable",
          v: String(asBool(obj.immutable) === true),
          small: asBool(obj.immutable) ? "read-only" : "live updates allowed",
          tip: "Whether updates to data keys are blocked.",
        },
        {
          k: "Used By",
          v: `${consumers.length}`,
          small: consumers.length ? "active reference(s)" : "unused",
          tip: "Workloads and Pods referencing this ConfigMap.",
        },
      ];
    }

    case "Secret": {
      const secType = asString(obj.type, "Opaque");
      const shortType = secType.startsWith("kubernetes.io/")
        ? secType.slice("kubernetes.io/".length)
        : secType;
      const dataKeys = [...Object.keys(asRecord(obj.data)), ...Object.keys(asRecord(obj.stringData))];
      const consumers = detail.related.consumers;
      return [
        {
          k: "Type",
          v: shortType,
          small: secType !== shortType ? secType : "key-value secret",
          tip: "Kubernetes Secret type.",
        },
        {
          k: "Keys",
          v: String(dataKeys.length),
          small: dataKeys.slice(0, 3).join(" · ") || "empty",
          tip: "Number of keys stored in this Secret.",
        },
        {
          k: "Immutable",
          v: String(asBool(obj.immutable) === true),
          small: asBool(obj.immutable) ? "read-only" : "mutable",
          tip: "Whether updates to Secret data are blocked.",
        },
        {
          k: "Used By",
          v: `${consumers.length}`,
          small: consumers.length ? "active reference(s)" : "unused",
          tip: "Workloads, Ingresses, or ServiceAccounts referencing this Secret.",
        },
      ];
    }

    case "PVC": {
      const phase = asString(status.phase, "Pending");
      const allocated = asString(asRecord(status.capacity).storage);
      const requested = asString(asRecord(asRecord(spec.resources).requests).storage, "—");
      const modes = asArray(status.accessModes).length
        ? asArray(status.accessModes).map((m) => asString(m))
        : asArray(spec.accessModes).map((m) => asString(m));
      const scName = asString(spec.storageClassName, "default");
      const consumers = detail.related.consumers;
      return [
        {
          k: "Status",
          v: phase,
          small: phase === "Bound" ? "healthy" : "unbound",
          color: toneColor(state.tone),
          tip: "Current binding phase of this PersistentVolumeClaim.",
        },
        {
          k: allocated ? "Capacity" : "Requested",
          v: allocated || requested,
          small: allocated ? `requested ${requested}` : "0 B allocated",
          tip: "Allocated storage capacity versus requested size.",
        },
        {
          k: "Access Modes",
          v: modes.map(abbreviateAccessMode).join(", ") || "—",
          small: modes.join(", ") || "—",
          tip: "Supported volume read/write mounting modes.",
        },
        {
          k: "StorageClass",
          v: scName,
          small: asString(spec.volumeName) ? "bound PV" : phase === "Pending" ? "awaiting PV" : undefined,
          tip: "StorageClass used to provision this claim.",
        },
        {
          k: "Mounted By",
          v: `${consumers.length} pod${consumers.length === 1 ? "" : "s"}`,
          small: consumers.length ? consumers[0].name : "unused",
          tip: "Pods currently mounting this claim.",
        },
      ];
    }

    case "PV": {
      const phase = asString(status.phase, "Available");
      const claimRef = asRecord(spec.claimRef);
      const claimLabel = claimRef.name
        ? `${asString(claimRef.namespace)}/${asString(claimRef.name)}`
        : "unclaimed";
      const capacity = asString(asRecord(spec.capacity).storage, "—");
      const modes = asArray(spec.accessModes).map((m) => asString(m));
      const reclaim = asString(spec.persistentVolumeReclaimPolicy, "—");
      const scName = asString(spec.storageClassName, "—");
      return [
        {
          k: "Phase",
          v: phase,
          small: claimLabel,
          color: toneColor(state.tone),
          tip: "Current PersistentVolume phase and bound claim.",
        },
        {
          k: "Capacity",
          v: capacity,
          small: asString(spec.volumeMode, "Filesystem"),
          tip: "Total storage capacity and volume mode.",
        },
        {
          k: "Reclaim Policy",
          v: reclaim,
          small: reclaim === "Delete" ? "auto-removed on release" : "retained on release",
          tip: "What happens to the backing volume when its PVC is deleted.",
        },
        {
          k: "Access Modes",
          v: modes.map(abbreviateAccessMode).join(", ") || "—",
          small: modes.join(", ") || "—",
          tip: "Supported volume access modes.",
        },
        {
          k: "StorageClass",
          v: scName,
          small: `age ${relativeAge(createdAt)}`,
          tip: "StorageClass associated with this PersistentVolume.",
        },
      ];
    }

    case "StorageClass": {
      const isDefault =
        annotations["storageclass.kubernetes.io/is-default-class"] === "true" ||
        annotations["storageclass.beta.kubernetes.io/is-default-class"] === "true";
      const provisioner = asString(obj.provisioner, "—");
      const shortProv = provisioner.includes("/")
        ? (provisioner.split("/").pop() ?? provisioner)
        : provisioner;
      const expansion = asBool(obj.allowVolumeExpansion) === true;
      return [
        {
          k: "Default Class",
          v: isDefault ? "Yes" : "No",
          small: isDefault ? "is-default-class=true" : "explicit selection",
          color: isDefault ? "var(--green)" : undefined,
          tip: "Whether PVCs without a storageClassName use this class.",
        },
        {
          k: "Provisioner",
          v: shortProv,
          small: provisioner !== shortProv ? provisioner : undefined,
          tip: "Volume plugin or CSI driver provisioning storage.",
        },
        {
          k: "Reclaim Policy",
          v: asString(obj.reclaimPolicy, "Delete"),
          small: "default for new PVs",
          tip: "Reclaim policy assigned to dynamically provisioned PVs.",
        },
        {
          k: "Binding Mode",
          v: asString(obj.volumeBindingMode, "Immediate"),
          small:
            asString(obj.volumeBindingMode) === "WaitForFirstConsumer"
              ? "binds on Pod schedule"
              : "binds on create",
          tip: "When dynamic volume provisioning and binding happen.",
        },
        {
          k: "Expansion",
          v: expansion ? "Allowed" : "Disabled",
          small: `allowVolumeExpansion: ${expansion}`,
          tip: "Whether PVCs using this class can be resized.",
        },
      ];
    }

    case "HPA": {
      const minReplicas = asNumber(spec.minReplicas) ?? 1;
      const maxReplicas = asNumber(spec.maxReplicas) ?? 1;
      const current = asNumber(status.currentReplicas) ?? 0;
      const desired = asNumber(status.desiredReplicas) ?? 0;
      const target = asRecord(spec.scaleTargetRef);
      const lastScale = asString(status.lastScaleTime) || null;
      const specMetrics = asArray(spec.metrics).map(asRecord);
      const curMetrics = asArray(status.currentMetrics).map(asRecord);

      const stats: HeaderStat[] = [
        {
          k: "Replicas",
          v: String(current),
          small: `range: ${minReplicas} – ${maxReplicas}`,
          tip: "Current replica count and min/max bounds.",
        },
        {
          k: "Desired",
          v: String(desired),
          small: target.name ? `target: ${asString(target.kind)}/${asString(target.name)}` : undefined,
          tip: "Replica count calculated by the autoscaler.",
        },
      ];

      for (let i = 0; i < Math.min(specMetrics.length, 2); i++) {
        const sm = specMetrics[i];
        const res = asRecord(sm.resource);
        const name = asString(res.name || sm.type, `Metric ${i + 1}`);
        const targetObj = asRecord(res.target);
        const targetStr =
          targetObj.averageUtilization != null
            ? `${asString(targetObj.averageUtilization)}%`
            : asString(targetObj.averageValue || targetObj.value, "—");
        const cm = curMetrics[i] ? asRecord(asRecord(curMetrics[i]).resource) : {};
        const curObj = asRecord(cm.current);
        const curStr =
          curObj.averageUtilization != null
            ? `${asString(curObj.averageUtilization)}%`
            : asString(curObj.averageValue || curObj.value, "—");
        stats.push({
          k: `${name.toUpperCase()} Metric`,
          v: `${curStr} / ${targetStr}`,
          small: asString(targetObj.type, asString(sm.type)),
          color: curStr !== "—" ? "var(--green)" : undefined,
          tip: `Current versus target value for ${name}.`,
        });
      }

      stats.push({
        k: "Last Scale",
        v: lastScale ? `${relativeAge(lastScale)} ago` : "never",
        small: `${specMetrics.length} metric rule(s)`,
        tip: "Time since the last autoscaling adjustment.",
      });
      return stats;
    }

    case "PDB": {
      const minAvail = spec.minAvailable;
      const maxUnavail = spec.maxUnavailable;
      const current = asNumber(status.currentHealthy) ?? 0;
      const desired = asNumber(status.desiredHealthy) ?? 0;
      const expected = asNumber(status.expectedPods) ?? 0;
      const allowed = asNumber(status.disruptionsAllowed) ?? 0;
      return [
        {
          k: minAvail != null ? "Min Available" : "Max Unavailable",
          v: minAvail != null ? asString(minAvail) : maxUnavail != null ? asString(maxUnavail) : "—",
          small: "budget rule",
          tip: "Configured disruption budget threshold.",
        },
        {
          k: "Current Healthy",
          v: `${current} / ${expected}`,
          small: `desired healthy ≥ ${desired}`,
          color: current >= desired ? "var(--green)" : "var(--amber)",
          tip: "Healthy Pods out of expected matched Pods.",
        },
        {
          k: "Allowed Disruptions",
          v: String(allowed),
          small: allowed > 0 ? "drain safe" : "evictions blocked",
          color: allowed > 0 ? "var(--green)" : "var(--amber)",
          tip: "Voluntary evictions currently permitted by this PDB.",
        },
        {
          k: "Selector",
          v: formatSelector(asRecord(spec.selector)),
          small: `${detail.related.pods.length} pod(s) matched`,
          tip: "Label selector choosing protected Pods.",
        },
      ];
    }

    case "ResourceQuota": {
      const hard = asStringRecord(status.hard ?? spec.hard);
      const used = asStringRecord(status.used);
      const entries = Object.entries(hard).slice(0, 5);
      if (entries.length === 0) {
        return [
          { k: "Tracked Resources", v: "0", small: "no hard limits" },
          { k: "Age", v: relativeAge(createdAt) },
        ];
      }
      return entries.map(([resource, hardVal]) => {
        const usedVal = used[resource] ?? "0";
        const pct = quotaUsagePct(usedVal, hardVal);
        const label = resource
          .replace(/^count\//, "")
          .replace("persistentvolumeclaims", "PVCs")
          .replace(/^requests\./, "Req ");
        return {
          k: label,
          v: `${usedVal} / ${hardVal}`,
          small: pct != null ? `${pct}% used` : undefined,
          color:
            pct != null && pct >= 90 ? "var(--coral)" : pct != null && pct >= 75 ? "var(--amber)" : undefined,
          tip: `Quota usage for ${resource}.`,
        };
      });
    }

    case "LimitRange": {
      const limits = asArray(spec.limits).map(asRecord);
      const types = [...new Set(limits.map((l) => asString(l.type, "Container")))];
      const containerLimit = limits.find((l) => asString(l.type) === "Container") ?? limits[0] ?? {};
      const defReq = asStringRecord(containerLimit.defaultRequest);
      const defLim = asStringRecord(containerLimit.default);
      const min = asStringRecord(containerLimit.min);
      const max = asStringRecord(containerLimit.max);
      return [
        {
          k: "Scope Type",
          v: types.join(", ") || "—",
          small: `${limits.length} limit rule${limits.length === 1 ? "" : "s"}`,
          tip: "Object types constrained by this LimitRange.",
        },
        {
          k: "Default CPU",
          v: defReq.cpu || defLim.cpu ? `${defReq.cpu || "—"} / ${defLim.cpu || "—"}` : "—",
          small: "req / limit",
          tip: "Default CPU request and limit injected at admission.",
        },
        {
          k: "Default Mem",
          v: defReq.memory || defLim.memory ? `${defReq.memory || "—"} / ${defLim.memory || "—"}` : "—",
          small: "req / limit",
          tip: "Default memory request and limit injected at admission.",
        },
        {
          k: "Bounds",
          v: max.cpu || max.memory ? `${max.cpu || "—"} · ${max.memory || "—"}` : "—",
          small: min.cpu || min.memory ? `min ${min.cpu || "—"} · ${min.memory || "—"}` : "max cpu · mem",
          tip: "Minimum and maximum permitted resource bounds.",
        },
      ];
    }

    case "ServiceAccount": {
      const automount = asBool(obj.automountServiceAccountToken);
      const pullSecrets = asArray(obj.imagePullSecrets)
        .map((s) => asString(asRecord(s).name))
        .filter(Boolean);
      const bindings = detail.related.roleBindings;
      const consumers = detail.related.consumers;
      return [
        {
          k: "Token Automount",
          v: automount === false ? "false" : "true",
          small: automount == null ? "default behavior" : "explicitly set",
          tip: "Whether Pods using this ServiceAccount automatically mount an API token.",
        },
        {
          k: "ImagePullSecrets",
          v: String(pullSecrets.length),
          small: pullSecrets.slice(0, 2).join(", ") || "none",
          tip: "Registry credential Secrets inherited by Pods.",
        },
        {
          k: "Bound Roles",
          v: String(bindings.length),
          small: bindings[0]?.roleName || "none",
          tip: "RoleBindings and ClusterRoleBindings referencing this ServiceAccount.",
        },
        {
          k: "Used By",
          v: String(consumers.length),
          small: consumers.length ? "workload(s) / pod(s)" : "unused",
          tip: "Workloads and Pods running as this ServiceAccount.",
        },
      ];
    }

    case "Role":
    case "ClusterRole": {
      const rules = asArray(obj.rules).map(asRecord);
      const apiGroups = new Set<string>();
      const writeVerbs = new Set<string>();
      for (const rule of rules) {
        for (const group of asArray(rule.apiGroups)) apiGroups.add(asString(group) || "core");
        for (const verb of asArray(rule.verbs)) {
          const v = asString(verb);
          if (["*", "create", "update", "patch", "delete", "deletecollection"].includes(v)) {
            writeVerbs.add(v);
          }
        }
      }
      const writes = [...writeVerbs];
      const destructive = writes.some((v) => v === "*" || v === "delete" || v === "deletecollection");
      return [
        {
          k: "Scope",
          v: kind === "ClusterRole" ? "Cluster" : "Namespace",
          small: detail.namespace ?? "cluster-wide",
          tip: "RBAC scope of this Role.",
        },
        {
          k: "Policy Rules",
          v: String(rules.length),
          small: `${apiGroups.size} API group${apiGroups.size === 1 ? "" : "s"}`,
          tip: "Number of RBAC policy rules declared.",
        },
        {
          k: "Write Access",
          v: writes.length ? writes.slice(0, 3).join(", ") : "Read-only",
          small: writes.length > 3 ? `+${writes.length - 3} more verbs` : undefined,
          color: destructive ? "var(--coral)" : writes.length ? "var(--amber)" : "var(--green)",
          tip: "Mutating or destructive verbs granted by this Role.",
        },
        {
          k: "Bindings",
          v: String(detail.related.roleBindings.length),
          small: "referencing this role",
          tip: "Bindings granting this Role to subjects.",
        },
      ];
    }

    case "RoleBinding":
    case "ClusterRoleBinding": {
      const roleRef = asRecord(obj.roleRef);
      const subjects = asArray(obj.subjects).map(asRecord);
      const kinds = [...new Set(subjects.map((s) => asString(s.kind)))].filter(Boolean);
      return [
        {
          k: "Scope",
          v: kind === "ClusterRoleBinding" ? "Cluster" : "Namespace",
          small: detail.namespace ?? "cluster-wide",
          tip: "Scope where granted permissions apply.",
        },
        {
          k: "Role Ref",
          v: asString(roleRef.name, "—"),
          small: asString(roleRef.kind, "Role"),
          tip: "Role or ClusterRole referenced by this binding.",
        },
        {
          k: "Subjects",
          v: String(subjects.length),
          small: kinds.join(", ") || "none",
          tip: "Users, Groups, or ServiceAccounts bound to the role.",
        },
        {
          k: "Age",
          v: relativeAge(createdAt),
          small: `rv ${asString(meta.resourceVersion, "—")}`,
          tip: "Elapsed time since creation.",
        },
      ];
    }

    case "Namespace": {
      const inv = detail.related.namespaceInventory;
      const countOf = (kinds: string[]) =>
        inv.filter((item) => kinds.includes(normalizeKubeKind(item.kind))).reduce((s, i) => s + i.count, 0);
      const workloads = countOf(["Deployment", "StatefulSet", "DaemonSet", "ReplicaSet", "Job", "CronJob"]);
      const pods = countOf(["Pod"]) || detail.related.pods.length;
      const services = countOf(["Service"]);
      const ingresses = countOf(["Ingress"]);
      return [
        {
          k: "Phase",
          v: state.label,
          small: state.label === "Active" ? "healthy" : "terminating",
          color: toneColor(state.tone),
          tip: "Current Namespace lifecycle phase.",
        },
        {
          k: "Workloads",
          v: String(workloads),
          small: "controllers & jobs",
          tip: "Total workload controllers in this namespace.",
        },
        {
          k: "Pods",
          v: String(pods),
          small: `${inv.reduce((s, i) => s + i.count, 0)} total objects`,
          tip: "Pods currently running or pending in this namespace.",
        },
        {
          k: "Services",
          v: String(services),
          small: ingresses ? `${ingresses} Ingress${ingresses === 1 ? "" : "es"}` : "no Ingresses",
          tip: "Services and Ingresses in this namespace.",
        },
        {
          k: "Quotas",
          v: `${detail.related.quotas.length} quota · ${detail.related.limitRanges.length} limit`,
          small: "namespace governance",
          tip: "ResourceQuota and LimitRange policies active in this namespace.",
        },
      ];
    }

    case "Node": {
      const roles = extractNodeRoles(labels);
      const alloc = asStringRecord(status.allocatable);
      const cap = asStringRecord(status.capacity);
      const info = asRecord(status.nodeInfo);
      const allocMemBytes = parseKubeBytes(alloc.memory ?? "");
      const capMemBytes = parseKubeBytes(cap.memory ?? "");
      const unschedulable = asBool(spec.unschedulable) === true;
      return [
        {
          k: "Status",
          v: state.label,
          small: unschedulable ? "cordoned" : "schedulable",
          color: toneColor(state.tone),
          tip: "Kubelet readiness and scheduling availability.",
        },
        {
          k: "Roles",
          v: roles.join(", ") || "worker",
          small: asString(info.architecture, "amd64"),
          tip: "Node roles from node-role.kubernetes.io/* labels.",
        },
        {
          k: "CPU Alloc",
          v: alloc.cpu ? `${alloc.cpu} cpus` : "—",
          small: cap.cpu ? `cap ${cap.cpu}` : undefined,
          tip: "Allocatable CPU versus total node capacity.",
        },
        {
          k: "Mem Alloc",
          v: allocMemBytes != null ? formatBinaryBytes(allocMemBytes) : alloc.memory || "—",
          small: capMemBytes != null ? `cap ${formatBinaryBytes(capMemBytes)}` : undefined,
          tip: "Allocatable memory versus total node capacity.",
        },
        {
          k: "Pods",
          v: `${detail.related.pods.length} / ${alloc.pods || cap.pods || "—"}`,
          small: "scheduled / capacity",
          tip: "Scheduled Pods versus maximum Pod capacity on this node.",
        },
        {
          k: "Kubelet",
          v: asString(info.kubeletVersion, "—"),
          small: `${asString(info.operatingSystem, "linux")}/${asString(info.architecture, "amd64")}`,
          tip: "Kubelet version and node OS/architecture.",
        },
      ];
    }

    default:
      return [
        {
          k: "Kind",
          v: detail.kind,
          small: detail.apiVersion,
          tip: "Custom Resource kind and API version.",
        },
        {
          k: "State",
          v: state.label,
          color: toneColor(state.tone),
          tip: "Derived from status.conditions or status.phase.",
        },
        {
          k: "Scope",
          v: detail.namespace ?? "Cluster",
          small: detail.namespace ? "namespaced" : "cluster-scoped",
          tip: "Resource scope.",
        },
        {
          k: "Age",
          v: relativeAge(createdAt),
          small: `rv ${asString(meta.resourceVersion, "—")}`,
          tip: "Elapsed time since creation.",
        },
      ];
  }
}

/* ------------------------------------------------------------------ *
 * Diagnostic Banner Detection
 * ------------------------------------------------------------------ */

export interface DiagnosticBanner {
  tone: "warn" | "error" | "info";
  title: string;
  text: string;
}

export function diagnosticBanner(detail: KubeObjectDetail): DiagnosticBanner | null {
  const kind = normalizeKubeKind(detail.kind);
  const obj = detail.object;
  const meta = asRecord(obj.metadata);
  const spec = asRecord(obj.spec);
  const status = asRecord(obj.status);
  const conditions = readConditions(obj);

  if (!isKnownKubeKind(detail.kind)) {
    return {
      tone: "info",
      title: "Generic CRD Fallback — Shared Tabs Only",
      text: `No specialized view is registered for "${detail.apiVersion} ${detail.kind}", so Container GUI renders the 4 universal Shared Tabs (Overview, Relationships, Events, and YAML).`,
    };
  }

  switch (kind) {
    case "Pod": {
      const problem = inspectPodContainerProblem(obj);
      if (problem) {
        const exitNote = problem.exitCode != null ? ` (exit code ${problem.exitCode})` : "";
        if (problem.reason === "CrashLoopBackOff") {
          return {
            tone: "error",
            title: "Container crashing repeatedly (CrashLoopBackOff)",
            text:
              problem.message ||
              `Container "${problem.container}" exited${exitNote} and kubelet is backing off before restarting it.`,
          };
        }
        if (
          problem.reason === "ImagePullBackOff" ||
          problem.reason === "ErrImagePull" ||
          problem.reason === "InvalidImageName"
        ) {
          return {
            tone: "error",
            title: `Container image cannot be pulled (${problem.reason})`,
            text:
              problem.message ||
              `Container "${problem.container}" failed to pull its image. Check image name, tag, and imagePullSecrets.`,
          };
        }
        return {
          tone: "error",
          title: `Container failure (${problem.reason})`,
          text: problem.message || `Container "${problem.container}" entered ${problem.reason}${exitNote}.`,
        };
      }
      const phase = asString(status.phase);
      const schedCond = conditions.find((c) => c.type === "PodScheduled" && c.status === "False");
      if (schedCond) {
        return {
          tone: "warn",
          title: `Pod cannot be scheduled (${schedCond.reason || "Unschedulable"})`,
          text:
            schedCond.message || "Waiting for a cluster node with sufficient capacity and matching rules.",
        };
      }
      if (phase === "Pending") {
        const lastWarn = detail.events.find((e) => e.type === "Warning");
        return {
          tone: "warn",
          title: "Pod is Pending",
          text: lastWarn?.message || "Waiting for scheduling, image pull, or volume attachment to complete.",
        };
      }
      if (phase === "Failed") {
        return {
          tone: "error",
          title: `Pod failed${status.reason ? ` (${asString(status.reason)})` : ""}`,
          text: asString(
            status.message,
            "Pod terminated with an error. Inspect Logs and Events for details.",
          ),
        };
      }
      return null;
    }

    case "Deployment":
    case "StatefulSet":
    case "ReplicaSet": {
      const desired =
        asNumber(spec.replicas) ?? (kind === "ReplicaSet" ? (asNumber(status.replicas) ?? 0) : 1);
      const ready = asNumber(status.readyReplicas) ?? 0;
      if (desired === 0) {
        return {
          tone: "info",
          title: "Workload is scaled to 0 replicas",
          text: "No Pods are currently running. Inspect the Pod Template tab to verify images and config before scaling up.",
        };
      }
      if (ready < desired) {
        const failCond = conditions.find(
          (c) =>
            (c.type === "Available" && c.status === "False") ||
            (c.type === "ReplicaFailure" && c.status === "True"),
        );
        return {
          tone: "warn",
          title: `${detail.kind} has ${ready} of ${desired} replicas ready`,
          text:
            failCond?.message ||
            "Some replicas are not yet ready. Check the Pods and Events tabs to diagnose startup issues.",
        };
      }
      if (kind === "ReplicaSet" && asArray(meta.ownerReferences).length === 0) {
        return {
          tone: "info",
          title: "Standalone ReplicaSet (no Deployment controller)",
          text: "This ReplicaSet has no ownerReferences, so it manages its own Pods directly without rolling-update revision history.",
        };
      }
      return null;
    }

    case "Job": {
      const failCond = conditions.find((c) => c.type === "Failed" && c.status === "True");
      const failed = asNumber(status.failed) ?? 0;
      const active = asNumber(status.active) ?? 0;
      if (failCond || (failed > 0 && active === 0)) {
        return {
          tone: "error",
          title: `Job failed${failCond?.reason ? ` (${failCond.reason})` : ""}`,
          text:
            failCond?.message ||
            `${failed} Pod attempt${failed === 1 ? "" : "s"} failed and no active Pods remain.`,
        };
      }
      return null;
    }

    case "CronJob": {
      if (asBool(spec.suspend) === true) {
        return {
          tone: "info",
          title: "CronJob is suspended",
          text: "Subsequent scheduled runs are paused. Click Resume in the header to re-enable scheduled runs, or Trigger now for an ad-hoc run.",
        };
      }
      return null;
    }

    case "Ingress": {
      const missing = detail.related.backendHealth.filter((b) => !b.exists);
      if (missing.length > 0) {
        const names = missing.map((b) => `"${b.serviceName}"`).join(", ");
        return {
          tone: "error",
          title: `${missing.length} backend Service${missing.length === 1 ? " does" : "s do"} not exist`,
          text: `Backend Service${missing.length === 1 ? "" : "s"} ${names} could not be found in ${detail.namespace ?? "this namespace"}. Requests to affected paths will fail with 503.`,
        };
      }
      const unready = detail.related.backendHealth.filter((b) => b.readyEndpoints === 0);
      if (unready.length > 0) {
        const names = unready.map((b) => `"${b.serviceName}"`).join(", ");
        return {
          tone: "warn",
          title: `${unready.length} backend Service${unready.length === 1 ? " has" : "s have"} 0 ready endpoints`,
          text: `Service${unready.length === 1 ? "" : "s"} ${names} currently have no ready backing Pods.`,
        };
      }
      return null;
    }

    case "Service": {
      const svcType = asString(spec.type, "ClusterIP");
      if (svcType === "ExternalName") return null;
      const selector = asRecord(spec.selector);
      if (Object.keys(selector).length === 0) return null;
      const eps = detail.related.endpoints;
      const ready = eps.filter((e) => e.ready).length;
      if (eps.length === 0) {
        return {
          tone: "warn",
          title: "No backing Pods match this Service selector",
          text: `Selector ${formatSelector(selector)} matched 0 endpoints in namespace ${detail.namespace ?? "default"}. Connections to this Service will fail until matching Pods become ready.`,
        };
      }
      if (ready === 0) {
        return {
          tone: "warn",
          title: `0 of ${eps.length} Service endpoints are ready`,
          text: "Matching Pods exist in EndpointSlices but none are passing readiness checks.",
        };
      }
      return null;
    }

    case "NetworkPolicy": {
      const sel = formatSelector(asRecord(spec.podSelector));
      const types = asArray(spec.policyTypes).map((t) => asString(t));
      const effectiveTypes = types.length ? types : ["Ingress"];
      const denyIngress = effectiveTypes.includes("Ingress") && asArray(spec.ingress).length === 0;
      const denyEgress = effectiveTypes.includes("Egress") && asArray(spec.egress).length === 0;
      if (sel === "{}" && (denyIngress || denyEgress)) {
        const dirs = [denyIngress ? "Ingress" : null, denyEgress ? "Egress" : null].filter(Boolean);
        return {
          tone: "warn",
          title: `Default-Deny ${dirs.join(" & ")} Policy (matches EVERY Pod in ${detail.namespace ?? "namespace"})`,
          text: `podSelector is empty ({}) and ${dirs.join(" / ").toLowerCase()} rules are empty — all matching traffic is blocked unless explicitly allowed by another NetworkPolicy.`,
        };
      }
      return null;
    }

    case "PVC": {
      const phase = asString(status.phase);
      if (phase === "Pending") {
        const provWarn = detail.events.find((e) => e.type === "Warning");
        const scName = asString(spec.storageClassName);
        return {
          tone: "warn",
          title: "Claim is stuck in Pending",
          text:
            provWarn?.message ||
            `Volume has not been bound yet${scName ? ` (StorageClass "${scName}")` : ""}. Check StorageClass availability and Events.`,
        };
      }
      if (phase === "Lost") {
        return {
          tone: "error",
          title: "PersistentVolumeClaim is Lost",
          text: "The underlying PersistentVolume was deleted or is no longer available.",
        };
      }
      return null;
    }

    case "Node": {
      const readyCond = conditions.find((c) => c.type === "Ready");
      if (readyCond && readyCond.status !== "True") {
        return {
          tone: "error",
          title: "Node is NotReady",
          text: readyCond.message || "Kubelet is not reporting Ready status for this node.",
        };
      }
      const pressures = conditions
        .filter((c) => c.type.endsWith("Pressure") && c.status === "True")
        .map((c) => c.type);
      if (pressures.length > 0) {
        return {
          tone: "warn",
          title: `Node reporting ${pressures.join(", ")}`,
          text: "Kubelet has detected resource pressure on this node; new Pods may be rejected or evicted.",
        };
      }
      if (asBool(spec.unschedulable) === true) {
        return {
          tone: "warn",
          title: "Node is cordoned (SchedulingDisabled)",
          text: "New Pods will not be scheduled onto this node until it is uncordoned.",
        };
      }
      return null;
    }

    default:
      return null;
  }
}

/* ------------------------------------------------------------------ *
 * Manifest Stripping & Formatting (YAML / JSON)
 * ------------------------------------------------------------------ */

export function stripManifest(
  obj: Record<string, unknown>,
  opts: { hideStatus: boolean; hideManaged: boolean },
): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...obj };
  if (opts.hideStatus) {
    delete copy.status;
  }
  if (
    opts.hideManaged &&
    copy.metadata &&
    typeof copy.metadata === "object" &&
    !Array.isArray(copy.metadata)
  ) {
    const metaCopy = { ...(copy.metadata as Record<string, unknown>) };
    delete metaCopy.managedFields;
    copy.metadata = metaCopy;
  }
  return copy;
}

export function formatManifest(
  obj: Record<string, unknown>,
  fmt: "yaml" | "json",
  opts: { hideStatus: boolean; hideManaged: boolean },
): string {
  const stripped = stripManifest(obj, opts);
  if (fmt === "json") return JSON.stringify(stripped, null, 2);
  return YAML.stringify(stripped, { indent: 2, lineWidth: 0 });
}
