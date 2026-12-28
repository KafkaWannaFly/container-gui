import { describe, expect, it } from "vitest";
import type { ContainerStats, ContainerSummary, PortMapping } from "../../../types/docker";
import {
  actionApplies,
  buildContainerTree,
  type ContainerRow,
  groupEligibleIds,
  groupTotals,
  sumStats,
  uniquePorts,
} from "./model";

function makeContainer(overrides: Partial<ContainerSummary> & { id: string }): ContainerSummary {
  return {
    names: [`/${overrides.id}`],
    image: "nginx:latest",
    imageId: "img",
    state: "running",
    status: "Up",
    created: 1_700_000_000,
    ports: [],
    composeProject: null,
    composeService: null,
    composeWorkingDir: null,
    composeConfigFiles: null,
    ...overrides,
  };
}

function makeStat(id: string, cpuPercent: number | null, memoryUsage: number): ContainerStats {
  return {
    id,
    ts: 1,
    cpuPercent,
    onlineCpus: 4,
    memoryUsage,
    memoryLimit: 1024,
    netRx: 0,
    netTx: 0,
    blockRead: 0,
    blockWrite: 0,
    pids: 1,
    netRxRate: null,
    netTxRate: null,
    blockReadRate: null,
    blockWriteRate: null,
  };
}

describe("list/model", () => {
  it("validates actions against container states", () => {
    expect(actionApplies("start", "exited")).toBe(true);
    expect(actionApplies("start", "created")).toBe(true);
    expect(actionApplies("start", "dead")).toBe(true);
    expect(actionApplies("start", "running")).toBe(false);
    expect(actionApplies("stop", "running")).toBe(true);
    expect(actionApplies("pause", "running")).toBe(true);
    expect(actionApplies("unpause", "paused")).toBe(true);
    expect(actionApplies("unpause", "running")).toBe(false);
    expect(actionApplies("remove", "exited")).toBe(true);
    expect(actionApplies("remove", "running")).toBe(true);
  });

  it("deduplicates IPv6 port bindings when matching IPv4 binding exists", () => {
    const ports: PortMapping[] = [
      { ip: "0.0.0.0", publicPort: 8080, privatePort: 80, type: "tcp" },
      { ip: "::", publicPort: 8080, privatePort: 80, type: "tcp" },
      { ip: "::", publicPort: 8443, privatePort: 443, type: "tcp" },
    ];
    expect(uniquePorts(ports)).toEqual([
      { ip: "0.0.0.0", publicPort: 8080, privatePort: 80, type: "tcp" },
      { ip: "::", publicPort: 8443, privatePort: 443, type: "tcp" },
    ]);
  });

  it("groups compose containers while preserving first-seen order", () => {
    const rows = [
      makeContainer({ id: "c1", composeProject: "app" }),
      makeContainer({ id: "solo" }),
      makeContainer({ id: "c2", composeProject: "app" }),
    ];
    const tree = buildContainerTree(rows);
    expect(tree.map((r) => r.key)).toEqual(["compose:app", "solo"]);
    expect(tree[0]?.kind === "group" && tree[0].children.map((c) => c.id)).toEqual(["c1", "c2"]);
  });

  it("sums stats and filters eligible group children", () => {
    const s1 = makeStat("a", 50, 100);
    const s2 = makeStat("b", null, 250);
    expect(sumStats([s1, s2])).toEqual({ cpu: 50, memory: 350 });

    const children: ContainerRow[] = [
      { ...makeContainer({ id: "a", state: "running" }), kind: "container", key: "a" },
      { ...makeContainer({ id: "b", state: "exited" }), kind: "container", key: "b" },
    ];
    const map = new Map([
      ["a", s1],
      ["b", s2],
    ]);
    expect(groupTotals(children, map)).toEqual({ cpu: 50, memory: 350 });
    expect(groupEligibleIds(children, "stop")).toEqual(["a"]);
    expect(groupEligibleIds(children, "start")).toEqual(["b"]);
  });
});
