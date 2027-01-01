import { expect, navigateToSection, test } from "./fixtures.ts";
import {
  clearLogSearch,
  closeSourcePicker,
  ensureFollow,
  openSourcePicker,
  openUnifiedLogs,
  resetUnifiedLogs,
  selectComposeProject,
  setLogView,
} from "./logs.ts";

const API_SOURCE_CHECKBOX = /^Show logs from Docker · container-gui-api-1/;

test("unified Logs page streams multiple Docker containers and filters lines by search", async ({
  appPage,
}) => {
  await resetUnifiedLogs(appPage);

  await expect(appPage.getByText(/· 8 of \d+ selected/)).toBeVisible();
  const logView = appPage.getByRole("log");
  await expect(logView).toBeVisible();
  await expect(logView).toContainText("request handled", { timeout: 20_000 });
  await expect(logView).toContainText("worker tick", { timeout: 20_000 });
  await expect(logView.locator(".g-kind-docker").first()).toBeVisible();

  // Search narrows the merged stream to matching lines only.
  const search = appPage.getByPlaceholder("Search logs");
  await search.fill("worker tick");
  await expect(logView.locator(".g-row", { hasText: "worker tick" }).first()).toBeVisible();
  await expect(logView.locator(".g-row", { hasText: "request handled" })).toHaveCount(0);

  // Clearing search brings the other containers' lines back.
  await clearLogSearch(appPage);
  await ensureFollow(appPage);
  await expect(logView).toContainText("request handled", { timeout: 20_000 });
});

test("unified Logs page scopes sources via picker, splits view, and restores filters after navigation", async ({
  appPage,
}) => {
  await resetUnifiedLogs(appPage);

  const panel = await openSourcePicker(appPage);
  await panel.getByRole("button", { name: "None", exact: true }).click();
  await closeSourcePicker(appPage);

  const logView = appPage.getByRole("log");
  await expect(logView).toContainText("No log sources selected");
  await expect(appPage.getByText(/· 0 of \d+ selected/)).toBeVisible();
  await expect(appPage.getByRole("button", { name: "Log sources shown" })).toHaveText(/Sources 0\/\d+/);

  // Filter the picker down to one container and enable it via its checkbox.
  const picker = await openSourcePicker(appPage);
  await picker.getByRole("textbox", { name: "Filter log sources" }).fill("container-gui-api-1");
  const apiCheckbox = picker.getByRole("checkbox", { name: API_SOURCE_CHECKBOX });
  await expect(apiCheckbox).toHaveCount(1);
  await apiCheckbox.click();
  await expect(apiCheckbox).toBeChecked();
  await closeSourcePicker(appPage);

  await expect(appPage.getByText(/· 1 of \d+ selected/)).toBeVisible();
  await expect(logView).toContainText("request handled", { timeout: 20_000 });
  // Unsubscribed worker sources are pruned from the merged buffer.
  await expect(logView.locator(".g-row", { hasText: "worker tick" })).toHaveCount(0);

  // Split view is hidden from the Display menu when fewer than two sources are selected.
  await appPage.getByRole("button", { name: /Display/ }).click();
  const displayMenu = appPage.locator(".ant-dropdown-menu:visible").last();
  await expect(displayMenu).toBeVisible();
  await expect(displayMenu.getByRole("menuitem", { name: /^View\s/ })).toHaveCount(0);
  await appPage.keyboard.press("Escape");
  await expect(displayMenu).toBeHidden();

  // With the compose group enabled, split view renders per-source columns.
  await selectComposeProject(appPage);
  await setLogView(appPage, "split");
  const columns = appPage.locator(".g-split .g-col");
  await expect(columns.nth(1)).toBeVisible();
  const apiColumn = columns.filter({ has: appPage.locator('.g-col-h span[title="api"]') }).first();
  await expect(apiColumn).toBeVisible();
  await expect(apiColumn).toContainText("request handled", { timeout: 20_000 });
  await setLogView(appPage, "merged");

  // Narrow to api-1 and search; session filter store restores both after leaving /logs.
  const narrowPanel = await openSourcePicker(appPage);
  await narrowPanel.getByRole("button", { name: "None", exact: true }).click();
  await narrowPanel.getByRole("textbox", { name: "Filter log sources" }).fill("container-gui-api-1");
  const narrowApiCheckbox = narrowPanel.getByRole("checkbox", { name: API_SOURCE_CHECKBOX });
  await expect(narrowApiCheckbox).toHaveCount(1);
  await narrowApiCheckbox.click();
  await expect(narrowApiCheckbox).toBeChecked();
  await closeSourcePicker(appPage);

  await appPage.getByPlaceholder("Search logs").fill("request handled");

  await navigateToSection(appPage, "Containers");
  await expect(appPage).toHaveURL(/#\/containers/);
  await openUnifiedLogs(appPage);

  await expect(appPage.getByPlaceholder("Search logs")).toHaveValue("request handled");
  await expect(appPage.getByText(/· 1 of \d+ selected/)).toBeVisible();
  await expect(appPage.getByRole("log")).toContainText("request handled", { timeout: 20_000 });

  await resetUnifiedLogs(appPage);
});
