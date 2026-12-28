import { describe, expect, it } from "vitest";
import { makeKubeNode } from "../../../test/fixtures/kube";
import type { KubeSnapshot } from "../../../types/kubernetes";
import {
  MIN_GRAPH_WIDTH,
  MIN_TREE_WIDTH,
  SPLITTER_WIDTH,
  clampTreeWidth,
  defaultTreeWidth,
  expandableKeys,
  isSystemNamespace,
  maxTreeWidth,
} from "./helpers";

describe("isSystemNamespace", () => {
  it("matches kube- prefixed namespaces only", () => {
    expect(isSystemNamespace("kube-system")).toBe(true);
    expect(isSystemNamespace("kube-public")).toBe(true);
    expect(isSystemNamespace("default")).toBe(false);
    expect(isSystemNamespace("my-kube-app")).toBe(false);
  });
});

describe("tree width helpers", () => {
  it("computes clamped default and max tree widths", () => {
    expect(defaultTreeWidth(800)).toBe(300);
    expect(defaultTreeWidth(1400)).toBeCloseTo(364);
    expect(defaultTreeWidth(2000)).toBe(420);

    expect(maxTreeWidth(1000)).toBe(1000 - MIN_GRAPH_WIDTH - SPLITTER_WIDTH);
    expect(maxTreeWidth(400)).toBe(MIN_TREE_WIDTH);

    expect(clampTreeWidth(100, 1000)).toBe(MIN_TREE_WIDTH);
    expect(clampTreeWidth(900, 1000)).toBe(maxTreeWidth(1000));
    expect(clampTreeWidth(350, 1000)).toBe(350);
  });
});

describe("expandableKeys", () => {
  it("collects workload and pod keys within shown namespaces and namespace keys when grouped", () => {
    const snapshot: KubeSnapshot = {
      namespaces: ["default", "empty", "other"],
      nodes: [
        makeKubeNode({ id: "dep-1", kind: "Deployment", namespace: "default" }),
        makeKubeNode({ id: "pod-1", kind: "Pod", namespace: "default" }),
        makeKubeNode({ id: "svc-1", kind: "Service", namespace: "default" }),
        makeKubeNode({ id: "pod-2", kind: "Pod", namespace: "other" }),
      ],
      edges: [],
      warnings: [],
    };

    expect(expandableKeys(snapshot, ["default"], false)).toEqual(["w:dep-1", "p:pod-1"]);
    expect(expandableKeys(snapshot, ["default", "empty"], true)).toEqual([
      "w:dep-1",
      "p:pod-1",
      "ns:default",
      "ns:empty",
    ]);
  });
});
