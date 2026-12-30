import { execFileSync } from "node:child_process";
import { removeDockerFixture } from "./docker.ts";
import { clearRuntimeState, KEEP_FIXTURE, readRuntimeState, SKIP_FIXTURE } from "./env.ts";
import { deleteK8sFixtures } from "./k8s.ts";

export default async function globalTeardown(): Promise<void> {
  const state = readRuntimeState();
  if (state?.pid) {
    console.log(`[e2e] Stopping app process tree (PID ${state.pid})...`);
    try {
      execFileSync("taskkill", ["/PID", String(state.pid), "/T", "/F"], { stdio: "ignore" });
    } catch {
      // Process may have already exited.
    }
  }
  clearRuntimeState();

  if (state?.fixtureStarted && !KEEP_FIXTURE && !SKIP_FIXTURE) {
    console.log("[e2e] Tearing down Docker fixture (pnpm run down)...");
    try {
      if (!state.dockerTarget) throw new Error("No verified Docker target was recorded.");
      removeDockerFixture(state.dockerTarget);
    } catch (err) {
      console.warn(
        `[e2e] Warning: Docker fixture teardown exited with error: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  } else if (state?.fixtureStarted) {
    console.log("[e2e] Keeping Docker fixture (E2E_KEEP_FIXTURE=1 or E2E_SKIP_FIXTURE=1).");
  }

  if (state?.k8sFixtureStarted && !KEEP_FIXTURE && !SKIP_FIXTURE) {
    console.log("[e2e] Tearing down Kubernetes fixtures (k8s-down)...");
    try {
      await deleteK8sFixtures(state.k8sRunner ?? "windows", false);
    } catch (err) {
      console.warn(
        `[e2e] Warning: Kubernetes fixture teardown exited with error: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  } else if (state?.k8sFixtureStarted) {
    console.log("[e2e] Keeping Kubernetes fixtures (E2E_KEEP_FIXTURE=1 or E2E_SKIP_FIXTURE=1).");
  }
}
