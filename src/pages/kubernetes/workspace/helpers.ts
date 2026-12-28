import type { KubeSnapshot } from "../../../types/kubernetes";
import { DEFAULT_KINDS, KIND_ORDER, isWorkload } from "../model";

export const DEFAULT_HIDDEN_KINDS = KIND_ORDER.filter((kind) => !DEFAULT_KINDS.includes(kind));
// `default` exists in every cluster, so it is the start.
export const DEFAULT_NAMESPACES = ["default"];

/** Namespaces Kubernetes creates for itself (kube-system, kube-public, kube-node-lease). */
export const isSystemNamespace = (name: string) => name.startsWith("kube-");

/** Width of the draggable gutter between the graph and the tree. */
export const SPLITTER_WIDTH = 12;
export const MIN_TREE_WIDTH = 260;
export const MIN_GRAPH_WIDTH = 320;
export const KEYBOARD_RESIZE_STEP = 24;

/** Matches the old responsive default: clamp(300px, 26vw, 420px) within the workspace. */
export function defaultTreeWidth(workspaceWidth: number): number {
  return Math.min(420, Math.max(300, workspaceWidth * 0.26));
}

export function maxTreeWidth(workspaceWidth: number): number {
  return Math.max(MIN_TREE_WIDTH, workspaceWidth - MIN_GRAPH_WIDTH - SPLITTER_WIDTH);
}

export function clampTreeWidth(width: number, workspaceWidth: number): number {
  return Math.min(maxTreeWidth(workspaceWidth), Math.max(MIN_TREE_WIDTH, width));
}

/**
 * Tree rows that can open: namespace shells, workloads and pods. Every
 * namespace is listed when the tree is unscoped, so empty ones count too.
 */
export function expandableKeys(snapshot: KubeSnapshot, shown: string[], grouped: boolean): string[] {
  const keys: string[] = [];
  const scope = new Set(shown);
  for (const node of snapshot.nodes) {
    const workload = isWorkload(node.kind);
    if (!workload && node.kind !== "Pod") continue;
    if (!scope.has(node.namespace)) continue;
    keys.push(`${workload ? "w" : "p"}:${node.id}`);
  }
  if (grouped) {
    for (const name of shown) keys.push(`ns:${name}`);
  }
  return keys;
}
