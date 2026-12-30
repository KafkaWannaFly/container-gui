import { execFileSync } from "node:child_process";
import type { Page } from "@playwright/test";
import { K8S_PROFILE, type K8sRunner, readRuntimeState, REPO_ROOT } from "./env.ts";
import { expect, navigateToSection } from "./fixtures.ts";

export const K8S_FIXTURE_NAMESPACES = [
  "cgui-empty",
  "cgui-orphans",
  "cgui-minimal",
  "cgui-standard",
  "cgui-busy",
] as const;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function execSafe(
  cmd: string,
  args: string[],
  opts: { ignoreError?: boolean; inherit?: boolean } = {},
): { ok: boolean; stdout: string; stderr: string } {
  try {
    const stdout = execFileSync(cmd, args, {
      cwd: REPO_ROOT,
      stdio: opts.inherit ? "inherit" : ["ignore", "pipe", "pipe"],
      encoding: "utf8",
    });
    return { ok: true, stdout: typeof stdout === "string" ? stdout.trim() : "", stderr: "" };
  } catch (err) {
    if (!opts.ignoreError) throw err;
    const stderr =
      err && typeof err === "object" && "stderr" in err && typeof err.stderr === "string"
        ? err.stderr.trim()
        : err instanceof Error
          ? err.message
          : String(err);
    return { ok: false, stdout: "", stderr };
  }
}

/** Runs kubectl pinned to the minikube profile's context, never the current one. */
export function runKubectl(
  runner: K8sRunner,
  args: string[],
  opts: { ignoreError?: boolean; inherit?: boolean } = {},
): { ok: boolean; stdout: string; stderr: string } {
  const pinned = ["--context", K8S_PROFILE, ...args];
  if (runner === "wsl") {
    return execSafe("wsl.exe", ["--cd", REPO_ROOT, "--", "kubectl", ...pinned], opts);
  }
  return execSafe("kubectl", pinned, opts);
}

/** A context name alone proves nothing; minikube labels its own nodes with the profile. */
function isProfileCluster(runner: K8sRunner): boolean {
  const res = runKubectl(
    runner,
    ["get", "nodes", "-l", `minikube.k8s.io/name=${K8S_PROFILE}`, "-o", "name", "--request-timeout=5s"],
    { ignoreError: true },
  );
  return res.ok && res.stdout !== "";
}

function assertProfileCluster(runner: K8sRunner): void {
  if (!isProfileCluster(runner)) {
    throw new Error(
      `Refusing to touch Kubernetes fixtures: context "${K8S_PROFILE}" is not the reachable minikube profile.`,
    );
  }
}

export function clusterServer(runner: K8sRunner): string {
  // JSON, not jsonpath: `wsl.exe --` goes through the login shell, and zsh globs `[0]`.
  const { stdout } = runKubectl(runner, ["config", "view", "--minify", "-o", "json"]);
  const config = JSON.parse(stdout) as { clusters?: Array<{ cluster?: { server?: string } }> };
  return config.clusters?.[0]?.cluster?.server ?? "";
}

export function captureKubectl(args: string[]): string {
  const runner = readRuntimeState()?.k8sRunner ?? "windows";
  const res = runKubectl(runner, args);
  return res.stdout;
}

/**
 * Finds the kubectl that reaches the minikube profile `K8S_PROFILE`.
 * Tries Windows kubeconfig first (`pnpm run k8s-context`), then falls back to WSL
 * when minikube runs inside WSL with its own kubeconfig.
 */
