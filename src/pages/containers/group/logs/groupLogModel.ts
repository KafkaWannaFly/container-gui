import type { LogLine } from "../../../../components/logs";
import type { ContainerSummary } from "../../../../types/docker";

export type GroupLogLevel = LogLine["level"];

export type GLine = LogLine;

export const MAX_LINES = 4000;
export const DROP_CHUNK = 500;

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

export { isNearAnchor } from "../../../../components/logs";
