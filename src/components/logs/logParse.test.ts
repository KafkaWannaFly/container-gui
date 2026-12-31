import { describe, expect, it } from "vitest";
import {
  epochMs,
  formatStamp,
  formatTimestamp,
  inferLevel,
  LEVEL_RANK,
  LOCAL_TZ,
  offsetMinutes,
  parseJsonLine,
  parseLine,
  resolveZone,
  sortKey,
  stampsLabelOf,
  zoneCities,
  zoneOffset,
} from "./logParse";

describe("LEVEL_RANK", () => {
  it("orders debug < info < warn < error", () => {
    expect(LEVEL_RANK.debug).toBeLessThan(LEVEL_RANK.info);
    expect(LEVEL_RANK.info).toBeLessThan(LEVEL_RANK.warn);
    expect(LEVEL_RANK.warn).toBeLessThan(LEVEL_RANK.error);
  });
});

describe("inferLevel", () => {
  it("prioritizes explicit level markers over loose words", () => {
    expect(inferLevel("level=warn failed to connect with error")).toBe("warn");
    expect(inferLevel('lvl: "debug" critical path')).toBe("debug");
    expect(inferLevel("severity=fatal shutting down")).toBe("error");
    expect(inferLevel("[notice] error count is 0")).toBe("info");
    expect(inferLevel("[ERROR] disk full")).toBe("error");
  });

  it("infers from loose level words near the start of the line", () => {
    expect(inferLevel("CRITICAL: database unreachable")).toBe("error");
    expect(inferLevel("WARNING deprecated flag")).toBe("warn");
    expect(inferLevel("TRACE entering handler")).toBe("debug");
    expect(inferLevel("server started on port 8080")).toBe("info");
  });

  it("does not treat numeric brackets in plain text as pino levels", () => {
    expect(inferLevel("[50] worker started")).toBe("info");
    expect(inferLevel("[40] request handled")).toBe("info");
  });

  it("ignores level words past the first 160 characters", () => {
    const padding = "x".repeat(170);
    expect(inferLevel(`${padding} ERROR inside payload`)).toBe("info");
  });
});

const makeJsonLog = (level: number, msg = "hello") =>
  parseLine({ stream: "stdout", ts: "", text: JSON.stringify({ level, msg }) }, 0);

describe("parseLine", () => {
  it("parses plain text lines and strips ANSI into plain while preserving raw text", () => {
    const parsed = parseLine(
      {
        stream: "stderr",
        ts: "2026-03-15T10:20:30.123456789Z",
        text: "\x1b[31mERROR\x1b[0m connection refused",
      },
      7,
    );

    expect(parsed.seq).toBe(7);
    expect(parsed.stream).toBe("stderr");
    expect(parsed.text).toBe("\x1b[31mERROR\x1b[0m connection refused");
    expect(parsed.plain).toBe("ERROR connection refused");
    expect(parsed.level).toBe("error");
    expect(parsed.sortKey).toBe("2026-03-15T10:20:30.123456789Z");
    expect(parsed.ms).toBe(Date.parse("2026-03-15T10:20:30.123Z"));
    expect(parsed.json).toBeUndefined();
  });

  it("parses structured JSON logs, extracts message/level/fields, and drops time keys", () => {
    const parsed = parseLine(
      {
        stream: "stdout",
        ts: "2026-03-15T10:20:30.5Z",
        text: JSON.stringify({
          time: "2026-03-15T10:20:30Z",
          "@timestamp": "2026-03-15T10:20:30Z",
          level: "warn",
          msg: "slow query",
          durationMs: 412,
          nested: { table: "users" },
        }),
      },
      1,
    );

    expect(parsed.level).toBe("warn");
    expect(parsed.json?.msg).toBe("slow query");
    expect(parsed.json?.fields).toEqual([
      ["durationMs", "412"],
      ["nested", '{"table":"users"}'],
    ]);
  });

  it("maps pino/bunyan numeric JSON levels and falls back to msg inference for unknown numbers", () => {
    expect(makeJsonLog(10).level).toBe("debug");
    expect(makeJsonLog(20).level).toBe("debug");
    expect(makeJsonLog(30).level).toBe("info");
    expect(makeJsonLog(40).level).toBe("warn");
    expect(makeJsonLog(50).level).toBe("error");
    expect(makeJsonLog(60).level).toBe("error");
    expect(makeJsonLog(99, "FATAL crash").level).toBe("error");
  });

  it("falls back to text inference when braces are not valid JSON", () => {
    const parsed = parseLine({ stream: "stdout", ts: "", text: "{not valid json WARN}" }, 2);
    expect(parsed.json).toBeUndefined();
    expect(parsed.level).toBe("warn");
  });

  it("defers JSON parsing at ingest while keeping level parity for common shapes", () => {
    const cases = [
      JSON.stringify({ level: "warn", msg: "slow query", durationMs: 412 }),
      JSON.stringify({ level: 50, msg: "boom" }),
      JSON.stringify({ level: 30, msg: "ok" }),
      JSON.stringify({ msg: "FATAL crash" }),
      JSON.stringify({ time: "2026-03-15T10:20:30Z", level: "info", msg: "hello" }),
    ];
    for (const text of cases) {
      const eager = parseLine({ stream: "stdout", ts: "", text }, 0);
      const deferred = parseLine({ stream: "stdout", ts: "", text }, 0, { deferJson: true });
      expect(deferred.json).toBeUndefined();
      expect(deferred.jsonCandidate).toBe(true);
      expect(deferred.level).toBe(eager.level);
      const lazy = parseJsonLine(deferred.plain);
      expect(lazy?.msg).toBe(eager.json?.msg);
      expect(lazy?.fields).toEqual(eager.json?.fields);
    }
  });

  it("parseJsonLine returns null for invalid JSON", () => {
    expect(parseJsonLine("{not valid json WARN}")).toBeNull();
  });
});

