import { describe, expect, it } from "vitest";
import {
  formatJobPolicyBits,
  formatResourceMap,
  formatResourcesPair,
  formatToleration,
  resolvePodTemplate,
} from "./format";

describe("template/format", () => {
  describe("formatToleration", () => {
    it("formats Equal toleration with value, effect, and seconds", () => {
      expect(
        formatToleration({
          key: "node.kubernetes.io/unreachable",
          operator: "Equal",
          value: "true",
          effect: "NoExecute",
          tolerationSeconds: 300,
        }),
      ).toBe("node.kubernetes.io/unreachable=true (NoExecute, 300s)");
    });

    it("formats Exists toleration with wildcard defaults", () => {
      expect(formatToleration({ operator: "Exists" })).toBe("*:Exists (AllEffects)");
    });

    it("handles zero tolerationSeconds", () => {
      expect(
        formatToleration({ key: "gpu", operator: "Exists", effect: "NoSchedule", tolerationSeconds: 0 }),
      ).toBe("gpu:Exists (NoSchedule, 0s)");
    });
  });

  describe("formatResourceMap", () => {
    it("returns 'none' for empty map", () => {
      expect(formatResourceMap({})).toBe("none");
    });

    it("joins entries with commas", () => {
      expect(formatResourceMap({ cpu: "100m", memory: "128Mi" })).toBe("cpu: 100m, memory: 128Mi");
    });
  });

  describe("formatResourcesPair", () => {
    it("formats both requests and limits", () => {
      expect(
        formatResourcesPair({
          requests: { cpu: "250m" },
          limits: { cpu: "500m", memory: "512Mi" },
        }),
      ).toBe("Req: cpu: 250m · Lim: cpu: 500m, memory: 512Mi");
    });

    it("handles missing requests and limits", () => {
      expect(formatResourcesPair({})).toBe("Req: none · Lim: none");
    });
  });

  describe("formatJobPolicyBits", () => {
    it("includes only present numeric fields", () => {
      expect(
        formatJobPolicyBits({
          completions: 3,
          parallelism: 2,
          backoffLimit: 0,
          ttlSecondsAfterFinished: 600,
        }),
      ).toEqual(["completions: 3", "parallelism: 2", "backoffLimit: 0", "ttlAfterFinished: 600s"]);
    });

    it("returns empty array when no policy fields are present", () => {
      expect(formatJobPolicyBits({})).toEqual([]);
    });
  });

  describe("resolvePodTemplate", () => {
    it("extracts direct template for non-CronJob workloads", () => {
      const result = resolvePodTemplate({ template: { spec: { containers: [] } } }, false);
      expect(result.jobSpec).toBeNull();
      expect(result.template).toEqual({ spec: { containers: [] } });
    });

    it("extracts jobTemplate.spec and nested template for CronJob", () => {
      const result = resolvePodTemplate(
        { jobTemplate: { spec: { backoffLimit: 2, template: { metadata: { labels: { a: "b" } } } } } },
        true,
      );
      expect(result.jobSpec).toEqual({ backoffLimit: 2, template: { metadata: { labels: { a: "b" } } } });
      expect(result.template).toEqual({ metadata: { labels: { a: "b" } } });
    });
  });
});
