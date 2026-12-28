import { execFileSync } from "node:child_process";
import { clearRuntimeState, KEEP_FIXTURE, readRuntimeState, REPO_ROOT, SKIP_FIXTURE } from "./env.ts";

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

  if (!state?.fixtureStarted || KEEP_FIXTURE || SKIP_FIXTURE) {
    if (state?.fixtureStarted) {
      console.log("[e2e] Keeping Docker fixture (E2E_KEEP_FIXTURE=1 or E2E_SKIP_FIXTURE=1).");
    }
    return;
  }

  console.log("[e2e] Tearing down Docker fixture (make down)...");
  try {
    execFileSync("make", ["down"], {
      cwd: REPO_ROOT,
      stdio: "inherit",
    });
  } catch (err) {
    console.warn(
      `[e2e] Warning: make down exited with error: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}
