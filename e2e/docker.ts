import { execFileSync } from "node:child_process";
import { type DockerTarget, REPO_ROOT } from "./env.ts";

function run(cmd: string, args: string[], inherit = false): string {
  const stdout = execFileSync(cmd, args, {
    cwd: REPO_ROOT,
    stdio: inherit ? "inherit" : ["ignore", "pipe", "pipe"],
    encoding: "utf8",
  });
  return typeof stdout === "string" ? stdout.trim() : "";
}

function tryRun(cmd: string, args: string[]): void {
  try {
    run(cmd, args);
  } catch {
    // Nothing to remove, or it already exists.
  }
}

function runPnpm(args: string[], inherit = false): string {
  if (process.platform === "win32") return run("cmd.exe", ["/c", "pnpm", ...args], inherit);
  return run("pnpm", args, inherit);
}

function tryRunPnpm(args: string[]): void {
  try {
    runPnpm(args);
  } catch {
    // Nothing to remove, or it already exists.
  }
}

/**
 * Identifies the engine the fixture commands will hit, without changing anything.
 *
 * A socket endpoint is used directly. Any other endpoint is only accepted when
 * `wsl.exe -- docker` reaches the very same daemon (the WSL backend-only engine):
 * compose then has to run inside WSL so bind mounts resolve to /mnt/... paths.
 */
export function resolveDockerTarget(): DockerTarget {
  const daemonId = run("docker", ["info", "--format", "{{.ID}}"]);
  if (!daemonId) throw new Error("Could not read the Docker daemon ID.");

  const host = run("docker", ["context", "inspect", "--format", "{{.Endpoints.docker.Host}}"]);
  if (host.startsWith("npipe://") || host.startsWith("unix://")) return { daemonId, composeViaWsl: false };

  let wslDaemonId = "";
  try {
    wslDaemonId = run("wsl.exe", ["--", "docker", "info", "--format", "{{.ID}}"]);
  } catch {
    // Reported below.
  }
  if (wslDaemonId !== daemonId) {
    throw new Error(
      `Refusing to touch Docker fixtures: ${host} is not the engine that \`wsl.exe -- docker\` uses. ` +
        "Switch to a local Docker context, or point both at the same test engine.",
    );
  }
  return { daemonId, composeViaWsl: true };
}

function assertSameDaemon(expected: DockerTarget): void {
  if (resolveDockerTarget().daemonId !== expected.daemonId) {
    throw new Error("Refusing to touch Docker fixtures: the Docker engine changed during the run.");
  }
}

export function resetDockerFixture(target: DockerTarget): void {
  assertSameDaemon(target);
  tryRunPnpm(["run", "down"]);

  if (!target.composeViaWsl) {
    runPnpm(["run", "up"], true);
    return;
  }

  tryRun("docker", ["network", "create", "cgui-edge"]);
  run("docker", ["run", "-d", "--name", "cgui-sample-bare", "alpine", "sleep", "infinity"], true);
  run(
    "wsl.exe",
    [
      "--cd",
      REPO_ROOT,
      "--",
      "docker",
      "compose",
      "--env-file",
      "test-data/compose/.env",
      "-f",
      "test-data/compose/compose.yaml",
      "up",
      "-d",
    ],
    true,
  );
}

export function removeDockerFixture(target: DockerTarget): void {
  assertSameDaemon(target);
  runPnpm(["run", "down"], true);
}
