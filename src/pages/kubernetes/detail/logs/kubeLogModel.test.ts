import { describe, expect, it } from "vitest";
import { parseLine } from "../../../../components/logs/logParse";
import type { KubeObjectDetail } from "../../../../types/kubernetes";
import {
  buildLogSources,
  extractRawTargets,
  filterKubeLogLines,
  formatSavedLogs,
  isUnscheduledPendingPod,
  type KubeParsedLine,
  parseTargetsKey,
  sourceKeyOf,
} from "./kubeLogModel";

function makeDetail(overrides: Partial<KubeObjectDetail> = {}): KubeObjectDetail {
  return {
    id: "default/Pod/api-0",
    name: "api-0",
    namespace: "default",
    kind: "Pod",
    apiVersion: "v1",
    uid: "uid-1",
    createdAt: "2026-01-01T00:00:00Z",
    labels: {},
    annotations: {},
    state: "Running",
    statusText: "Running",
    summary: [],
    conditions: [],
    events: [],
    related: { pods: [], services: [], ingresses: [], configMaps: [], secrets: [], pvcs: [] },
    actions: [],
    object: {},
    yaml: "",
    ...overrides,
  } as unknown as KubeObjectDetail;
}

describe("sourceKeyOf and parseTargetsKey", () => {
  it("round-trips pod and container pairs", () => {
    const key = [sourceKeyOf("pod-a", "app"), sourceKeyOf("pod-b", "sidecar")].join("\n");
    expect(parseTargetsKey(key)).toEqual([
      { pod: "pod-a", container: "app" },
      { pod: "pod-b", container: "sidecar" },
    ]);
    expect(parseTargetsKey("")).toEqual([]);
  });
});

describe("isUnscheduledPendingPod", () => {
  it("returns true for Pending pods without nodeName or containerStatuses", () => {
    const detail = makeDetail({
      kind: "Pod",
      object: { spec: {}, status: { phase: "Pending" } },
    });
    expect(isUnscheduledPendingPod(detail)).toBe(true);
  });

  it("returns false when scheduled or not a Pod", () => {
    expect(
      isUnscheduledPendingPod(
        makeDetail({ kind: "Pod", object: { spec: { nodeName: "node-1" }, status: { phase: "Pending" } } }),
      ),
    ).toBe(false);
    expect(
      isUnscheduledPendingPod(
        makeDetail({ kind: "Deployment", object: { spec: {}, status: { phase: "Pending" } } }),
      ),
    ).toBe(false);
  });
});

describe("extractRawTargets", () => {
  it("extracts pod containers, initContainers, and resolves states", () => {
    const detail = makeDetail({
      kind: "Pod",
      name: "web-1",
      object: {
        spec: {
          containers: [{ name: "app" }],
          initContainers: [{ name: "init-db" }],
        },
        status: {
          phase: "Running",
          containerStatuses: [{ name: "app", state: { running: { startedAt: "2026-01-01T00:00:00Z" } } }],
          initContainerStatuses: [{ name: "init-db", state: { terminated: { exitCode: 0 } } }],
        },
      },
    });
    expect(extractRawTargets(detail, false)).toEqual([
      { pod: "web-1", container: "app", state: "Running" },
      { pod: "web-1", container: "init-db", state: "Succeeded" },
    ]);
  });

  it("returns empty when unscheduledPending is true", () => {
    expect(extractRawTargets(makeDetail(), true)).toEqual([]);
  });

  it("extracts workload pod containers and falls back to template container when pod has node", () => {
    const detail = makeDetail({
      kind: "Deployment",
      name: "api",
      object: {
        spec: { template: { spec: { containers: [{ name: "main" }] } } },
      },
      related: {
        pods: [
          {
            name: "api-1",
            state: "Running",
            node: "n1",
            containers: [{ name: "main", state: "Running" }],
          },
          {
            name: "api-2",
            state: "Pending",
            node: "n2",
            containers: [],
          },
        ],
      } as unknown as KubeObjectDetail["related"],
    });
    expect(extractRawTargets(detail, false)).toEqual([
      { pod: "api-1", container: "main", state: "Running" },
      { pod: "api-2", container: "main", state: "Pending" },
    ]);
  });
});

describe("buildLogSources", () => {
  it("uses container name for Pod and pod/container for multi-container workloads", () => {
    const key = [sourceKeyOf("p1", "c1"), sourceKeyOf("p1", "c2")].join("\n");
    const states = new Map([
      [sourceKeyOf("p1", "c1"), "Running"],
      [sourceKeyOf("p1", "c2"), "Waiting"],
    ]);

    const podSources = buildLogSources(key, true, states);
    expect(podSources.map((s) => s.label)).toEqual(["c1", "c2"]);
    expect(podSources.map((s) => s.secondary)).toEqual([null, null]);

    const workloadSources = buildLogSources(key, false, states);
    expect(workloadSources.map((s) => s.label)).toEqual(["p1/c1", "p1/c2"]);
    expect(workloadSources.map((s) => s.secondary)).toEqual(["c1", "c2"]);
  });
});

function makeLine(seq: number, sourceKey: string, sourceLabel: string, text: string): KubeParsedLine {
  const base = parseLine({ ts: "2026-03-15T10:20:30.000Z", stream: "stdout", text }, seq);
  return {
    ...base,
    sourceId: sourceKey,
    pod: "p1",
    container: "c1",
    sourceKey,
    sourceLabel,
    tsMs: base.ms,
  };
}

describe("filterKubeLogLines and formatSavedLogs", () => {
  it("filters by clearedSeq, hiddenSet, level, and search matcher", () => {
    const lines = [
      makeLine(0, "a", "app", "INFO boot"),
      makeLine(1, "a", "app", "ERROR failed"),
      makeLine(2, "b", "sidecar", "WARN slow"),
    ];
    const result = filterKubeLogLines(lines, 0, new Set(["b"]), "error", (plain) => plain.includes("failed"));
    expect(result.visible).toHaveLength(1);
    expect(result.counts).toEqual({ debug: 0, info: 0, warn: 0, error: 1 });
    expect(result.rows.map((r) => r.seq)).toEqual([1]);
  });

  it("formats saved logs with optional timestamp and source tag", () => {
    const line = makeLine(0, "a", "app", "hello");
    expect(formatSavedLogs([line], "UTC", true)).toBe("2026-03-15 10:20:30.000 [app] hello");
    expect(formatSavedLogs([line], null, false)).toBe("hello");
  });
});
