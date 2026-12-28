import { format } from "date-fns";
import { afterEach, describe, expect, it, vi } from "vitest";
import { compactDuration, isZeroTime, localTime, nsDuration, shellJoin, uptimeSince } from "./format";

describe("isZeroTime", () => {
  it("treats null, undefined, empty string, and Docker zero timestamp as zero", () => {
    expect(isZeroTime(null)).toBe(true);
    expect(isZeroTime(undefined)).toBe(true);
    expect(isZeroTime("")).toBe(true);
    expect(isZeroTime("0001-01-01T00:00:00Z")).toBe(true);
    expect(isZeroTime("0001-01-01T00:00:00.000000000Z")).toBe(true);
  });

  it("returns false for real ISO timestamps", () => {
    expect(isZeroTime("2026-09-23T15:04:05Z")).toBe(false);
    expect(isZeroTime("1970-01-01T00:00:00Z")).toBe(false);
  });
});

describe("localTime", () => {
  it("returns an em-dash for zero, missing, or invalid timestamps", () => {
    expect(localTime(null)).toBe("—");
    expect(localTime(undefined)).toBe("—");
    expect(localTime("")).toBe("—");
    expect(localTime("0001-01-01T00:00:00Z")).toBe("—");
    expect(localTime("not-a-date")).toBe("—");
  });

  it("formats a valid ISO timestamp with the default or custom pattern", () => {
    const iso = "2026-09-23T15:04:05.000Z";
    const expectedDefault = format(new Date(iso), "yyyy-MM-dd HH:mm:ss");
    const expectedCustom = format(new Date(iso), "yyyy/MM/dd");

    expect(localTime(iso)).toBe(expectedDefault);
    expect(localTime(iso, "yyyy/MM/dd")).toBe(expectedCustom);
  });
});

describe("compactDuration", () => {
  it("clamps negative and sub-second values to 0s", () => {
    expect(compactDuration(-5000)).toBe("0s");
    expect(compactDuration(0)).toBe("0s");
    expect(compactDuration(999)).toBe("0s");
  });

  it("formats seconds, minutes, hours, and days compactly", () => {
    expect(compactDuration(42_000)).toBe("42s");
    expect(compactDuration(60_000)).toBe("1m 0s");
    expect(compactDuration(125_000)).toBe("2m 5s");
    expect(compactDuration(3_600_000)).toBe("1h 0m");
    expect(compactDuration(3_720_000)).toBe("1h 2m");
    expect(compactDuration(86_400_000)).toBe("1d 0h 0m");
    expect(compactDuration((4 * 86_400 + 6 * 3_600 + 21 * 60 + 59) * 1000)).toBe("4d 6h 21m");
  });
});

describe("uptimeSince", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns an em-dash for zero or missing timestamps", () => {
    expect(uptimeSince(null)).toBe("—");
    expect(uptimeSince(undefined)).toBe("—");
    expect(uptimeSince("0001-01-01T00:00:00Z")).toBe("—");
  });

  it("computes elapsed uptime from the current clock and clamps future timestamps to 0s", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-23T12:00:00Z"));

    expect(uptimeSince("2026-09-23T10:30:00Z")).toBe("1h 30m");
    expect(uptimeSince("2026-09-20T06:00:00Z")).toBe("3d 6h 0m");
    expect(uptimeSince("2026-09-23T12:05:00Z")).toBe("0s");
  });
});

describe("nsDuration", () => {
  it("returns an em-dash for null, undefined, or zero", () => {
    expect(nsDuration(null)).toBe("—");
    expect(nsDuration(undefined)).toBe("—");
    expect(nsDuration(0)).toBe("—");
  });

  it("formats sub-second durations in ms and >= 1s durations in s", () => {
    expect(nsDuration(500_000)).toBe("0.5ms");
    expect(nsDuration(250_000_000)).toBe("250ms");
    expect(nsDuration(999_000_000)).toBe("999ms");
    expect(nsDuration(1_000_000_000)).toBe("1s");
    expect(nsDuration(30_000_000_000)).toBe("30s");
    expect(nsDuration(1_500_000_000)).toBe("1.5s");
  });
});

describe("shellJoin", () => {
  it("returns empty string for null, undefined, or empty argv", () => {
    expect(shellJoin(null)).toBe("");
    expect(shellJoin(undefined)).toBe("");
    expect(shellJoin([])).toBe("");
  });

  it("leaves shell-safe arguments unquoted and JSON-quotes special or empty arguments", () => {
    expect(shellJoin(["nginx", "-g", "/etc/nginx/nginx.conf", "FOO=bar", "user@host:8080"])).toBe(
      "nginx -g /etc/nginx/nginx.conf FOO=bar user@host:8080",
    );
    expect(shellJoin(["sh", "-c", "echo hello world", "", 'a"b'])).toBe(
      'sh -c "echo hello world" "" "a\\"b"',
    );
  });
});
