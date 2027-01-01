import type { Level, ParsedLine } from "./logParse";
import { formatStamp } from "./logParse";

/** A log source is anything that emits its own stream: a container, or a pod/container target. */
export interface LogSource {
  id: string;
  label: string;
  secondary?: string | null | undefined;
  color: string;
  /** Optional state label for split-pane headers. */
  state?: string | null | undefined;
  /** Resolved colour for `state`, when the caller has one. */
  stateColor?: string | null | undefined;
  /** Runtime badge shown on tags/pane headers when mixing Docker and Kubernetes streams. */
  kind?: "docker" | "k8s" | undefined;
  /** Full origin shown on hover (e.g. compose project or K8s namespace/pod/container). */
  origin?: string | undefined;
}

export type LogLineLevel = Level | "event";

/** One rendered log line, independent of where it came from. */
export interface LogLine extends Omit<ParsedLine, "level"> {
  sourceId: string;
  level: LogLineLevel;
  /** Lifecycle event line rather than container output. */
  event?: boolean | undefined;
}

export interface LogFilterOptions<T extends LogLine> {
  hidden?: Set<string> | undefined;
  /** Return true for lines before the current Clear point. */
  cleared?: ((line: T) => boolean) | undefined;
  level: "all" | Level;
  /** Whether synthetic lifecycle events are shown. Defaults to true. */
  events?: boolean | undefined;
  /** Extra search matching; true means the line is visible. */
  matches?: ((line: T) => boolean) | undefined;
}

export function filterLogLines<T extends LogLine>(
  lines: T[],
  opts: LogFilterOptions<T>,
): { rows: T[]; visible: T[]; counts: Record<Level, number> } {
  const counts: Record<Level, number> = { debug: 0, info: 0, warn: 0, error: 0 };
  const visible: T[] = [];
  for (const line of lines) {
    if (opts.cleared?.(line)) continue;
    if (opts.hidden?.has(line.sourceId)) continue;
    if (line.level !== "event") counts[line.level] += 1;
    visible.push(line);
  }
  // Fast path: when nothing narrows rows, skip the second pass entirely.
  const noRowFilter = opts.level === "all" && opts.events !== false && !opts.matches;
  const rows = noRowFilter
    ? visible
    : visible.filter((line) => {
        const isEvent = line.level === "event" || line.event === true;
        if (isEvent) {
          if (opts.events === false) return false;
        } else if (opts.level !== "all" && line.level !== opts.level) {
          return false;
        }
        return opts.matches ? opts.matches(line) : true;
      });
  return { rows, visible, counts };
}

export function isNearAnchor(anchor: string | null, ts: string): boolean {
  return Boolean(anchor && ts && Math.abs(new Date(ts).getTime() - new Date(anchor).getTime()) <= 2000);
}

export function formatLogLines(
  rows: LogLine[],
  sources: Map<string, LogSource>,
  zone: string | null,
  showSourceTag: boolean,
): string {
  return rows
    .map((line) => {
      const parts: string[] = [];
      if (zone && line.ts) parts.push(formatStamp(line, zone));
      if (showSourceTag) parts.push(`[${sources.get(line.sourceId)?.label ?? line.sourceId}]`);
      parts.push(line.plain);
      return parts.join(" ");
    })
    .join("\n");
}
