import { execFileSync } from "node:child_process";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { removeDockerFixture, resetDockerFixture, resolveDockerTarget } from "./docker.ts";

vi.mock("node:child_process", () => ({ execFileSync: vi.fn<() => string>() }));

const exec = vi.mocked(execFileSync);
let commands: string[] = [];

function fakeEngines({ host, windows, wsl }: { host: string; windows: string; wsl: string }) {
  exec.mockImplementation((cmd, args) => {
    const line = `${cmd} ${(args ?? []).join(" ")}`;
    commands.push(line);
    if (line.startsWith("docker info")) return windows;
    if (line.startsWith("docker context inspect")) return host;
    if (line.startsWith("wsl.exe -- docker info")) return wsl;
    return "";
  });
}

const changes = () => commands.filter((line) => !/(^| )docker (info|context inspect)/.test(line));

describe("Docker fixture target", () => {
  beforeEach(() => {
    commands = [];
    exec.mockReset();
  });

  it("changes nothing when Windows and WSL reach different daemons", () => {
    fakeEngines({ host: "tcp://build-server:2375", windows: "remote", wsl: "local" });

    expect(() => resolveDockerTarget()).toThrow("Refusing to touch Docker fixtures");
    expect(() => resetDockerFixture({ daemonId: "remote", composeViaWsl: true })).toThrow("Refusing");
    expect(() => removeDockerFixture({ daemonId: "remote", composeViaWsl: true })).toThrow("Refusing");
    expect(changes()).toEqual([]);
  });

  it("changes nothing when the engine changed since it was verified", () => {
    fakeEngines({ host: "npipe:////./pipe/docker_engine", windows: "other", wsl: "" });
    const target = { daemonId: "verified", composeViaWsl: false };

    expect(() => resetDockerFixture(target)).toThrow("changed during the run");
    expect(() => removeDockerFixture(target)).toThrow("changed during the run");
    expect(changes()).toEqual([]);
  });

  it("runs compose through WSL when both reach the same daemon", () => {
    fakeEngines({ host: "tcp://127.0.0.1:2375", windows: "same", wsl: "same" });

    const target = resolveDockerTarget();
    expect(target).toEqual({ daemonId: "same", composeViaWsl: true });

    resetDockerFixture(target);
    expect(changes().some((line) => line.endsWith("run down"))).toBe(true);
    expect(changes().some((line) => line.startsWith("wsl.exe --cd"))).toBe(true);
    expect(changes().some((line) => line.endsWith("run up"))).toBe(false);
  });
});
