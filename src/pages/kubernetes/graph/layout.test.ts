import { describe, expect, it } from "vitest";
import { GRAPH_ZOOM_MAX, GRAPH_ZOOM_MIN } from "../../../stores/kubernetesStore";
import { makeKubeEdge, makeKubeNode } from "../../../test/fixtures/kube";
import { BAND_GAP, BAND_TOP, FRAME_PAD, LANE_MIN_WIDTHS, NODE_GAP } from "./constants";
import {
  bundleEdges,
  clampZoom,
  computeLanes,
  computeLitNodes,
  edgesByNamespace,
  groupNodes,
  laneOf,
  layout,
  layoutGroups,
  routeEdgePath,
  rowHeight,
  truncate,
} from "./layout";

describe("computeLanes", () => {
  it("enforces minimum lane widths on narrow panels and scales proportionally on wide panels", () => {
    const narrow = computeLanes(400);
    expect(narrow).toHaveLength(4);
    narrow.forEach((lane, index) => {
      expect(lane.width).toBe(LANE_MIN_WIDTHS[index]);
    });
    expect(narrow[0]?.x).toBe(10);

    const wide = computeLanes(1600);
    expect(wide).toHaveLength(4);
    expect(wide[2]!.width).toBeGreaterThan(wide[0]!.width);
    expect(wide[1]!.x).toBeGreaterThan(wide[0]!.x + wide[0]!.width);
  });
});

describe("clampZoom, rowHeight, laneOf, and truncate", () => {
  it("clamps zoom within bounds", () => {
    expect(clampZoom(0.01)).toBe(GRAPH_ZOOM_MIN);
    expect(clampZoom(99)).toBe(GRAPH_ZOOM_MAX);
    expect(clampZoom(1)).toBe(1);
  });

  it("returns configured row heights and lanes with safe defaults", () => {
    expect(rowHeight("Deployment")).toBe(62);
    expect(rowHeight("ConfigMap")).toBe(52);
    expect(rowHeight("UnknownCRD")).toBe(58);

    expect(laneOf("Ingress")).toBe(0);
    expect(laneOf("Service")).toBe(1);
    expect(laneOf("Pod")).toBe(2);
    expect(laneOf("Secret")).toBe(3);
    expect(laneOf("UnknownCRD")).toBe(3);
  });

  it("truncates long strings with an ellipsis", () => {
    expect(truncate("short", 10)).toBe("short");
    expect(truncate("exact", 5)).toBe("exact");
    expect(truncate("abcdefgh", 5)).toBe("abcd…");
  });
});

describe("bundleEdges", () => {
  it("drops frame ownership edges, bundles shared pod edges to the frame, and keeps partial edges per pod", () => {
    const frames = new Map([["Deployment/default/web", ["Pod/default/web-0", "Pod/default/web-1"]]]);
    const frameOf = new Map([
      ["Pod/default/web-0", "Deployment/default/web"],
      ["Pod/default/web-1", "Deployment/default/web"],
    ]);
    const edges = [
      makeKubeEdge({ from: "Deployment/default/web", to: "Pod/default/web-0", family: "own" }),
      makeKubeEdge({ from: "Deployment/default/web", to: "Pod/default/web-1", family: "own" }),
      makeKubeEdge({ from: "Service/default/web", to: "Pod/default/web-0", family: "target" }),
      makeKubeEdge({ from: "Service/default/web", to: "Pod/default/web-1", family: "target" }),
      makeKubeEdge({ from: "Pod/default/web-0", to: "Secret/default/only-zero", family: "use" }),
    ];

    const bundled = bundleEdges(edges, frames, frameOf);
    expect(bundled).toEqual([
      expect.objectContaining({
        from: "Service/default/web",
        to: "Deployment/default/web",
        family: "target",
      }),
      expect.objectContaining({
        from: "Pod/default/web-0",
        to: "Secret/default/only-zero",
        family: "use",
      }),
    ]);
  });
});

describe("edgesByNamespace and groupNodes", () => {
  it("buckets only intra-namespace edges between present nodes", () => {
    const nodes = [
      makeKubeNode({ id: "a1", namespace: "a" }),
      makeKubeNode({ id: "a2", namespace: "a" }),
      makeKubeNode({ id: "b1", namespace: "b" }),
    ];
    const intra = makeKubeEdge({ from: "a1", to: "a2", family: "target" });
    const cross = makeKubeEdge({ from: "a1", to: "b1", family: "target" });
    const missing = makeKubeEdge({ from: "a1", to: "missing", family: "use" });

    const buckets = edgesByNamespace(nodes, [intra, cross, missing]);
    expect(buckets.get("a")).toEqual([intra]);
    expect(buckets.has("b")).toBe(false);
  });

  it("groups nodes alphabetically when grouped, or into a single group when ungrouped", () => {
    const nodes = [
      makeKubeNode({ id: "z1", namespace: "zeta" }),
      makeKubeNode({ id: "a1", namespace: "alpha" }),
    ];

    expect(groupNodes(nodes, ["default"], false)).toEqual([{ namespace: "default", nodes }]);
    expect(groupNodes(nodes, ["zeta", "alpha"], true)).toEqual([
      { namespace: "alpha", nodes: [nodes[1]] },
      { namespace: "zeta", nodes: [nodes[0]] },
    ]);
  });
});

