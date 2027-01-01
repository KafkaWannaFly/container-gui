import { expect, test } from "./fixtures.ts";
import { ensureKubeConnected } from "./k8s.ts";
import {
  clearLogSearch,
  closeSourcePicker,
  ensureFollow,
  openSourcePicker,
  openUnifiedLogs,
  selectComposeProject,
  selectDockerOnly,
  setLogView,
} from "./logs.ts";

// Collected only with E2E_K8S=1 (`06-kubernetes*.spec.ts` is ignored otherwise).
test("unified Logs page merges Docker and Kubernetes streams and scopes runtime sources", async ({
  appPage,
}) => {
  await ensureKubeConnected(appPage);
  await openUnifiedLogs(appPage);
  await clearLogSearch(appPage);
  await selectComposeProject(appPage);
  await setLogView(appPage, "merged");

  // Compose-group selection leaves Kubernetes namespaces unselected once the pod catalog loads.
  const initialPanel = await openSourcePicker(appPage);
  const busyNamespace = initialPanel.getByRole("checkbox", {
    name: "Toggle Namespace cgui-busy",
    exact: true,
  });
  await expect(busyNamespace).toBeVisible({ timeout: 30_000 });
  await expect(busyNamespace).not.toBeChecked();
  await closeSourcePicker(appPage);

  const logView = appPage.getByRole("log");
  await expect(logView).toContainText("request handled", { timeout: 20_000 });

  // Add a single Kubernetes pod/container source alongside the running Docker sources.
  const panel = await openSourcePicker(appPage);
  await panel.getByRole("textbox", { name: "Filter log sources" }).fill("crashloop");
  const crashloopCheckbox = panel.getByRole("checkbox", {
    name: /^Show logs from Kubernetes · cgui-busy\/crashloop-/,
  });
  await expect(crashloopCheckbox).toHaveCount(1);
  if (!(await crashloopCheckbox.isChecked())) {
    await crashloopCheckbox.click();
  }
  await expect(crashloopCheckbox).toBeChecked();
  await closeSourcePicker(appPage);

  // Both runtimes appear in the merged view, tagged with their provider badges.
  await expect(logView).toContainText("request handled", { timeout: 20_000 });
  await expect(logView).toContainText("boom", { timeout: 30_000 });
  await expect(logView.locator(".g-kind-docker").first()).toBeVisible();
  await expect(logView.locator(".g-row:has(.g-kind-k8s)", { hasText: "boom" }).first()).toBeVisible();

  // Search spans the merged Docker + K8s stream.
  await appPage.getByPlaceholder("Search logs").fill("boom");
  await expect(logView.locator(".g-row:has(.g-kind-k8s)", { hasText: "boom" }).first()).toBeVisible();
  await expect(logView.locator(".g-row", { hasText: "request handled" })).toHaveCount(0);
  await clearLogSearch(appPage);
  await ensureFollow(appPage);

  // Toggling the K8s source off unsubscribes it and prunes its lines without stopping Docker.
  const reopenPanel = await openSourcePicker(appPage);
  await reopenPanel.getByRole("textbox", { name: "Filter log sources" }).fill("crashloop");
  const reopenCrashloop = reopenPanel.getByRole("checkbox", {
    name: /^Show logs from Kubernetes · cgui-busy\/crashloop-/,
  });
  await expect(reopenCrashloop).toHaveCount(1);
  await expect(reopenCrashloop).toBeChecked();
  await reopenCrashloop.click();
  await expect(reopenCrashloop).not.toBeChecked();
  await closeSourcePicker(appPage);

  await expect(logView.locator(".g-kind-k8s")).toHaveCount(0);
  await expect(logView).toContainText("request handled", { timeout: 20_000 });

  // Leave clean filters for subsequent specs in the shared app session.
  await selectDockerOnly(appPage);
});
