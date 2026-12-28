import { describe, expect, it } from "vitest";
import { isNearTimestamp, tailToNumber, trimLogBuffer } from "./logBuffer";

describe("trimLogBuffer", () => {
  it("leaves buffers at or below maxLines untouched", () => {
    const buf = [1, 2, 3, 4, 5];
    trimLogBuffer(buf, 5, 2);
    expect(buf).toEqual([1, 2, 3, 4, 5]);
  });

  it("drops oldest items down to maxLines - dropChunk when exceeding maxLines", () => {
    const buf = [1, 2, 3, 4, 5, 6];
    trimLogBuffer(buf, 5, 2);
    expect(buf).toEqual([4, 5, 6]);
  });

  it("handles large bursts past maxLines", () => {
    const buf = Array.from({ length: 12 }, (_, i) => i);
    trimLogBuffer(buf, 5, 2);
    expect(buf).toEqual([9, 10, 11]);
  });
});

describe("tailToNumber", () => {
  it("returns null for 'all', 'since', and non-numeric strings", () => {
    expect(tailToNumber("all")).toBeNull();
    expect(tailToNumber("since")).toBeNull();
    expect(tailToNumber("abc")).toBeNull();
  });

  it("parses numeric tail options", () => {
    expect(tailToNumber("100")).toBe(100);
    expect(tailToNumber("500")).toBe(500);
    expect(tailToNumber("5000")).toBe(5000);
  });
});

describe("isNearTimestamp", () => {
  it("returns false when either timestamp is null", () => {
    expect(isNearTimestamp(null, 1000)).toBe(false);
    expect(isNearTimestamp(1000, null)).toBe(false);
    expect(isNearTimestamp(null, null)).toBe(false);
  });

  it("checks inclusive proximity within the window", () => {
    expect(isNearTimestamp(10_000, 12_000)).toBe(true);
    expect(isNearTimestamp(10_000, 8_000)).toBe(true);
    expect(isNearTimestamp(10_000, 12_001)).toBe(false);
    expect(isNearTimestamp(10_000, 7_999)).toBe(false);
  });
});
