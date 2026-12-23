import type { KubeContainer, KubeEdge, KubeNode } from "../../types/kubernetes";

/** Objects that own Pods and form the roots of the ownership tree. */
export const WORKLOAD_KINDS = ["Deployment", "StatefulSet", "DaemonSet", "ReplicaSet", "CronJob", "Job"];

export const KIND_ORDER = [
  "Ingress",
  "Service",
  "Deployment",
  "StatefulSet",
  "DaemonSet",
  "ReplicaSet",
  "CronJob",
  "Job",
  "HPA",
  "Pod",
  "ConfigMap",
  "Secret",
  "PVC",
  "ServiceAccount",
  "NetworkPolicy",
];

/** Restarts older than this are history, not a warning. */
const RECENT_RESTART_MS = 10 * 60 * 1000;

export function restartedRecently(container: KubeContainer): boolean {
  if (!container.lastRestartAt) return false;
  return Date.now() - new Date(container.lastRestartAt).getTime() < RECENT_RESTART_MS;
}

export function isPodReady(node: KubeNode): boolean {
  const { ready, total } = podReady(node);
  return node.state === "Running" && ready === total;
}

/**
 * Types drawn until the user picks otherwise: what `kubectl get all` lists, plus
 * what an app is wired to. ServiceAccount (every namespace has a `default` one)
 * and NetworkPolicy (security policy) are opt-in.
 */
export const DEFAULT_KINDS = [
  "Ingress",
  "Service",
  "Deployment",
  "StatefulSet",
  "DaemonSet",
  "ReplicaSet",
  "CronJob",
  "Job",
  "HPA",
  "Pod",
  "ConfigMap",
  "Secret",
  "PVC",
];

export function isWorkload(kind: string): boolean {
  return WORKLOAD_KINDS.includes(kind);
}

export const KIND_LABELS: Record<string, string> = {
  Deployment: "Deployment",
  StatefulSet: "StatefulSet",
  DaemonSet: "DaemonSet",
  ReplicaSet: "ReplicaSet",
  CronJob: "CronJob",
  Job: "Job",
  Pod: "Pod",
  Service: "Service",
  Ingress: "Ingress",
  ConfigMap: "ConfigMap",
  Secret: "Secret",
  PVC: "PersistentVolumeClaim",
  HPA: "HorizontalPodAutoscaler",
  NetworkPolicy: "NetworkPolicy",
  ServiceAccount: "ServiceAccount",
  Namespace: "Namespace",
  Container: "Container",
};

export const KIND_COLORS: Record<string, string> = {
  Ingress: "var(--lav)",
  Service: "var(--teal)",
  Deployment: "var(--lime)",
  StatefulSet: "var(--lime)",
  DaemonSet: "var(--lime)",
  ReplicaSet: "var(--lime)",
  CronJob: "var(--amber)",
  Job: "var(--amber)",
  HPA: "var(--amber)",
  Pod: "var(--mist)",
  ConfigMap: "var(--teal)",
  Secret: "var(--coral)",
  PVC: "var(--amber)",
  NetworkPolicy: "var(--coral)",
  ServiceAccount: "var(--fog)",
  Namespace: "var(--fog)",
  Container: "var(--fog)",
};

export const STATE_COLORS: Record<string, string> = {
  Running: "var(--green)",
  Pending: "var(--amber)",
  Succeeded: "var(--teal)",
  Failed: "var(--coral)",
  Terminated: "var(--coral)",
  Waiting: "var(--amber)",
  Bound: "var(--green)",
  Lost: "var(--coral)",
  Suspended: "var(--fog)",
  CrashLoopBackOff: "var(--coral)",
  Error: "var(--coral)",
  OOMKilled: "var(--coral)",
  ImagePullBackOff: "var(--coral)",
  ErrImagePull: "var(--coral)",
  InvalidImageName: "var(--coral)",
  CreateContainerConfigError: "var(--coral)",
  CreateContainerError: "var(--coral)",
  RunContainerError: "var(--coral)",
};

export function kindColor(kind: string): string {
  return KIND_COLORS[kind] ?? "var(--fog)";
}

export function stateColor(state: string | null | undefined): string {
  return state ? (STATE_COLORS[state] ?? "var(--fog)") : "var(--fog)";
}

export function kindLabel(kind: string): string {
  return KIND_LABELS[kind] ?? kind;
}

function kindOrder(kind: string): number {
  const index = KIND_ORDER.indexOf(kind);
  return index === -1 ? KIND_ORDER.length : index;
}

/** Root workloads first, then the dependency/control kinds by role. */
export function compareNodes(a: KubeNode, b: KubeNode): number {
  return (
    a.namespace.localeCompare(b.namespace) ||
    kindOrder(a.kind) - kindOrder(b.kind) ||
    a.name.localeCompare(b.name)
  );
}

/** Short relative age for dense rows: 40s, 12m, 2h, 3d, 2y. */
export function relativeAge(createdAt: string | null): string {
  if (!createdAt) return "—";
  const then = new Date(createdAt).getTime();
  if (!Number.isFinite(then)) return "—";
  const seconds = Math.max(0, Math.floor((Date.now() - then) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 365) return `${days}d`;
  return `${Math.floor(days / 365)}y`;
}

export function podReady(node: KubeNode): { ready: number; total: number } {
  const ready = node.containers.filter((container) => container.ready).length;
  return { ready, total: node.containers.length };
}

export function podRestarts(node: KubeNode): number {
  return node.restarts ?? node.containers.reduce((sum, container) => sum + container.restarts, 0);
}

/** All edges touching a node, in a stable order. */
export function edgesAround(id: string, edges: KubeEdge[]): KubeEdge[] {
  return edges.filter((edge) => edge.from === id || edge.to === id);
}

export function workloadOfPod(podId: string, edges: KubeEdge[]): string | null {
  return edges.find((edge) => edge.family === "own" && edge.to === podId)?.from ?? null;
}

/** Tree/graph selection: a node, plus the container row when one is picked. */
export type KubeSelection = { id: string; container: string | null };

/** Namespace select value that means "show every namespace in the tree". */
export const ALL_NAMESPACES = "__all";
