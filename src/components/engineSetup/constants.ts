import type { EnvironmentReport, InstallEngine } from "../../types/docker";

export const STEPS = ["Check system", "Choose engine", "Install", "Ready"];

export interface EngineMeta {
  title: string;
  defaultUnit: string;
  unitLabel: string;
  phases: string[];
  readyLine: string;
  happen: string;
}

export const ENGINE_META: Record<InstallEngine, EngineMeta> = {
  podman: {
    title: "Podman",
    defaultUnit: "podman-machine-default",
    unitLabel: "Machine",
    phases: ["Install Podman CLI", "Create machine (WSL)", "Start machine", "Verify Docker API"],
    readyLine: "Podman is installed and Container GUI is connected.",
    happen:
      "Install the Podman CLI, create a dedicated WSL machine, start it, then verify the Docker-compatible API.",
  },
  dockerWsl: {
    title: "Docker Engine (WSL)",
    defaultUnit: "Alpine",
    unitLabel: "Distribution",
    phases: ["Prepare WSL distro", "Install Docker Engine", "Configure API", "Start & verify"],
    readyLine: "Docker Engine is installed and Container GUI is connected.",
    happen:
      "Download the latest Alpine minirootfs, register it as Alpine-<version> (e.g. Alpine-3.22), install Docker with apk, expose it on loopback, then verify.",
  },
};

export type DockerTargetKind = "new" | "existing" | "install";

/** The distro choice is encoded as "new" | `existing:<name>` | `install:<name>`. */
export function parseDockerTarget(dockerTarget: string): {
  targetKind: DockerTargetKind;
  targetDistro: string | null;
} {
  const targetKind: DockerTargetKind = dockerTarget.startsWith("install:")
    ? "install"
    : dockerTarget.startsWith("existing:")
      ? "existing"
      : "new";
  const targetDistro = targetKind === "new" ? null : dockerTarget.slice(targetKind.length + 1);
  return { targetKind, targetDistro };
}

export function filterWslDistros(report: EnvironmentReport | undefined) {
  // Distros owned by Docker Desktop / Podman would clash with our install.
  const localDistros = (report?.wsl.distros ?? []).filter(
    (d) => !/^(docker-desktop|podman-machine)/i.test(d.name),
  );
  const popularDistros = (report?.wsl.installables ?? []).filter(
    (name) => !localDistros.some((d) => d.name.toLowerCase() === name.toLowerCase()),
  );
  return { localDistros, popularDistros };
}

export function overallInstallPercent(phaseIndex: number, phaseTotal: number): number {
  return phaseIndex < 0 ? 0 : Math.min(100, Math.round(((phaseIndex + 0.5) / Math.max(phaseTotal, 1)) * 100));
}
