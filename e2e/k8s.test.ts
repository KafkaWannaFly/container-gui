import { execFileSync } from "node:child_process";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { applyK8sFixtures, deleteK8sFixtures, ensureK8sCluster } from "./k8s.ts";

vi.mock("node:child_process", () => ({ execFileSync: vi.fn<() => string>() }));
// The UI helpers pull in Playwright's test runner, which cannot load inside Vitest.
vi.mock("./fixtures.ts", () => ({ expect: vi.fn<() => void>(), navigateToSection: vi.fn<() => void>() }));

const exec = vi.mocked(execFileSync);
let commands: string[] = [];

/** `minikubeOn` is the only kubectl whose context has a node labelled with the profile. */
function fakeClusters(minikubeOn: "windows" | "wsl" | "neither") {
  exec.mockImplementation((cmd, args) => {
    const line = `${cmd} ${(args ?? []).join(" ")}`;
    commands.push(line);
    const side = cmd === "wsl.exe" ? "wsl" : "windows";
    if (line.includes(" get nodes ")) return side === minikubeOn ? "node/minikube" : "";
    return "";
  });
}

const mutations = () => commands.filter((line) => / (delete|apply) |k8s-(down|up)/.test(line));

describe("Kubernetes fixture target", () => {
  beforeEach(() => {
    commands = [];
    exec.mockReset();
  });

  it("changes nothing when no context is the minikube profile", async () => {
    fakeClusters("neither");

    expect(() => ensureK8sCluster()).toThrow("not reachable");
    await expect(deleteK8sFixtures("windows", false)).rejects.toThrow("Refusing");
    expect(() => applyK8sFixtures("windows")).toThrow("Refusing");
    expect(mutations()).toEqual([]);
  });

  it.runIf(process.platform === "win32")(
    "skips a reachable Windows cluster that is not the profile, and pins every command",
    async () => {
      fakeClusters("wsl");

      expect(ensureK8sCluster()).toBe("wsl");
      await deleteK8sFixtures("wsl", false);
      applyK8sFixtures("wsl");

      expect(mutations()).toHaveLength(2);
      expect(mutations().every((line) => line.startsWith("wsl.exe "))).toBe(true);
      const kubectl = commands.filter((line) => / (get|delete|apply|config) /.test(line));
      expect(kubectl.every((line) => line.includes("kubectl --context minikube "))).toBe(true);
    },
  );
});
