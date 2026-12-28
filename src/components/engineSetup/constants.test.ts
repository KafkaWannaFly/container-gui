import { describe, expect, it } from "vitest";
import type { EnvironmentReport } from "../../types/docker";
import { filterWslDistros, overallInstallPercent, parseDockerTarget } from "./constants";

describe("parseDockerTarget", () => {
  it("parses new target", () => {
    expect(parseDockerTarget("new")).toEqual({ targetKind: "new", targetDistro: null });
  });

  it("parses existing target", () => {
    expect(parseDockerTarget("existing:Ubuntu-24.04")).toEqual({
      targetKind: "existing",
      targetDistro: "Ubuntu-24.04",
    });
  });

  it("parses install target", () => {
    expect(parseDockerTarget("install:Debian")).toEqual({
      targetKind: "install",
      targetDistro: "Debian",
    });
  });
});

describe("filterWslDistros", () => {
  it("excludes docker-desktop and podman-machine distros and deduplicates installables", () => {
    const report: EnvironmentReport = {
      virtualization: true,
      winget: "v1.9.0",
      dockerVersion: null,
      podmanVersion: null,
      podmanMachines: [],
      wsl: {
        installed: true,
        defaultVersion: 2,
        distros: [
          { name: "docker-desktop", state: "Running", version: 2, hasDocker: true },
          { name: "podman-machine-default", state: "Stopped", version: 2, hasDocker: false },
          { name: "Ubuntu-24.04", state: "Running", version: 2, hasDocker: false },
        ],
        installables: ["ubuntu-24.04", "Debian", "Alpine"],
      },
    };
    const { localDistros, popularDistros } = filterWslDistros(report);
    expect(localDistros.map((d) => d.name)).toEqual(["Ubuntu-24.04"]);
    expect(popularDistros).toEqual(["Debian", "Alpine"]);
  });

  it("returns empty arrays when report is undefined", () => {
    expect(filterWslDistros(undefined)).toEqual({ localDistros: [], popularDistros: [] });
  });
});

describe("overallInstallPercent", () => {
  it("returns 0 before first phase", () => {
    expect(overallInstallPercent(-1, 4)).toBe(0);
  });

  it("computes midpoint percentage for active phase", () => {
    expect(overallInstallPercent(0, 4)).toBe(13);
    expect(overallInstallPercent(3, 4)).toBe(88);
  });

  it("clamps to 100", () => {
    expect(overallInstallPercent(5, 4)).toBe(100);
  });
});
