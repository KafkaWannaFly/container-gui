import type { KubeEdge, KubeNode } from "../../types/kubernetes";

/** Objects that own Pods and form the roots of the ownership tree. */
export const WORKLOAD_KINDS = ["Deployment", "StatefulSet", "DaemonSet", "Job"];

/** Dependency kinds that are one hop from the object they belong to. */
const SHALLOW_KINDS = ["Pod", "ConfigMap", "Secret", "PVC", "ServiceAccount", "NetworkPolicy"];

const KIND_ORDER = [
  "Ingress",
  "Service",
  "Deployment",
  "StatefulSet",
  "DaemonSet",
  "Job",
  "HPA",
  "Pod",
  "ConfigMap",
  "Secret",
  "PVC",
  "ServiceAccount",
  "NetworkPolicy",
];

export function isWorkload(kind: string): boolean {
  return WORKLOAD_KINDS.includes(kind);
}

export const KIND_LABELS: Record<string, string> = {
  Deployment: "Deployment",
  StatefulSet: "StatefulSet",
  DaemonSet: "DaemonSet",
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

/**
 * Focus walks the graph from one node. Dependencies stay one hop away so a
 * ConfigMap never pulls in the cluster; everything else walks two hops, but
 * only continues through Pods — a workload does not drag in every Service
 * that selects it.
 */
export function focusAround(id: string, edges: KubeEdge[], byId: Map<string, KubeNode>): Set<string> {
  const start = byId.get(id);
  if (!start) return new Set([id]);
  const incident = new Map<string, string[]>();
  for (const edge of edges) {
    incident.set(edge.from, [...(incident.get(edge.from) ?? []), edge.to]);
    incident.set(edge.to, [...(incident.get(edge.to) ?? []), edge.from]);
  }
  const depth = SHALLOW_KINDS.includes(start.kind) ? 1 : 2;
  const set = new Set([id]);
  let frontier = [id];
  for (let hop = 0; hop < depth; hop += 1) {
    const next: string[] = [];
    for (const current of frontier) {
      for (const other of incident.get(current) ?? []) {
        if (set.has(other)) continue;
        set.add(other);
        next.push(other);
      }
    }
    frontier = next.filter((other) => byId.get(other)?.kind === "Pod");
  }
  return set;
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
