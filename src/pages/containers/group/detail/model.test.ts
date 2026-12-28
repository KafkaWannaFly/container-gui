import { describe, expect, it } from "vitest";
import type { ContainerStats, ContainerSummary } from "../../../../types/docker";
import type { ServiceInfo } from "../model";
import { dependentHits, groupHealth, groupMetrics, hasOrphanContainers } from "./model";

function makeContainer(overrides: Partial<ContainerSummary> & { id: string }): ContainerSummary {
  return {
    names: [`/${overrides.id}`],
    image: "nginx",
    imageId: "img",
    state: "running",
    status: "Up",
    created: 100,
    ports: [],
    composeProject: "demo",
    composeService: "web",
    composeWorkingDir: "/app",
    composeConfigFiles: "/app/compose.yaml",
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

describe("group/detail/model", () => {
  it("computes health pill tone and label", () => {
    expect(groupHealth(3, 3)).toEqual(["green", "all running"]);
    expect(groupHealth(0, 3)).toEqual(["coral", "stopped"]);
    expect(groupHealth(1, 3)).toEqual(["amber", "degraded"]);
  });

  it("aggregates cpu, memory, and top memory consumer", () => {
    const c1 = makeContainer({ id: "c1", names: ["/api"] });
    const c2 = makeContainer({ id: "c2", names: ["/db"] });
    const stats = new Map([
      ["c1", makeStat("c1", 25, 100)],
      ["c2", makeStat("c2", 75, 500)],
    ]);
    expect(groupMetrics([c1, c2], stats)).toEqual({
      cpu: 100,
      memory: 600,
      top: { name: "db", memory: 500 },
    });
  });

  it("finds active dependent services unless another replica is running", () => {
    const db1 = makeContainer({ id: "db1", composeService: "db" });
    const db2 = makeContainer({ id: "db2", composeService: "db" });
    const api = makeContainer({ id: "api1", composeService: "api" });
    const services: ServiceInfo[] = [
      {
        name: "db",
        config: {},
        profiles: [],
        dependsOn: [],
        scalable: true,
        replicas: 1,
        hasHealthcheck: false,
      },
      {
        name: "api",
        config: {},
        profiles: [],
        dependsOn: [{ on: "db", cond: "service_started" }],
        scalable: true,
        replicas: 1,
        hasHealthcheck: false,
      },
    ];
    const states = new Map([
      ["db1", "running"],
      ["db2", "exited"],
      ["api1", "running"],
    ]);
    expect(dependentHits(db1, [db1, db2, api], services, states).map((h) => h.name)).toEqual(["api"]);

    const bothUp = new Map([
      ["db1", "running"],
      ["db2", "running"],
      ["api1", "running"],
    ]);
    expect(dependentHits(db1, [db1, db2, api], services, bothUp)).toEqual([]);
  });

  it("detects orphan containers", () => {
    const services: ServiceInfo[] = [
      {
        name: "web",
        config: {},
        profiles: [],
        dependsOn: [],
        scalable: true,
        replicas: 1,
        hasHealthcheck: false,
      },
    ];
    expect(hasOrphanContainers([makeContainer({ id: "c1", composeService: "web" })], services)).toBe(false);
    expect(hasOrphanContainers([makeContainer({ id: "c2", composeService: "old" })], services)).toBe(true);
  });
});
