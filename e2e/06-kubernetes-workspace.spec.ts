import { expect, test } from "./fixtures.ts";
import { ensureKubeConnected, K8S_FIXTURE_NAMESPACES, selectSingleNamespace } from "./k8s.ts";

test.describe("Kubernetes workspace", () => {
  test("connects to the cluster and shows reachable status in the drop-up", async ({ appPage }) => {
    await ensureKubeConnected(appPage);

    await expect(appPage.locator(".k8s-workspace")).toBeVisible();
    await expect(appPage.getByText("Snapshot unavailable")).toBeHidden();
    await expect(appPage.getByText("Select a Kubernetes cluster in the status bar")).toBeHidden();

    // Open the cluster drop-up and confirm the active cluster reports Reachable with a version.
    const clusterButton = appPage.locator("footer.statusbar button[title='Switch Kubernetes cluster']");
    await clusterButton.click();

    const dropupHeader = appPage.locator(".endpoint-dropup .endpoint-dropup-header");
    await expect(dropupHeader).toBeVisible();
    await expect(dropupHeader.locator("[title='Reachable']")).toBeVisible({ timeout: 15_000 });
    await expect(dropupHeader.locator(".ping-bad")).toBeHidden();

    await appPage.keyboard.press("Escape");
  });

  test("namespace filter lists cgui-* fixtures and shows cgui-standard and cgui-busy objects", async ({
    appPage,
  }) => {
    await ensureKubeConnected(appPage);

    // Open the namespace filter and verify all 5 fixture namespaces are listed.
    const nsSelect = appPage.locator(".k8s-head .ant-select");
    await nsSelect.click();
    const dropdown = appPage.locator(".ant-select-dropdown:visible").last();
    await expect(dropdown).toBeVisible();

    for (const ns of K8S_FIXTURE_NAMESPACES) {
      await expect(dropdown.locator(`.ant-select-item-option[title="${ns}"]`)).toBeVisible();
    }
    await appPage.keyboard.press("Escape");

    // Scope to cgui-standard and verify both the tree and the graph render its objects.
    await selectSingleNamespace(appPage, "cgui-standard");
    const tree = appPage.getByRole("tree", { name: "Kubernetes objects" });
    await expect(tree.getByRole("button", { name: "Inspect Deployment web" })).toBeVisible();
    await expect(tree.getByRole("button", { name: "Inspect Deployment api" })).toBeVisible();
    await expect(tree.getByRole("button", { name: "Inspect Deployment worker" })).toBeVisible();
    await expect(tree.getByRole("button", { name: "Inspect StatefulSet pg" })).toBeVisible();

    const graph = appPage.locator(".k8s-graph");
    await expect(graph.getByRole("button", { name: "Open Deployment/web details" })).toBeVisible();
    await expect(graph.getByRole("button", { name: "Open Deployment/api details" })).toBeVisible();
    await expect(graph.getByRole("button", { name: "Open Service/web details" })).toBeVisible();
    await expect(graph.getByRole("button", { name: "Open Ingress/web details" })).toBeVisible();

    // Switch to cgui-busy and verify its workloads and pods appear in tree and graph.
    await selectSingleNamespace(appPage, "cgui-busy");
    await expect(tree.getByRole("button", { name: "Inspect Deployment frontend" })).toBeVisible();
    await expect(tree.getByRole("button", { name: "Inspect Deployment checkout" })).toBeVisible();
    await expect(tree.getByRole("button", { name: "Inspect Pod probe-demo" })).toBeVisible();
    await expect(graph.getByRole("button", { name: "Open Deployment/frontend details" })).toBeVisible();
    await expect(graph.getByRole("button", { name: "Open Service/frontend details" })).toBeVisible();
  });

  test("cgui-orphans shows bare pods without workloads and cgui-empty shows the empty state", async ({
    appPage,
  }) => {
    await ensureKubeConnected(appPage);

    // cgui-orphans: 0 workloads, bare pods shown as root rows in tree, plus Service + ConfigMap in graph.
    await selectSingleNamespace(appPage, "cgui-orphans");
    await expect(appPage.locator(".k8s-tree-card .k8s-hint")).toContainText("2 pods · 0 workloads");
    const tree = appPage.getByRole("tree", { name: "Kubernetes objects" });
    await expect(tree.getByRole("button", { name: "Inspect Pod orphan-a" })).toBeVisible();
    await expect(tree.getByRole("button", { name: "Inspect Pod orphan-b" })).toBeVisible();

    const graph = appPage.locator(".k8s-graph");
    await expect(graph.getByRole("button", { name: "Open Pod/orphan-a details" })).toBeVisible();
    await expect(graph.getByRole("button", { name: "Open Service/orphan-svc details" })).toBeVisible();
    await expect(graph.getByRole("button", { name: "Open ConfigMap/orphan-config details" })).toBeVisible();

    // cgui-empty: no objects in either tree or graph.
    await selectSingleNamespace(appPage, "cgui-empty");
    await expect(appPage.locator(".k8s-tree-card")).toContainText("No workloads in this namespace.");
    await expect(appPage.locator(".k8s-graph-card")).toContainText("No objects to show");
  });
});
