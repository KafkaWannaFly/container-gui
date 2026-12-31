import { filterLogLines, type LogLine, type LogSource } from "../../../../components/logs";
import { formatStamp, type Level } from "../../../../components/logs/logParse";
import type { KubeObjectDetail, KubePodLogTarget } from "../../../../types/kubernetes";
import { asArray, asRecord, asString } from "../types";

export const MAX_LINES = 20_000;
export const DROP_CHUNK = 2_000;
export const MAX_WORKLOAD_PODS = 12;

export const SOURCE_PALETTE = [
  "var(--teal)",
  "var(--lav)",
  "var(--amber)",
  "var(--green)",
  "var(--coral)",
  "var(--violet)",
] as const;

export type LevelFilter = "all" | Level;
export type ViewMode = "merged" | "split";

export interface RawLogTarget {
  pod: string;
  container: string;
  state: string;
}

export interface KubeParsedLine extends LogLine {
  pod: string;
  container: string;
  sourceKey: string;
  sourceLabel: string;
  tsMs: number | null;
}

export interface KubeLogSource extends LogSource {
  pod: string;
  container: string;
  secondary: string | null;
}

export function sourceKeyOf(pod: string, container: string): string {
  return `${pod}\0${container}`;
}

export function parseTargetsKey(targetsKey: string): KubePodLogTarget[] {
  if (!targetsKey) return [];
  return targetsKey
    .split("\n")
    .filter(Boolean)
    .map((entry) => {
      const [pod = "", container = ""] = entry.split("\0");
      return { pod, container };
    });
}

export function isUnscheduledPendingPod(detail: KubeObjectDetail): boolean {
  if (detail.kind !== "Pod") return false;
  const spec = asRecord(detail.object.spec);
  const status = asRecord(detail.object.status);
  const phase = asString(status.phase);
  const nodeName = asString(spec.nodeName);
  const statuses = [...asArray(status.containerStatuses), ...asArray(status.initContainerStatuses)];
  return phase === "Pending" && !nodeName && statuses.length === 0;
}

export function extractRawTargets(detail: KubeObjectDetail, unscheduledPending: boolean): RawLogTarget[] {
  if (unscheduledPending) return [];
  if (detail.kind === "Pod") {
    const spec = asRecord(detail.object.spec);
    const status = asRecord(detail.object.status);
    const statusMap = new Map<string, string>();
    for (const raw of [
      ...asArray(status.containerStatuses),
      ...asArray(status.initContainerStatuses),
      ...asArray(status.ephemeralContainerStatuses),
    ]) {
      const st = asRecord(raw);
      const cname = asString(st.name);
      const stateObj = asRecord(st.state);
      const label = stateObj.running
        ? "Running"
        : stateObj.terminated
          ? asRecord(stateObj.terminated).exitCode === 0
            ? "Succeeded"
            : "Terminated"
          : asString(asRecord(stateObj.waiting).reason, "Waiting");
      if (cname) statusMap.set(cname, label);
    }
    const names = [
      ...asArray(spec.containers),
      ...asArray(spec.initContainers),
      ...asArray(spec.ephemeralContainers),
    ]
      .map((c) => asString(asRecord(c).name))
      .filter(Boolean);
    return [...new Set(names)].map((container) => ({
      pod: detail.name,
      container,
      state: statusMap.get(container) ?? asString(status.phase, "Unknown"),
    }));
  }

  const pods = detail.related.pods.slice(0, MAX_WORKLOAD_PODS);
  if (!pods.length) return [];

  const spec = asRecord(detail.object.spec);
  const fallbackContainer =
    asArray(asRecord(asRecord(spec.template).spec).containers)
      .map((c) => asString(asRecord(c).name))
      .find(Boolean) ?? "";

  const totalContainers = pods.reduce((sum, p) => sum + Math.max(1, p.containers.length), 0);
  const primaryOnly = totalContainers > 24;
  const targets: RawLogTarget[] = [];
  for (const pod of pods) {
    if (pod.containers.length > 0) {
      const list = primaryOnly ? pod.containers.slice(0, 1) : pod.containers;
      for (const c of list) {
        if (c.name) targets.push({ pod: pod.name, container: c.name, state: c.state || pod.state });
      }
    } else if (fallbackContainer && pod.node) {
      targets.push({ pod: pod.name, container: fallbackContainer, state: pod.state });
    }
  }
  return targets;
}

export function buildLogSources(
  targetsKey: string,
  isPod: boolean,
  stateByTarget: Map<string, string>,
): KubeLogSource[] {
  if (!targetsKey) return [];
  const parsed = targetsKey.split("\n").map((entry) => {
    const [pod = "", container = ""] = entry.split("\0");
    return { pod, container };
  });
  const perPodCounts = new Map<string, number>();
  for (const t of parsed) perPodCounts.set(t.pod, (perPodCounts.get(t.pod) ?? 0) + 1);
  const multiContainerWorkload = !isPod && [...perPodCounts.values()].some((n) => n > 1);
  return parsed.map((t, idx) => {
    const key = sourceKeyOf(t.pod, t.container);
    return {
      id: key,
      pod: t.pod,
      container: t.container,
      label: isPod ? t.container : multiContainerWorkload ? `${t.pod}/${t.container}` : t.pod,
      secondary: isPod ? null : t.container,
      state: stateByTarget.get(key) ?? "Running",
      color: SOURCE_PALETTE[idx % SOURCE_PALETTE.length] ?? SOURCE_PALETTE[0],
    };
  });
}

export function filterKubeLogLines(
  lines: KubeParsedLine[],
  clearedSeq: number,
  hiddenSet: Set<string>,
  level: LevelFilter,
  matchAny?: (...texts: string[]) => boolean,
): { rows: KubeParsedLine[]; visible: KubeParsedLine[]; counts: Record<Level, number> } {
  return filterLogLines(lines, {
    hidden: hiddenSet,
    cleared: (line) => clearedSeq >= 0 && line.seq <= clearedSeq,
    level,
    matches: matchAny ? (line) => matchAny(line.plain, line.sourceLabel) : undefined,
  });
}

export function formatSavedLogs(rows: KubeParsedLine[], zone: string | null, showSourceTag: boolean): string {
  return rows
    .map((line) => {
      const parts: string[] = [];
      if (zone && line.ts) parts.push(formatStamp(line, zone));
      if (showSourceTag) parts.push(`[${line.sourceLabel}]`);
      parts.push(line.plain);
      return parts.join(" ");
    })
    .join("\n");
}
