import fs from "node:fs";
import path from "node:path";

export const REPO_ROOT = path.resolve(import.meta.dirname, "..");
export const E2E_DIR = import.meta.dirname;
export const OUTPUT_DIR = path.join(E2E_DIR, ".output");
export const STATE_FILE = path.join(OUTPUT_DIR, "state.json");
export const TAURI_E2E_CONFIG = path.join(E2E_DIR, "tauri.e2e.conf.json");
export const E2E_TARGET_DIR = path.join(REPO_ROOT, "src-tauri", "target", "e2e");
export const APP_EXE = path.join(E2E_TARGET_DIR, "debug", "container-gui.exe");

export const CDP_PORT = Number(process.env.E2E_CDP_PORT ?? "9333");
export const CDP_URL = `http://127.0.0.1:${CDP_PORT}`;

export const SKIP_BUILD = process.env.E2E_SKIP_BUILD === "1";
export const KEEP_FIXTURE = process.env.E2E_KEEP_FIXTURE === "1";
export const SKIP_FIXTURE = process.env.E2E_SKIP_FIXTURE === "1";
export const E2E_K8S = process.env.E2E_K8S === "1";
export const K8S_PROFILE = process.env.K8S_PROFILE ?? "minikube";

export type K8sRunner = "windows" | "wsl";

export interface DockerTarget {
  daemonId: string;
  composeViaWsl: boolean;
}

export interface RuntimeState {
  pid?: number;
  cdpUrl?: string;
  fixtureStarted?: boolean;
  dockerTarget?: DockerTarget;
  k8sFixtureStarted?: boolean;
  k8sRunner?: K8sRunner;
  k8sServer?: string;
}

export function writeRuntimeState(state: RuntimeState): void {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), "utf8");
}

export function readRuntimeState(): RuntimeState | null {
  if (!fs.existsSync(STATE_FILE)) return null;
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, "utf8")) as RuntimeState;
  } catch {
    return null;
  }
}

export function clearRuntimeState(): void {
  fs.rmSync(STATE_FILE, { force: true });
}