export function ensureK8sCluster(): K8sRunner {
  // 1. Try Windows side (native kubectl + `pnpm run k8s-context`).
  const winKubectl = execSafe("kubectl", ["version", "--client"], { ignoreError: true });
  if (winKubectl.ok) {
    execSafe("minikube", ["update-context", "-p", K8S_PROFILE], { ignoreError: true });
    if (isProfileCluster("windows")) {
      console.log("[e2e] Kubernetes cluster reachable via Windows kubectl.");
      return "windows";
    }
  }

  // 2. Fall back to WSL when minikube runs inside WSL.
  if (process.platform === "win32") {
    const wslKubectl = execSafe("wsl.exe", ["--", "kubectl", "version", "--client"], {
      ignoreError: true,
    });
    if (wslKubectl.ok) {
      execSafe("wsl.exe", ["--", "minikube", "update-context", "-p", K8S_PROFILE], {
        ignoreError: true,
      });
      if (isProfileCluster("wsl")) {
        console.log("[e2e] Kubernetes cluster reachable via WSL kubectl.");
        return "wsl";
      }
    }
  }

  throw new Error(
    `Kubernetes cluster is not reachable (checked Windows kubectl and WSL kubectl for profile "${K8S_PROFILE}").\n` +
      `Start minikube: \`minikube start -p ${K8S_PROFILE}\` in WSL (or \`wsl.exe -- minikube start -p ${K8S_PROFILE}\`), ` +
      `then refresh kubeconfig with \`pnpm run k8s-context\` (or \`wsl.exe -- minikube update-context -p ${K8S_PROFILE}\`).`,
  );
}

export async function deleteK8sFixtures(runner: K8sRunner, waitForDelete: boolean): Promise<void> {
  assertProfileCluster(runner);
  runKubectl(
    runner,
    ["delete", "namespace", ...K8S_FIXTURE_NAMESPACES, "--ignore-not-found", "--wait=false"],
    { ignoreError: true },
  );

  if (!waitForDelete) return;

  const deadline = Date.now() + 120_000;
  const fixtureSet = new Set<string>(K8S_FIXTURE_NAMESPACES);
  while (Date.now() < deadline) {
    const res = runKubectl(
      runner,
      ["get", "namespaces", "--no-headers", "-o", "custom-columns=:metadata.name"],
      { ignoreError: true },
    );
    if (res.ok) {
      const existing = res.stdout
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((name) => fixtureSet.has(name));
      if (existing.length === 0) return;
    }
    await sleep(1_500);
  }
  throw new Error(
    `Timed out waiting for Kubernetes fixture namespaces to finish terminating: ${K8S_FIXTURE_NAMESPACES.join(", ")}`,
  );
}

export function applyK8sFixtures(runner: K8sRunner): void {
  assertProfileCluster(runner);
  runKubectl(runner, ["apply", "-f", "test-data/k8s"], { inherit: true });
}

const EXPECTED_DEPLOYMENTS: Array<{ namespace: string; name: string }> = [
  { namespace: "cgui-minimal", name: "hello" },
  { namespace: "cgui-standard", name: "web" },
  { namespace: "cgui-standard", name: "api" },
  { namespace: "cgui-standard", name: "worker" },
  { namespace: "cgui-busy", name: "frontend" },
  { namespace: "cgui-busy", name: "checkout" },
  { namespace: "cgui-busy", name: "catalog" },
  { namespace: "cgui-busy", name: "search" },
  { namespace: "cgui-busy", name: "payments" },
  { namespace: "cgui-busy", name: "notifications" },
];

const EXPECTED_PODS: Array<{ namespace: string; names: string[] }> = [
  { namespace: "cgui-orphans", names: ["orphan-a", "orphan-b"] },
  { namespace: "cgui-busy", names: ["probe-demo"] },
];

export function waitForK8sFixtures(runner: K8sRunner, timeoutSeconds = 120): void {
  const timeoutArg = `--timeout=${timeoutSeconds}s`;

  for (const dep of EXPECTED_DEPLOYMENTS) {
    const res = runKubectl(
      runner,
      ["rollout", "status", `deployment/${dep.name}`, "-n", dep.namespace, timeoutArg],
      { ignoreError: true },
    );
    if (!res.ok) {
      throw new Error(
        `Timed out waiting for Deployment ${dep.namespace}/${dep.name} to roll out: ${res.stderr}`,
      );
    }
  }

  for (const group of EXPECTED_PODS) {
    const podArgs = group.names.map((name) => `pod/${name}`);
    const res = runKubectl(
      runner,
      ["wait", "--for=condition=Ready", ...podArgs, "-n", group.namespace, timeoutArg],
      { ignoreError: true },
    );
    if (!res.ok) {
      throw new Error(
        `Timed out waiting for Pods ${group.namespace}/${group.names.join(", ")} to become Ready: ${res.stderr}`,
      );
    }
  }
}

