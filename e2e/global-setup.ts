import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import { resetDockerFixture, resolveDockerTarget } from "./docker.ts";
import {
  APP_EXE,
  CDP_PORT,
  CDP_URL,
  clearRuntimeState,
  E2E_K8S,
  E2E_TARGET_DIR,
  type K8sRunner,
  REPO_ROOT,
  type RuntimeState,
  SKIP_BUILD,
  SKIP_FIXTURE,
  TAURI_E2E_CONFIG,
  writeRuntimeState,
} from "./env.ts";
import {
  applyK8sFixtures,
  clusterServer,
  deleteK8sFixtures,
  ensureK8sCluster,
  waitForK8sFixtures,
} from "./k8s.ts";

const EXPECTED_RUNNING = [
  "cgui-sample-bare",
  "cgui-gateway",
  "cgui-postgres",
  "cgui-redis",
  "cgui-mailer",
  "container-gui-api-1",
];

function runSync(cmd: string, args: string[], opts: { env?: NodeJS.ProcessEnv } = {}): string {
  const isWin = process.platform === "win32";
  const file = isWin && cmd === "pnpm" ? "cmd.exe" : cmd;
  const finalArgs = isWin && cmd === "pnpm" ? ["/c", "pnpm", ...args] : args;
  return execFileSync(file, finalArgs, {
    cwd: REPO_ROOT,
    stdio: "inherit",
    encoding: "utf8",
    ...(opts.env ? { env: opts.env } : {}),
  });
}

function captureSync(cmd: string, args: string[]): string {
  return execFileSync(cmd, args, {
    cwd: REPO_ROOT,
    stdio: ["ignore", "pipe", "pipe"],
    encoding: "utf8",
  }).trim();
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForFixtureContainers(timeoutMs = 90_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const output = captureSync("docker", ["ps", "--filter", "status=running", "--format", "{{.Names}}"]);
    const running = new Set(
      output
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean),
    );
    const missing = EXPECTED_RUNNING.filter((name) => !running.has(name));
    if (missing.length === 0) return;
    await sleep(1_000);
  }
  throw new Error(`Timed out waiting for fixture containers to be running: ${EXPECTED_RUNNING.join(", ")}`);
}

async function waitForCdp(timeoutMs = 30_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      const versionRes = await fetch(`${CDP_URL}/json/version`);
      if (versionRes.ok) {
        const listRes = await fetch(`${CDP_URL}/json/list`);
        if (listRes.ok) {
          const targets = (await listRes.json()) as Array<{ type?: string; url?: string }>;
          if (targets.some((t) => t.type === "page")) {
            return;
          }
        }
      }
    } catch (err) {
      lastError = err;
    }
    await sleep(500);
  }
  throw new Error(
    `Timed out waiting for WebView2 CDP at ${CDP_URL}/json/version (${lastError instanceof Error ? lastError.message : "no response"})`,
  );
}

export default async function globalSetup(): Promise<void> {
  // 1. Verify Docker engine is reachable.
  try {
    const info = captureSync("docker", ["info", "--format", "{{.ServerVersion}} ({{.OSType}})"]);
    console.log(`[e2e] Docker engine: ${info}`);
  } catch (err) {
    throw new Error(
      `Docker engine is not reachable. Start Docker Desktop or the backend engine before running e2e tests.\n${err instanceof Error ? err.message : String(err)}`,
      { cause: err },
    );
  }

  // A state file left by an interrupted run must not drive this run's teardown.
  clearRuntimeState();
  const state: RuntimeState = {};

  // 1b. Verify the fixture targets before building, so a wrong one fails fast.
  const dockerTarget = SKIP_FIXTURE ? undefined : resolveDockerTarget();
  let k8sRunner: K8sRunner | undefined;
  if (E2E_K8S) {
    k8sRunner = ensureK8sCluster();
    state.k8sRunner = k8sRunner;
    state.k8sServer = clusterServer(k8sRunner);
  }

  // 2. Build debug Tauri binary with isolated E2E config and target dir (unless skipped).
  if (SKIP_BUILD) {
    console.log("[e2e] E2E_SKIP_BUILD=1: skipping Tauri debug build.");
  } else {
    console.log("[e2e] Building debug Tauri binary (pnpm tauri build --debug --no-bundle)...");
    runSync("pnpm", ["tauri", "build", "--debug", "--no-bundle", "--config", TAURI_E2E_CONFIG], {
      env: { ...process.env, CARGO_TARGET_DIR: E2E_TARGET_DIR },
    });
  }

  if (!fs.existsSync(APP_EXE)) {
    throw new Error(`Expected Tauri debug binary at ${APP_EXE}, but it does not exist.`);
  }

  // 3. Reset and start the Docker fixture.
  if (!dockerTarget) {
    console.log("[e2e] E2E_SKIP_FIXTURE=1: reusing existing Docker fixture.");
  } else {
    state.fixtureStarted = true;
    state.dockerTarget = dockerTarget;
    writeRuntimeState(state);
    console.log(
      `[e2e] Resetting Docker fixture${dockerTarget.composeViaWsl ? " (compose via wsl.exe)" : ""}...`,
    );
    resetDockerFixture(dockerTarget);
  }
  await waitForFixtureContainers();
  console.log("[e2e] Fixture containers are running.");

  // 3b. When E2E_K8S=1, reset/apply the Kubernetes fixtures and wait for workloads.
  if (E2E_K8S && k8sRunner) {
    if (SKIP_FIXTURE) {
      console.log("[e2e] E2E_SKIP_FIXTURE=1: reusing existing Kubernetes fixtures.");
    } else {
      state.k8sFixtureStarted = true;
      writeRuntimeState(state);
      console.log("[e2e] Resetting Kubernetes fixtures (delete, then apply)...");
      await deleteK8sFixtures(k8sRunner, true);
      applyK8sFixtures(k8sRunner);
    }
    console.log("[e2e] Waiting for Kubernetes fixture workloads to be ready...");
    waitForK8sFixtures(k8sRunner);
    console.log("[e2e] Kubernetes fixture workloads are ready.");
  }

  // 4. Launch the app binary with WebView2 remote debugging enabled.
  const browserArgs = [
    `--remote-debugging-port=${CDP_PORT}`,
    "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection",
    "--disable-lcd-text",
  ].join(" ");

  console.log(`[e2e] Launching ${APP_EXE} with CDP on port ${CDP_PORT}...`);
  const child = spawn(APP_EXE, [], {
    cwd: REPO_ROOT,
    detached: false,
    stdio: "ignore",
    env: {
      ...process.env,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: browserArgs,
    },
  });

  if (!child.pid) {
    throw new Error("Failed to launch container-gui.exe (no PID returned).");
  }

  writeRuntimeState({ ...state, pid: child.pid, cdpUrl: CDP_URL });

  try {
    await waitForCdp();
    console.log(`[e2e] WebView2 CDP ready at ${CDP_URL} (PID ${child.pid}).`);
  } catch (err) {
    // Clean up the process we just started if CDP never came up.
    try {
      execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    } catch {
      // ignore
    }
    throw err;
  }
}
