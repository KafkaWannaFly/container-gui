import { describe, expect, it } from "vitest";
import { filterLogLines, formatLogLines, type LogLine, type LogSource } from "./logModel";
import { parseLine } from "./logParse";

function line(seq: number, sourceId: string, text: string, extra: Partial<LogLine> = {}): LogLine {
  return {
    ...parseLine(
      { ts: `2026-03-15T10:20:${String(seq).padStart(2, "0")}.000Z`, stream: "stdout", text },
      seq,
    ),
    sourceId,
    ...extra,
  };
}

const SOURCES = new Map<string, LogSource>([
  ["a", { id: "a", label: "app", color: "var(--teal)" }],
  ["b", { id: "b", label: "sidecar", color: "var(--lav)" }],
]);

describe("filterLogLines", () => {
  it("applies clearing, hidden sources, levels, events, search and counts", () => {
    const lines = [
      line(0, "a", "hello"),
      line(1, "a", "ERROR failed"),
      line(2, "b", "WARN slow"),
      line(3, "a", "started", { level: "event", event: true }),
    ];

    const result = filterLogLines(lines, {
      cleared: (item) => item.seq <= 0,
      hidden: new Set(["b"]),
      level: "error",
      matches: (item) => item.plain.includes("failed"),
    });

    expect(result.visible.map((item) => item.seq)).toEqual([1, 3]);
    expect(result.rows.map((item) => item.seq)).toEqual([1]);
    expect(result.counts).toEqual({ debug: 0, info: 0, warn: 0, error: 1 });
  });

  it("hides lifecycle events when events is false", () => {
    const lines = [line(0, "a", "hello"), line(1, "a", "started", { level: "event", event: true })];
    const result = filterLogLines(lines, { level: "all", events: false });
    expect(result.rows.map((item) => item.seq)).toEqual([0]);
  });

  it("returns all visible lines without a second pass when no row filter is active", () => {
    const lines = [line(0, "a", "hello"), line(1, "b", "world"), line(2, "a", "ERROR failed")];
    const result = filterLogLines(lines, { level: "all" });
    expect(result.rows).toBe(result.visible);
    expect(result.rows.map((item) => item.seq)).toEqual([0, 1, 2]);
    expect(result.counts).toEqual({ debug: 0, info: 2, warn: 0, error: 1 });
  });
});

describe("formatLogLines", () => {
  it("adds UTC timestamps and source labels, and can omit either", () => {
    const rows = [line(0, "a", "hello")];
    expect(formatLogLines(rows, SOURCES, "UTC", true)).toBe("2026-03-15 10:20:00.000 [app] hello");
    expect(formatLogLines(rows, SOURCES, null, false)).toBe("hello");
  });
});
