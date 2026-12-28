import { expect, test } from "./fixtures.ts";
import { captureKubectl, ensureKubeConnected, selectSingleNamespace } from "./k8s.ts";

test.describe("Kubernetes object detail and actions", () => {
  test("Deployment detail shows overview header stats, Pods, YAML, and streaming Logs", async ({
    appPage,
  }) => {
    await ensureKubeConnected(appPage);
    await selectSingleNamespace(appPage, "cgui-standard");

    // Open Deployment/api from the tree.
    const tree = appPage.getByRole("tree", { name: "Kubernetes objects" });
    await tree.getByRole("button", { name: "Inspect Deployment api" }).click();

    await expect(appPage).toHaveURL(/#\/kubernetes\/Deployment\/cgui-standard\/api/);
    await expect(appPage.locator(".detail-title")).toContainText("api");
    await expect(appPage.locator(".detail-title")).toContainText("Deployment");

    // Overview header stats row.
    const stats = appPage.locator(".detail-head .stats");
    await expect(stats).toContainText("Replicas");
    await expect(stats).toContainText("2 / 2");
    await expect(stats).toContainText("Updated");
    await expect(stats).toContainText("Available");
    await expect(stats).toContainText("Strategy");
    await expect(stats).toContainText("Selector");

    // Pods tab lists the 2 owned pods.
    await appPage.getByRole("tab", { name: /Pods/ }).click();
    const podsTable = appPage.locator(".detail-body table");
    await expect(podsTable).toBeVisible();
    await expect(podsTable.locator("tbody tr.ant-table-row")).toHaveCount(2);
    await expect(podsTable).toContainText("api-");
    await expect(podsTable).toContainText("Running");

    // YAML tab renders the Deployment manifest.
    await appPage.getByRole("tab", { name: /YAML/ }).click();
    const yamlView = appPage.locator(".detail-body .df-view");
    await expect(yamlView).toBeVisible();
    await expect(yamlView).toContainText("kind: Deployment");
    await expect(yamlView).toContainText("name: api");
    await expect(yamlView).toContainText("namespace: cgui-standard");

    // Logs tab on a workload whose container emits stdout: cgui-busy/Deployment/crashloop (`echo boom; exit 1`).
    await appPage.getByRole("button", { name: "Back to Kubernetes workspace" }).click();
    await selectSingleNamespace(appPage, "cgui-busy");
    await tree.getByRole("button", { name: "Inspect Deployment crashloop" }).click();
    await expect(appPage.locator(".detail-title")).toContainText("crashloop");

    await appPage.getByRole("tab", { name: /Logs/ }).click();
    const logView = appPage.getByRole("log");
    await expect(logView).toBeVisible();
    await expect(logView).toContainText("boom", { timeout: 25_000 });
  });

  test("execs into a running fixture pod and runs echo e2e-k8s-ok", async ({ appPage }) => {
    await ensureKubeConnected(appPage);
    await selectSingleNamespace(appPage, "cgui-busy");

    // probe-demo runs busybox:1.36 with a shell (`while true; do sleep 3600; done`).
    const tree = appPage.getByRole("tree", { name: "Kubernetes objects" });
    await tree.getByRole("button", { name: "Inspect Pod probe-demo" }).click();
    await expect(appPage.locator(".detail-title")).toContainText("probe-demo");

    await appPage.getByRole("tab", { name: /Exec/ }).click();
    await expect(appPage.getByText("attached", { exact: true })).toBeVisible({ timeout: 20_000 });

    const termHost = appPage.locator(".term-host");
    await expect(termHost).toBeVisible();
    const xtermRows = termHost.locator(".xterm-rows");
    await expect(xtermRows).toBeVisible({ timeout: 15_000 });

    await termHost.click();
    await appPage.keyboard.type("echo e2e-k8s-ok");
    await appPage.keyboard.press("Enter");

    await expect(xtermRows).toContainText("e2e-k8s-ok", { timeout: 20_000 });
  });

  test("scales a Deployment up and back down through the UI", async ({ appPage }) => {
    await ensureKubeConnected(appPage);
    await selectSingleNamespace(appPage, "cgui-minimal");

    const tree = appPage.getByRole("tree", { name: "Kubernetes objects" });
    await tree.getByRole("button", { name: "Inspect Deployment hello" }).click();
    await expect(appPage.locator(".detail-title")).toContainText("hello");

    const replicasStat = appPage.locator(".detail-head .stats .stat").filter({ hasText: "Replicas" });
    await expect(replicasStat).toContainText("1 / 1", { timeout: 20_000 });

    const setScaleViaModal = async (target: number) => {
      await appPage.getByRole("button", { name: /\bScale$/ }).click();
      const modal = appPage.getByRole("dialog", { name: /Scale Deployment \/ hello/ });
      await expect(modal).toBeVisible();
      const input = modal.getByRole("spinbutton");
      await input.fill(String(target));
      await modal.getByRole("button", { name: "Apply scale" }).click();
      await expect(modal).toBeHidden({ timeout: 15_000 });
    };

    try {
      await setScaleViaModal(2);
      await expect(replicasStat).toContainText("2 / 2", { timeout: 30_000 });

      const actualSpec = captureKubectl([
        "get",
        "deployment",
        "hello",
        "-n",
        "cgui-minimal",
        "-o",
        "custom-columns=:spec.replicas",
        "--no-headers",
      ]);
      expect(actualSpec).toBe("2");
    } finally {
      // Restore the fixture Deployment back to 1 replica.
      await setScaleViaModal(1);
    }

    await expect(replicasStat).toContainText("1 / 1", { timeout: 30_000 });
  });

  test("ConfigMap detail shows its keys and Secret detail reveals a masked value", async ({ appPage }) => {
    await ensureKubeConnected(appPage);
    await selectSingleNamespace(appPage, "cgui-standard");

    // Open ConfigMap/api-config from the graph.
    const graph = appPage.locator(".k8s-graph");
    await graph.getByRole("button", { name: "Open ConfigMap/api-config details" }).click();
    await expect(appPage.locator(".detail-title")).toContainText("api-config");

    await appPage.getByRole("tab", { name: /Data/ }).click();
    const detailBody = appPage.locator(".detail-body");
    await expect(detailBody).toContainText("app.yaml");
    await expect(detailBody).toContainText("db.host");
    await expect(detailBody).toContainText("pg.cgui-standard.svc");
    await expect(detailBody).toContainText("logo.bin");

    // Return to workspace and open Secret/pg-credentials from the graph.
    await appPage.getByRole("button", { name: "Back to Kubernetes workspace" }).click();
    await expect(graph).toBeVisible();
    await graph.getByRole("button", { name: "Open Secret/pg-credentials details" }).click();
    await expect(appPage.locator(".detail-title")).toContainText("pg-credentials");

    await appPage.getByRole("tab", { name: /Data/ }).click();
    await expect(detailBody).toContainText("Secret values are masked by default");
    await expect(detailBody).toContainText("password");
    await expect(detailBody).not.toContainText("cgui-test-password");

    // Reveal all values and confirm the decoded secret value appears.
    await detailBody.getByRole("button", { name: "Reveal all" }).click();
    await expect(detailBody).toContainText("cgui-test-password", { timeout: 15_000 });
    await expect(detailBody).toContainText("cgui");
  });
});
