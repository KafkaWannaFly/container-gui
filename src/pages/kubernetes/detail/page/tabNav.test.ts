import { describe, expect, it } from "vitest";
import type { KubeTabDef } from "../model";
import { nextTabKey, resolveActiveTab } from "./tabNav";

const TABS: KubeTabDef[] = [
  { key: "overview", label: "Overview", icon: "info", scope: "shared" },
  { key: "pods", label: "Pods", icon: "layers", scope: "specific" },
  { key: "events", label: "Events", icon: "bell", scope: "shared" },
  { key: "yaml", label: "YAML", icon: "code", scope: "shared" },
];

describe("page/tabNav", () => {
  describe("resolveActiveTab", () => {
    it("returns matching tab param when valid", () => {
      expect(resolveActiveTab(TABS, "events")).toBe("events");
    });

    it("falls back to overview when param is null or unknown", () => {
      expect(resolveActiveTab(TABS, null)).toBe("overview");
      expect(resolveActiveTab(TABS, "unknown")).toBe("overview");
    });
  });

  describe("nextTabKey", () => {
    it("wraps forward and backward with ArrowRight and ArrowLeft", () => {
      expect(nextTabKey(TABS, "overview", "ArrowRight")).toBe("pods");
      expect(nextTabKey(TABS, "yaml", "ArrowRight")).toBe("overview");
      expect(nextTabKey(TABS, "overview", "ArrowLeft")).toBe("yaml");
      expect(nextTabKey(TABS, "events", "ArrowLeft")).toBe("pods");
    });

    it("jumps to first and last with Home and End", () => {
      expect(nextTabKey(TABS, "events", "Home")).toBe("overview");
      expect(nextTabKey(TABS, "overview", "End")).toBe("yaml");
    });

    it("returns null for non-navigation keys or missing current tab", () => {
      expect(nextTabKey(TABS, "overview", "Enter")).toBeNull();
      expect(nextTabKey(TABS, "missing", "ArrowRight")).toBeNull();
      expect(nextTabKey([], "overview", "ArrowRight")).toBeNull();
    });
  });
});
