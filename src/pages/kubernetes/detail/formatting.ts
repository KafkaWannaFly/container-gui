import { shellJoin } from "../../../lib/format";
import { asArray, asRecord, asString, asStringRecord } from "./types";

export function kubectlCommand(
  cluster: { context?: string | null } | null | undefined,
  args: string[],
): string {
  const argv = ["kubectl"];
  if (cluster?.context) argv.push("--context", cluster.context);
  argv.push(...args);
  return shellJoin(argv);
}

export function stateTone(state: string | null | undefined): string {
  switch (state) {
    case "Running":
    case "Healthy":
    case "Ready":
    case "Active":
    case "Bound":
    case "Available":
      return "green";
    case "Succeeded":
    case "Complete":
    case "Completed":
      return "teal";
    case "Pending":
    case "Degraded":
    case "Progressing":
    case "Waiting":
    case "ContainerCreating":
    case "PodInitializing":
    case "Released":
    case "SchedulingDisabled":
      return "amber";
    case "Failed":
    case "Terminated":
    case "Lost":
    case "NotReady":
    case "CrashLoopBackOff":
    case "Error":
    case "OOMKilled":
    case "ImagePullBackOff":
    case "ErrImagePull":
    case "InvalidImageName":
    case "CreateContainerConfigError":
    case "CreateContainerError":
    case "RunContainerError":
      return "coral";
    default:
      return "neutral";
  }
}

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
    for (const [key, value] of Object.entries(matchLabels).toSorted(([a], [b]) => a.localeCompare(b))) {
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
  const entries = Object.entries(flat).toSorted(([a], [b]) => a.localeCompare(b));
  return entries.length > 0 ? entries.map(([k, v]) => `${k}=${v}`).join(", ") : "{}";
}

export const WEEKDAYS: Record<string, string> = {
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

export const MONTHS = [
  "",
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

export function pad2(value: string): string {
  return value.padStart(2, "0");
}

export function isInt(value: string): boolean {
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
  if (
    min === undefined ||
    hour === undefined ||
    dom === undefined ||
    month === undefined ||
    dow === undefined
  ) {
    return trimmed;
  }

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

export const QUANTITY_MULTIPLIERS: Record<string, number> = {
  n: 1e-9,
  u: 1e-6,
  m: 1e-3,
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

/** Parse one Kubernetes resource quantity into its base unit (cores, bytes, count). */
export function parseKubeQuantity(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const match = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)\s*([a-zA-Z]*)$/.exec(trimmed);
  if (!match) return null;
  const num = Number(match[1]);
  if (!Number.isFinite(num)) return null;
  const unit = match[2];
  if (!unit) return num;
  const mult = QUANTITY_MULTIPLIERS[unit];
  return mult != null ? num * mult : null;
}

export function formatCpu(cores: number): string {
  if (cores === 0) return "0";
  if (cores < 1) return `${Math.round(cores * 1000)}m`;
  const rounded = Number(cores.toFixed(2));
  return `${rounded} core${rounded === 1 ? "" : "s"}`;
}

export function formatBinaryBytes(bytes: number): string {
  if (bytes <= 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kib = bytes / 1024;
  if (kib < 1024) return `${kib < 10 ? kib.toFixed(1) : Math.round(kib)} KiB`;
  const mib = kib / 1024;
  if (mib < 1024) return `${mib < 10 ? mib.toFixed(1) : Math.round(mib)} MiB`;
  const gib = mib / 1024;
  if (gib < 1024) return `${gib < 10 ? gib.toFixed(1) : Math.round(gib)} GiB`;
  return `${(gib / 1024).toFixed(1)} TiB`;
}

export function quotaUsagePct(used: string, hard: string): number | null {
  const u = parseKubeQuantity(used);
  const h = parseKubeQuantity(hard);
  if (u == null || h == null || h <= 0) return null;
  return Math.round((u / h) * 1000) / 10;
}

/* ------------------------------------------------------------------ *
 * Condition & Pod status helpers
 * ------------------------------------------------------------------ */

export function replicaBar(
  ready: number,
  desired: number,
  okColor = "green",
  pendingColor = "amber",
): string[] {
  const total = Math.min(Math.max(desired, ready, 0), 8);
  if (total === 0) return [];
  const ok = Math.min(ready, total);
  return Array.from({ length: total }, (_, idx) => (idx < ok ? okColor : pendingColor));
}
export function extractNodeRoles(labels: Record<string, string>): string[] {
  const roles: string[] = [];
  for (const key of Object.keys(labels)) {
    if (key.startsWith("node-role.kubernetes.io/")) {
      const role = key.slice("node-role.kubernetes.io/".length);
      if (role) roles.push(role);
    }
  }
  return roles.toSorted();
}
export function sumPodRequests(spec: Record<string, unknown>): { cpuMillis: number; memBytes: number } {
  let cpuMillis = 0;
  let memBytes = 0;
  for (const raw of asArray(spec.containers)) {
    const req = asRecord(asRecord(asRecord(raw).resources).requests);
    const cpu = parseKubeQuantity(asString(req.cpu));
    const mem = parseKubeQuantity(asString(req.memory));
    if (cpu != null) cpuMillis += cpu * 1000;
    if (mem != null) memBytes += mem;
  }
  return { cpuMillis, memBytes };
}
