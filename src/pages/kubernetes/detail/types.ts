import type { KubeObjectAction, KubeObjectDetail } from "../../../types/kubernetes";

/** Active Kubernetes cluster connection info needed by detail tabs (logs, exec, actions). */
export interface KubeClusterConn {
  id: string;
  name: string;
  endpoint: string;
  context: string | null;
  distro: string | null;
}

/** Common props passed to every Kubernetes Object Detail tab component. */
export interface KubeDetailTabProps {
  detail: KubeObjectDetail;
  cluster: KubeClusterConn;
  /** Copy text to clipboard with toast confirmation. */
  onCopy: (text: string, label: string) => void;
  /** Switch to another tab on the current object. */
  onOpenTab: (tabKey: string, extra?: { container?: string }) => void;
  /** Navigate to another Kubernetes object's detail page. */
  onNavigateObject: (
    kind: string,
    namespace: string | null | undefined,
    name: string,
    opts?: { tab?: string; apiVersion?: string | null; container?: string | null },
  ) => void;
  /** Run a mutation action (scale, restart, rollback, trigger, suspend, rerun, cordon, delete). */
  onAction: (action: KubeObjectAction) => Promise<void>;
  /** True while a mutation action is in flight. */
  actionPending: boolean;
  /** Refresh the current object detail query. */
  onRefresh: () => void;
  /** Initial container focus (for Pod Logs / Exec tabs when opened from a container row). */
  initialContainer?: string | null;
}

/** Safe helper to read a nested record from raw Kubernetes object JSON. */
export function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function asString(value: unknown, fallback = ""): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
    return String(value);
  }
  return value == null ? fallback : JSON.stringify(value);
}

export function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function asBool(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

export function asStringRecord(value: unknown): Record<string, string> {
  const rec = asRecord(value);
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(rec)) {
    if (typeof v === "string") out[k] = v;
    else if (typeof v === "number" || typeof v === "boolean" || typeof v === "bigint") out[k] = String(v);
    else if (v != null) out[k] = JSON.stringify(v);
  }
  return out;
}