describe("timestamps and time zones", () => {
  it("pads fractional seconds in sortKey to 9 digits for lexicographic ordering", () => {
    expect(sortKey("2026-03-15T10:20:30Z")).toBe("2026-03-15T10:20:30.000000000Z");
    expect(sortKey("2026-03-15T10:20:30.5Z")).toBe("2026-03-15T10:20:30.500000000Z");
    expect(sortKey("2026-03-15T10:20:30.123456789Z")).toBe("2026-03-15T10:20:30.123456789Z");
    expect(sortKey("not-a-utc-stamp")).toBe("not-a-utc-stamp");
    expect(sortKey("2026-03-15T10:20:30.09Z") < sortKey("2026-03-15T10:20:30.1Z")).toBe(true);
  });

  it("converts nanosecond ISO timestamps to epoch milliseconds", () => {
    expect(epochMs("2026-03-15T10:20:30.987654321Z")).toBe(Date.parse("2026-03-15T10:20:30.987Z"));
    expect(Number.isNaN(epochMs(""))).toBe(true);
  });

  it("formats timestamps in a target IANA time zone and falls back on invalid timestamps", () => {
    const ts = "2026-03-15T10:20:30.456789Z";
    expect(formatTimestamp(ts, "UTC")).toBe("2026-03-15 10:20:30.456");
    expect(formatTimestamp(ts, "Asia/Tokyo")).toBe("2026-03-15 19:20:30.456");
    expect(formatTimestamp("invalid", "UTC")).toBe("invalid");

    const parsed = parseLine({ stream: "stdout", ts, text: "hi" }, 0);
    expect(formatStamp(parsed, "UTC")).toBe("2026-03-15 10:20:30.456");
  });

  it("resolves zone names, city descriptions, offsets, and stamp labels", () => {
    expect(resolveZone("off")).toBeNull();
    expect(resolveZone("local")).toBe(LOCAL_TZ);
    expect(resolveZone("UTC")).toBe("UTC");
    expect(resolveZone("Asia/Tokyo")).toBe("Asia/Tokyo");
    expect(resolveZone("Invalid/Zone_Name")).toBe(LOCAL_TZ);

    expect(zoneCities("local", LOCAL_TZ)).toBe(" (local time)");
    expect(zoneCities("Asia/Tokyo", "Asia/Tokyo")).toBe(" (Tokyo, Seoul)");
    expect(zoneCities("UTC", "UTC")).toBe("");

    expect(offsetMinutes("+05:30")).toBe(330);
    expect(offsetMinutes("-04:00")).toBe(-240);
    expect(offsetMinutes("+00:00")).toBe(0);

    expect(zoneOffset("UTC")).toBe("+00:00");
    expect(zoneOffset("Asia/Tokyo")).toBe("+09:00");
    expect(zoneOffset("Asia/Kolkata")).toBe("+05:30");

    expect(stampsLabelOf("off", null)).toBe("Hidden");
    expect(stampsLabelOf("local", LOCAL_TZ)).toBe("Local");
    expect(stampsLabelOf("UTC", "UTC")).toBe("UTC");
    expect(stampsLabelOf("Asia/Tokyo", "Asia/Tokyo")).toBe("UTC+09:00");
  });
});
