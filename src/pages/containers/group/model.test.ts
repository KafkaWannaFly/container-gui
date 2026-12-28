import { describe, expect, it } from "vitest";
import type { ComposeConfig, ContainerSummary } from "../../../types/docker";
import {
  activeProfiles,
  filesOf,
  groupByService,
  impactOf,
  profilesOf,
  servicesOf,
  svcColor,
  svcState,
  workdirOf,
} from "./model";

function makeSummary(overrides: Partial<ContainerSummary> = {}): ContainerSummary {
  return {
    id: "c1",
    names: ["/web-1"],
    image: "nginx",
    imageId: "sha256:abc",
    state: "running",
    status: "Up 1m",
    created: 1_700_000_000,
    ports: [],
    composeProject: "demo",
    composeService: "web",
    composeWorkingDir: "/srv/demo",
    composeConfigFiles: "/srv/demo/compose.yaml",
    ...overrides,
  };
}

const brightness = (hex: string) =>
  [1, 3, 5].reduce((total, i) => total + parseInt(hex.slice(i, i + 2), 16), 0);

describe("svcColor", () => {
  it("returns a stable hex color per service and distinct colors for different services", () => {
    const a1 = svcColor("svc-alpha-test", "dark");
    const a2 = svcColor("svc-alpha-test", "dark");
    const b = svcColor("svc-beta-test", "dark");

    expect(a1).toMatch(/^#[0-9a-f]{6}$/);
    expect(a1).toBe(a2);
    expect(b).toMatch(/^#[0-9a-f]{6}$/);
    expect(b).not.toBe(a1);
  });

  it("uses a darker shade of the same service color on light themes", () => {
    expect(brightness(svcColor("svc-gamma-test", "light"))).toBeLessThan(
      brightness(svcColor("svc-gamma-test", "dark")),
    );
  });
});

describe("servicesOf", () => {
  it("returns an empty array when config is undefined", () => {
    expect(servicesOf(undefined)).toEqual([]);
  });

  it("extracts dependsOn conditions, replicas, scalability, profiles, and healthcheck flag", () => {
    const config: ComposeConfig = {
      services: {
        db: {
          image: "postgres:16",
          container_name: "pinned-db",
          healthcheck: { test: ["CMD", "pg_isready"] },
        },
        migrate: {
          image: "app",
          profiles: ["tools"],
          depends_on: { db: { condition: "service_healthy" } },
        },
        web: {
          image: "app",
          profiles: ["frontend", "prod"],
          deploy: { replicas: 3 },
          depends_on: {
            db: "service_started",
            migrate: { condition: "service_completed_successfully" },
            cache: { condition: "" },
          },
        },
      },
    };

    const services = servicesOf(config);
    expect(services).toHaveLength(3);

    const db = services.find((s) => s.name === "db")!;
    expect(db.replicas).toBe(1);
    expect(db.scalable).toBe(false);
    expect(db.hasHealthcheck).toBe(true);

    const web = services.find((s) => s.name === "web")!;
    expect(web.replicas).toBe(3);
    expect(web.scalable).toBe(true);
    expect(web.hasHealthcheck).toBe(false);
    expect(web.dependsOn).toEqual([
      { on: "db", cond: "started" },
      { on: "migrate", cond: "completed" },
      { on: "cache", cond: "started" },
    ]);
  });
});

describe("profilesOf and activeProfiles", () => {
  it("deduplicates and sorts profiles, and identifies active profiles from containers", () => {
    const services = servicesOf({
      services: {
        a: { profiles: ["z", "a"] },
        b: { profiles: ["a", "m"] },
        c: {},
      },
    });

    expect(profilesOf(services)).toEqual(["a", "m", "z"]);
    expect(activeProfiles(services, [makeSummary({ composeService: "b" })])).toEqual(["a", "m"]);
    expect(activeProfiles(services, [])).toEqual([]);
  });
});

describe("workdirOf, filesOf, and groupByService", () => {
  it("extracts workdir and split/trimmed compose config files", () => {
    expect(workdirOf(undefined)).toBeNull();
    expect(workdirOf(makeSummary({ composeWorkingDir: "/app" }))).toBe("/app");

    expect(filesOf(undefined)).toEqual([]);
    expect(filesOf(makeSummary({ composeConfigFiles: " /a.yml , , /b.yml " }))).toEqual(["/a.yml", "/b.yml"]);
  });

  it("groups containers by composeService (using empty string for null)", () => {
    const grouped = groupByService([
      makeSummary({ id: "1", composeService: "web" }),
      makeSummary({ id: "2", composeService: "web" }),
      makeSummary({ id: "3", composeService: null }),
    ]);

    expect(grouped.get("web")?.map((c) => c.id)).toEqual(["1", "2"]);
    expect(grouped.get("")?.map((c) => c.id)).toEqual(["3"]);
  });
});

describe("svcState", () => {
  it("aggregates member container states into running, exited, paused, or partial", () => {
    expect(svcState("web", [])).toBe("exited");
    expect(
      svcState("web", [
        makeSummary({ composeService: "web", state: "running" }),
        makeSummary({ composeService: "web", state: "running" }),
      ]),
    ).toBe("running");
    expect(svcState("web", [makeSummary({ composeService: "web", state: "exited" })])).toBe("exited");
    expect(svcState("web", [makeSummary({ composeService: "web", state: "paused" })])).toBe("paused");
    expect(
      svcState("web", [
        makeSummary({ composeService: "web", state: "running" }),
        makeSummary({ composeService: "web", state: "exited" }),
      ]),
    ).toBe("partial");
  });
});

describe("impactOf", () => {
  it("lists direct and transitive dependents and guards against cycles", () => {
    const services = servicesOf({
      services: {
        db: { depends_on: { worker: "service_started" } }, // cycle back
        api: { depends_on: { db: { condition: "service_healthy" } } },
        web: { depends_on: { api: { condition: "service_started" } } },
        worker: { depends_on: { api: { condition: "service_started" } } },
        standalone: {},
      },
    });

    expect(impactOf("db", services)).toEqual([
      { name: "api", cond: "healthy", via: null },
      { name: "web", cond: "started", via: "api" },
      { name: "worker", cond: "started", via: "api" },
    ]);
    expect(impactOf("standalone", services)).toEqual([]);
  });
});
