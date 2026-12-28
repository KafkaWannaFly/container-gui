import type { ContainerSummary } from "../../../../types/docker";

export type GroupLogLevel = "debug" | "info" | "warn" | "error" | "event";

export type GLine = {
  seq: number;
  id: string;
  ts: string;
  level: GroupLogLevel;
  text: string;
  plain: string;
};

export const MAX_LINES = 4000;

/** Log lines carry no level field, so guess it from the message. */
export function levelOf(text: string): GroupLogLevel {
  if (/\b(FATAL|ERROR|ERR|PANIC|CRITICAL)\b/i.test(text)) return "error";
  if (/\b(WARN|WARNING)\b/i.test(text)) return "warn";
  if (/\b(DEBUG|TRACE)\b/i.test(text)) return "debug";
  return "info";
}

export function containerDisplayName(ctr: ContainerSummary): string {
  return (ctr.names[0] ?? ctr.id.slice(0, 12)).replace(/^\//, "");
}

export function isNearAnchor(anchor: string | null, ts: string): boolean {
  return Boolean(anchor && ts && Math.abs(new Date(ts).getTime() - new Date(anchor).getTime()) <= 2000);
}
