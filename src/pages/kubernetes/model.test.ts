import { afterEach, describe, expect, it, vi } from "vitest";
import { makeKubeContainer, makeKubeEdge, makeKubeNode } from "../../test/fixtures/kube";
import {
  CLUSTER_SCOPE,
  compareNodes,
  edgesAround,
  isClusterScopedKind,
  isPodReady,
  isWorkload,
  kindColor,
  kindLabel,
  kubeDetailPath,
  normalizeKubeKind,
  podReady,
  podRestarts,
  relativeAge,
  restartedRecently,
  stateColor,
  workloadOfPod,
} from "./model";

describe("restartedRecently", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns false when lastRestartAt is null or older than 10 minutes, and true within 10 minutes", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-05-01T12:00:00Z"));

    expect(restartedRecently(makeKubeContainer({ lastRestartAt: null }))).toBe(false);
    expect(restartedRecently(makeKubeContainer({ lastRestartAt: "2026-05-01T11:55:00Z" }))).toBe(true);
    expect(restartedRecently(makeKubeContainer({ lastRestartAt: "2026-05-01T11:50:00Z" }))).toBe(false);
    expect(restartedRecently(makeKubeContainer({ lastRestartAt: "2026-05-01T11:00:00Z" }))).toBe(false);
  });
});

describe("podReady, isPodReady, and podRestarts", () => {
  it("counts ready containers and requires Running state with all containers ready", () => {
    const healthy = makeKubeNode({
      state: "Running",
      containers: [makeKubeContainer({ ready: true }), makeKubeContainer({ name: "sidecar", ready: true })],
    });
    const partial = makeKubeNode({
      state: "Running",
      containers: [makeKubeContainer({ ready: true }), makeKubeContainer({ name: "sidecar", ready: false })],
    });
    const pending = makeKubeNode({
      state: "Pending",
      containers: [makeKubeContainer({ ready: true })],
    });

    expect(podReady(healthy)).toEqual({ ready: 2, total: 2 });
    expect(isPodReady(healthy)).toBe(true);
    expect(podReady(partial)).toEqual({ ready: 1, total: 2 });
    expect(isPodReady(partial)).toBe(false);
    expect(isPodReady(pending)).toBe(false);
  });

  it("uses node.restarts when present and sums container restarts when null", () => {
    expect(
      podRestarts(
        makeKubeNode({
          restarts: 5,
          containers: [makeKubeContainer({ restarts: 1 }), makeKubeContainer({ restarts: 2 })],
        }),
      ),
    ).toBe(5);

    expect(
      podRestarts(
        makeKubeNode({
          restarts: null,
          containers: [makeKubeContainer({ restarts: 1 }), makeKubeContainer({ restarts: 4 })],
        }),
      ),
    ).toBe(5);
  });
});

