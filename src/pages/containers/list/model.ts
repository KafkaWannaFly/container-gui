import type { ContainerActionKind } from "../../../services/tauriApi";
import type { ContainerStats, ContainerSummary, PortMapping } from "../../../types/docker";

export type ActionKind = ContainerActionKind;

export type ContainerRow = ContainerSummary & { kind: "container"; key: string };
export type ComposeGroupRow = { kind: "group"; key: string; project: string; children: ContainerRow[] };
export type Row = ContainerRow | ComposeGroupRow;

export const STATS_INTERVAL_MS = 2_000;

/** Which container states each action is valid for. */
export function actionApplies(action: ActionKind, state: string): boolean {
  switch (action) {
    case "start":
      return state === "exited" || state === "created" || state === "dead";
    case "stop":
    case "restart":
    case "kill":
    case "pause":
      return state === "running";
    case "unpause":
      return state === "paused";
    case "remove":
      return true;
  }
}

/** Docker lists a binding once for IPv4 and once for IPv6; show it once. */
export function uniquePorts(ports: PortMapping[]): PortMapping[] {
  return ports.filter(
    (port) =>
      port.ip !== "::" ||
      !ports.some((p) => p.ip === "0.0.0.0" && p.publicPort === port.publicPort && p.type === port.type),
  );
}

/** Every compose project collapses into one parent row, even with a single container. */
export function buildContainerTree(rows: ContainerSummary[]): Row[] {
  const buckets = new Map<string, ContainerRow[]>();
  const order: ({ type: "container"; row: ContainerRow } | { type: "group"; project: string })[] = [];

  for (const container of rows) {
    const row: ContainerRow = { ...container, kind: "container", key: container.id };
    const project = container.composeProject;
    if (!project) {
      order.push({ type: "container", row });
      continue;
    }
    if (!buckets.has(project)) {
      buckets.set(project, []);
      order.push({ type: "group", project });
    }
    buckets.get(project)?.push(row);
  }

  const result: Row[] = [];
  for (const entry of order) {
    if (entry.type === "container") {
      result.push(entry.row);
      continue;
    }
    const children = buckets.get(entry.project) ?? [];
    result.push({ kind: "group", key: `compose:${entry.project}`, project: entry.project, children });
  }
  return result;
}

export function sumStats(stats: ContainerStats[]): { cpu: number; memory: number } {
  let cpu = 0;
  let memory = 0;
  for (const item of stats) {
    cpu += item.cpuPercent ?? 0;
    memory += item.memoryUsage;
  }
  return { cpu, memory };
}

export function groupTotals(
  children: ContainerRow[],
  statsById: Map<string, ContainerStats>,
): { cpu: number; memory: number } {
  return children.reduce(
    (acc, child) => {
      const item = statsById.get(child.id);
      acc.cpu += item?.cpuPercent ?? 0;
      acc.memory += item?.memoryUsage ?? 0;
      return acc;
    },
    { cpu: 0, memory: 0 },
  );
}

export function groupEligibleIds(children: ContainerRow[], action: ActionKind): string[] {
  return children.filter((child) => actionApplies(action, child.state)).map((child) => child.id);
}
