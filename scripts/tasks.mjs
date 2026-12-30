import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const COMPOSE = ["compose", "--env-file", "test-data/compose/.env", "-f", "test-data/compose/compose.yaml"];
const K8S_NAMESPACES = ["cgui-empty", "cgui-orphans", "cgui-minimal", "cgui-standard", "cgui-busy"];

function run(command, args, { env = process.env, ignoreError = false } = {}) {
  console.log(`> ${command} ${args.join(" ")}`);
  const result = spawnSync(command, args, { cwd: REPO_ROOT, env, stdio: "inherit" });
  if (result.error) {
    if (ignoreError) return;
    throw result.error;
  }
  if (result.status !== 0 && !ignoreError) {
    process.exit(result.status ?? 1);
  }
}

function runPnpm(args, options = {}) {
  if (process.platform === "win32") {
    return run("cmd.exe", ["/c", "pnpm", ...args], options);
  }
  return run("pnpm", args, options);
}

function compose(args) {
  run("docker", [...COMPOSE, ...args]);
}

function createNetwork() {
  run("docker", ["network", "create", "cgui-edge"], { ignoreError: true });
}

const actions = {
  up() {
    createNetwork();
    run("docker", ["run", "-d", "--name", "cgui-sample-bare", "alpine", "sleep", "infinity"]);
    compose(["up", "-d"]);
  },
  profiles() {
    createNetwork();
    compose(["--profile", "tools", "--profile", "ops", "up", "-d"]);
  },
  orphan() {
    compose(["-f", "test-data/compose/compose.orphan.yaml", "up", "-d", "legacy"]);
    compose(["up", "-d"]);
  },
  down() {
    run("docker", ["rm", "-f", "cgui-sample-bare"], { ignoreError: true });
    run("docker", [...COMPOSE, "--profile", "tools", "--profile", "ops", "down", "-v", "--remove-orphans"], {
      ignoreError: true,
    });
    run("docker", ["network", "rm", "cgui-edge"], { ignoreError: true });
  },
  "k8s-context"() {
    const profile = process.env.K8S_PROFILE ?? "minikube";
    run("minikube", ["update-context", "-p", profile]);
  },
  "k8s-up"() {
    run("kubectl", ["apply", "-f", "test-data/k8s"]);
  },
  "k8s-down"() {
    run("kubectl", ["delete", "namespace", ...K8S_NAMESPACES, "--wait=false"], {
      ignoreError: true,
    });
  },
  "pub-win"() {
    const env = { ...process.env };
    if (!("TAURI_SIGNING_PRIVATE_KEY" in env)) {
      const home = env.USERPROFILE || env.HOME || os.homedir();
      env.TAURI_SIGNING_PRIVATE_KEY = path.join(home, ".tauri", "container-gui.key");
    }
    if (!("TAURI_SIGNING_PRIVATE_KEY_PASSWORD" in env)) {
      env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD = "";
    }
    runPnpm(["tauri", "build", "--bundles", "nsis"], { env });
  },
};

const action = process.argv[2];
if (!action || !Object.hasOwn(actions, action)) {
  console.error(`Usage: node scripts/tasks.mjs <${Object.keys(actions).join("|")}>`);
  process.exit(2);
}
actions[action]();