describe("kind helpers and kubeDetailPath", () => {
  it("classifies workload and cluster-scoped kinds and normalizes long kind names", () => {
    expect(isWorkload("Deployment")).toBe(true);
    expect(isWorkload("CronJob")).toBe(true);
    expect(isWorkload("Pod")).toBe(false);

    expect(isClusterScopedKind("Node")).toBe(true);
    expect(isClusterScopedKind("ClusterRole")).toBe(true);
    expect(isClusterScopedKind("PersistentVolume")).toBe(true);
    expect(isClusterScopedKind("Deployment")).toBe(false);

    expect(normalizeKubeKind("PersistentVolumeClaim")).toBe("PVC");
    expect(normalizeKubeKind("PersistentVolume")).toBe("PV");
    expect(normalizeKubeKind("HorizontalPodAutoscaler")).toBe("HPA");
    expect(normalizeKubeKind("PodDisruptionBudget")).toBe("PDB");
    expect(normalizeKubeKind("Pod")).toBe("Pod");
  });

  it("builds detail paths with normalized kind, cluster scope sentinel, encoding, and query params", () => {
    expect(kubeDetailPath("PersistentVolumeClaim", "prod", "data-0")).toBe("/kubernetes/PVC/prod/data-0");
    expect(kubeDetailPath("Node", "ignored-ns", "worker-1")).toBe(
      `/kubernetes/Node/${CLUSTER_SCOPE}/worker-1`,
    );
    expect(kubeDetailPath("Pod", null, "my pod")).toBe(`/kubernetes/Pod/${CLUSTER_SCOPE}/my%20pod`);
    expect(
      kubeDetailPath("Pod", "default", "web-0", {
        tab: "logs",
        apiVersion: "v1",
        container: "app",
      }),
    ).toBe("/kubernetes/Pod/default/web-0?tab=logs&apiVersion=v1&container=app");
  });

  it("returns configured colors/labels and safe fallbacks for unknown kinds/states", () => {
    expect(kindColor("Deployment")).toBe("var(--lime)");
    expect(kindColor("UnknownCRD")).toBe("var(--fog)");

    expect(stateColor("Running")).toBe("var(--green)");
    expect(stateColor("CrashLoopBackOff")).toBe("var(--coral)");
    expect(stateColor("UnknownState")).toBe("var(--fog)");
    expect(stateColor(null)).toBe("var(--fog)");

    expect(kindLabel("PVC")).toBe("PersistentVolumeClaim");
    expect(kindLabel("Widget")).toBe("Widget");
  });
});

describe("compareNodes", () => {
  it("sorts by namespace, then KIND_ORDER (unknown kinds last), then name", () => {
    const nodes = [
      makeKubeNode({ namespace: "b", kind: "Pod", name: "a" }),
      makeKubeNode({ namespace: "a", kind: "CustomThing", name: "a" }),
      makeKubeNode({ namespace: "a", kind: "Pod", name: "z" }),
      makeKubeNode({ namespace: "a", kind: "Deployment", name: "web" }),
      makeKubeNode({ namespace: "a", kind: "Pod", name: "a" }),
    ];

    const sorted = [...nodes].toSorted(compareNodes);
    expect(sorted.map((n) => `${n.namespace}/${n.kind}/${n.name}`)).toEqual([
      "a/Deployment/web",
      "a/Pod/a",
      "a/Pod/z",
      "a/CustomThing/a",
      "b/Pod/a",
    ]);
  });
});

describe("relativeAge", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("formats ages across seconds, minutes, hours, days, and years, and returns em-dash for invalid input", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-01T12:00:00Z"));

    expect(relativeAge(null)).toBe("—");
    expect(relativeAge("not-a-date")).toBe("—");
    expect(relativeAge("2026-06-01T12:05:00Z")).toBe("0s");
    expect(relativeAge("2026-06-01T11:59:20Z")).toBe("40s");
    expect(relativeAge("2026-06-01T11:48:00Z")).toBe("12m");
    expect(relativeAge("2026-06-01T10:00:00Z")).toBe("2h");
    expect(relativeAge("2026-05-29T12:00:00Z")).toBe("3d");
    expect(relativeAge("2024-01-01T00:00:00Z")).toBe("2y");
  });
});

describe("edgesAround and workloadOfPod", () => {
  it("filters incident edges and finds the owning workload of a pod", () => {
    const e1 = makeKubeEdge({ from: "Deployment/default/web", to: "Pod/default/web-0", family: "own" });
    const e2 = makeKubeEdge({ from: "Service/default/web", to: "Pod/default/web-0", family: "target" });
    const e3 = makeKubeEdge({ from: "Pod/default/web-0", to: "ConfigMap/default/cfg", family: "use" });
    const e4 = makeKubeEdge({ from: "Deployment/default/api", to: "Pod/default/api-0", family: "own" });
    const edges = [e1, e2, e3, e4];

    expect(edgesAround("Pod/default/web-0", edges)).toEqual([e1, e2, e3]);
    expect(workloadOfPod("Pod/default/web-0", edges)).toBe("Deployment/default/web");
    expect(workloadOfPod("Pod/default/orphan", edges)).toBeNull();
  });
});