/**
 * Navigates to Kubernetes and ensures the status bar cluster drop-up has the
 * same cluster selected that the fixtures were applied to (triggering the WSL
 * scan on a fresh E2E install if needed). Specs mutate it, so no other
 * reachable cluster will do.
 */
export async function ensureKubeConnected(page: Page): Promise<void> {
  const server = readRuntimeState()?.k8sServer;
  if (!server) throw new Error("Global setup recorded no Kubernetes server.");

  await navigateToSection(page, "Kubernetes");
  await expect(page.locator(".k8s-page")).toBeVisible({ timeout: 15_000 });

  // Open the status bar cluster drop-up. Opening it calls `markWslScanned()`
  // and probes every discovered cluster (Windows + WSL).
  const clusterButton = page.locator("footer.statusbar button[title='Switch Kubernetes cluster']");
  await expect(clusterButton).toBeVisible({ timeout: 15_000 });
  await clusterButton.click();

  const dropup = page.locator(".endpoint-dropup");
  await expect(dropup).toBeVisible({ timeout: 15_000 });

  const header = dropup.locator(".endpoint-dropup-header");
  const selected =
    (await header.getByText(K8S_PROFILE, { exact: true }).isVisible()) &&
    (await header.getByText(server, { exact: true }).isVisible());

  if (selected) {
    await expect(header.locator("[title='Reachable']")).toBeVisible({ timeout: 30_000 });
    await page.keyboard.press("Escape");
  } else {
    const item = dropup
      .locator(".ant-dropdown-menu-item", { has: page.locator("[title='Reachable']") })
      .filter({ has: page.getByText(K8S_PROFILE, { exact: true }) })
      .filter({ has: page.getByText(server, { exact: true }) });
    await expect(item).toBeVisible({ timeout: 30_000 });
    await item.click();
  }

  await expect(page.locator(".k8s-workspace")).toBeVisible({ timeout: 25_000 });
  await expect(page.getByText("Snapshot unavailable")).toBeHidden();
}

/**
 * Selects exactly one namespace in the WorkspaceHeader multi-select filter.
 */
export async function selectSingleNamespace(page: Page, namespace: string): Promise<void> {
  const nsSelect = page.locator(".k8s-head .ant-select");
  await expect(nsSelect).toBeVisible();

  // Already showing only this namespace.
  const currentText = (await nsSelect.textContent())?.trim() ?? "";
  if (currentText === namespace) {
    return;
  }

  await nsSelect.click();
  const dropdown = page.locator(".ant-select-dropdown:visible").last();
  await expect(dropdown).toBeVisible({ timeout: 10_000 });

  // Use the bulk "All" toggle to clear the current selection cleanly:
  // if All is not pressed, click once to select all, then click again to clear to [].
  const allBtn = dropdown.getByRole("button", { name: "All", exact: true });
  await expect(allBtn).toBeVisible();
  if ((await allBtn.getAttribute("aria-pressed")) !== "true") {
    await allBtn.click();
    await expect(allBtn).toHaveAttribute("aria-pressed", "true");
  }
  await allBtn.click();
  await expect(allBtn).toHaveAttribute("aria-pressed", "false");

  const option = dropdown.locator(`.ant-select-item-option[title="${namespace}"]`);
  await expect(option).toBeVisible({ timeout: 10_000 });
  await option.click();

  // Close the dropdown and confirm the header reflects the picked namespace.
  await page.keyboard.press("Escape");
  await expect(page.locator(".k8s-graph-card .k8s-hint")).toContainText(`${namespace} ·`, {
    timeout: 20_000,
  });
}