describe("routeEdgePath", () => {
  it("routes vertical cubic curves for same-column nodes and horizontal curves across lanes", () => {
    const top = { x: 100, y: 20, w: 120, h: 60 };
    const bottom = { x: 100, y: 120, w: 120, h: 60 };
    expect(routeEdgePath(top, bottom)).toBe("M160,80 C160,102 160,98 160,120");
    expect(routeEdgePath(bottom, top)).toBe("M160,120 C160,98 160,102 160,80");

    const left = { x: 10, y: 40, w: 100, h: 50 };
    const right = { x: 210, y: 40, w: 100, h: 50 };
    expect(routeEdgePath(left, right)).toBe("M110,65 C165,65 155,65 210,65");
    expect(routeEdgePath(right, left)).toBe("M210,65 C155,65 165,65 110,65");
  });
});

describe("layout and layoutGroups", () => {
  it("frames owned pods inside their workload, aligns neighboring lanes, and computes bounds", () => {
    const lanes = computeLanes(1000);
    const dep = makeKubeNode({ id: "dep", kind: "Deployment", namespace: "default", name: "web" });
    const pod0 = makeKubeNode({ id: "pod0", kind: "Pod", namespace: "default", name: "web-0" });
    const pod1 = makeKubeNode({ id: "pod1", kind: "Pod", namespace: "default", name: "web-1" });
    const svc = makeKubeNode({ id: "svc", kind: "Service", namespace: "default", name: "web" });
    const cfg = makeKubeNode({ id: "cfg", kind: "ConfigMap", namespace: "default", name: "env" });
    const edges = [
      makeKubeEdge({ from: "dep", to: "pod0", family: "own" }),
      makeKubeEdge({ from: "dep", to: "pod1", family: "own" }),
      makeKubeEdge({ from: "svc", to: "pod0", family: "target" }),
      makeKubeEdge({ from: "svc", to: "pod1", family: "target" }),
      makeKubeEdge({ from: "pod0", to: "cfg", family: "use" }),
    ];

    const block = layout([dep, pod0, pod1, svc, cfg], edges, lanes, 0);
    const depBox = block.position.get("dep")!;
    const pod0Box = block.position.get("pod0")!;
    const pod1Box = block.position.get("pod1")!;
    const svcBox = block.position.get("svc")!;

    expect(block.frameOf.get("pod0")).toBe("dep");
    expect(block.frameOf.get("pod1")).toBe("dep");
    expect(pod0Box.x).toBe(depBox.x + FRAME_PAD);
    expect(pod1Box.y).toBe(pod0Box.y + pod0Box.h + FRAME_PAD);
    expect(depBox.h).toBe(rowHeight("Deployment") + FRAME_PAD * 2 + 2 * (rowHeight("Pod") + FRAME_PAD));
    expect(svcBox.x).toBe(lanes[1]!.x);
    expect(block.edges).toHaveLength(2);
    expect(block.width).toBeGreaterThan(lanes[3]!.x + lanes[3]!.width);
    expect(block.height).toBeGreaterThanOrEqual(depBox.y + depBox.h + 16);
  });

  it("stacks namespace bands without interleaving when banded", () => {
    const lanes = computeLanes(1000);
    const a = makeKubeNode({ id: "a", kind: "Deployment", namespace: "alpha", name: "app" });
    const b = makeKubeNode({ id: "b", kind: "Deployment", namespace: "beta", name: "api" });
    const groups = groupNodes([a, b], ["alpha", "beta"], true);

    const banded = layoutGroups(groups, [], lanes, true);
    expect(banded.bands).toHaveLength(2);
    expect(banded.bands[0]).toEqual({ namespace: "alpha", y: BAND_TOP });
    const aBox = banded.position.get("a")!;
    const bBox = banded.position.get("b")!;
    expect(banded.bands[1]!.y).toBeGreaterThanOrEqual(aBox.y + aBox.h + 16 + BAND_GAP);
    expect(bBox.y).toBeGreaterThan(aBox.y + aBox.h + NODE_GAP);

    const single = layoutGroups([{ namespace: "alpha", nodes: [a] }], [], lanes, false);
    expect(single.bands).toEqual([]);
  });
});

describe("computeLitNodes", () => {
  it("lights active node plus its frame or framed pods", () => {
    const frameOf = new Map([
      ["pod-0", "dep"],
      ["pod-1", "dep"],
    ]);
    expect(computeLitNodes(null, frameOf).size).toBe(0);
    expect(computeLitNodes("pod-0", frameOf)).toEqual(new Set(["pod-0", "dep"]));
    expect(computeLitNodes("dep", frameOf)).toEqual(new Set(["dep", "pod-0", "pod-1"]));
  });
});
