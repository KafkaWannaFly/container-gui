import { describe, expect, it } from "vitest";
import type { ComposeProject, ContainerSummary, PortMapping } from "../../../../types/docker";
import type { ServiceInfo } from "../model";
import {
  buildNetworkRows,
  buildVolumeRows,
  earliestCreated,
  inactiveServices,
  nameOf,
  publishedPorts,
  runningCount,
} from "./model";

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

function makeService(name: string, overrides: Partial<ServiceInfo> = {}): ServiceInfo {
  return {
    name,
    config: {},
    profiles: [],
    dependsOn: [],
    scalable: true,
    replicas: 1,
    hasHealthcheck: false,
    ...overrides,
  };
}

describe("group/info/model", () => {
  it("strips leading slash and falls back to short id", () => {
    expect(nameOf(makeContainer({ id: "abcdef1234567890", names: ["/demo-web-1"] }))).toBe("demo-web-1");
    expect(nameOf(makeContainer({ id: "abcdef1234567890", names: [] }))).toBe("abcdef123456");
  });

  it("counts running containers and finds earliest created timestamp", () => {
    const c1 = makeContainer({ id: "c1", created: 200 });
    const c2 = makeContainer({ id: "c2", created: 100 });
    const states = new Map([
      ["c1", "running"],
      ["c2", "exited"],
    ]);
    expect(runningCount([c1, c2], states)).toBe(1);
    expect(earliestCreated([c1, c2])).toBe(100);
    expect(earliestCreated([])).toBeUndefined();
  });

  it("deduplicates published ports by publicPort", () => {
    const ports: PortMapping[] = [
      { ip: "0.0.0.0", publicPort: 8080, privatePort: 80, type: "tcp" },
      { ip: "::", publicPort: 8080, privatePort: 80, type: "tcp" },
      { ip: null, publicPort: null, privatePort: 9000, type: "tcp" },
    ];
    expect(publishedPorts(ports)).toHaveLength(1);
    expect(publishedPorts(ports)[0]?.publicPort).toBe(8080);
  });

  it("finds inactive profile services", () => {
    const services = [
      makeService("web"),
      makeService("debug", { profiles: ["debug"] }),
      makeService("metrics", { profiles: ["obs", "debug"] }),
    ];
    expect(inactiveServices(services, []).map((s) => s.name)).toEqual(["debug", "metrics"]);
    expect(inactiveServices(services, ["obs"]).map((s) => s.name)).toEqual(["debug"]);
  });

  it("builds volume and network rows from compose config and services", () => {
    const services = [
      makeService("web", {
        config: {
          volumes: [{ type: "volume", source: "data", target: "/var/data", read_only: true }],
          networks: { edge: null },
        },
      }),
    ];
    const config: ComposeProject = {
      project: "demo",
      workdir: "/app",
      files: [],
      configHash: "abc",
      composeVersion: "2.27.0",
      resolved: "",
      config: {
        name: "demo",
        services: {},
        networks: { edge: { name: "demo_edge", external: true } },
      },
    };
    expect(buildVolumeRows(services)).toEqual([
      {
        key: "web-data-/var/data",
        type: "volume",
        name: "data",
        target: "/var/data",
        ro: true,
        service: "web",
      },
    ]);
    expect(buildNetworkRows(config, services)).toEqual([
      { key: "edge", name: "demo_edge", external: true, services: ["web"] },
    ]);
  });
});
