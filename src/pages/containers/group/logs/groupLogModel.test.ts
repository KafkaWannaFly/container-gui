import { describe, expect, it } from "vitest";
import type { ContainerSummary } from "../../../../types/docker";
import { containerDisplayName, isNearAnchor, levelOf } from "./groupLogModel";

describe("levelOf", () => {
  it("classifies error, warn, debug, and defaults to info", () => {
    expect(levelOf("FATAL crash")).toBe("error");
    expect(levelOf("warning: deprecated")).toBe("warn");
    expect(levelOf("TRACE enter")).toBe("debug");
    expect(levelOf("server listening")).toBe("info");
  });
});

describe("containerDisplayName", () => {
  it("strips leading slash from primary container name or falls back to short id", () => {
    expect(
      containerDisplayName({ id: "abcdef1234567890", names: ["/api-1"] } as unknown as ContainerSummary),
    ).toBe("api-1");
    expect(containerDisplayName({ id: "abcdef1234567890", names: [] } as unknown as ContainerSummary)).toBe(
      "abcdef123456",
    );
  });
});

describe("isNearAnchor", () => {
  it("matches timestamps within ±2s of anchor", () => {
    const anchor = "2026-03-15T10:20:30.000Z";
    expect(isNearAnchor(anchor, "2026-03-15T10:20:32.000Z")).toBe(true);
    expect(isNearAnchor(anchor, "2026-03-15T10:20:28.000Z")).toBe(true);
    expect(isNearAnchor(anchor, "2026-03-15T10:20:32.001Z")).toBe(false);
    expect(isNearAnchor(null, "2026-03-15T10:20:30.000Z")).toBe(false);
    expect(isNearAnchor(anchor, "")).toBe(false);
  });
});
