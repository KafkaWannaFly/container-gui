import type { Locator, Page } from "@playwright/test";
import { expect, navigateToSection } from "./fixtures.ts";

/** Navigates to the unified Logs page via the sidebar and waits for its toolbar. */
export async function openUnifiedLogs(page: Page): Promise<void> {
  await navigateToSection(page, "Logs");
  await expect(page).toHaveURL(/#\/logs$/);
  await expect(page.getByRole("button", { name: "Log sources shown" })).toBeVisible();
  await expect(page.getByPlaceholder("Search logs")).toBeVisible();
}

/**
 * Opens the source scope popover and waits until the Docker fixture catalog has loaded,
 * so presets and checkboxes never apply against an empty loading catalog.
 */
export async function openSourcePicker(page: Page): Promise<Locator> {
  const trigger = page.getByRole("button", { name: "Log sources shown" });
  await expect(trigger).toBeVisible();
  if ((await trigger.getAttribute("aria-expanded")) !== "true") {
    await trigger.click();
  }

  const panel = page.locator(".lg-picker-panel");
  await expect(panel).toBeVisible();

  // Clear any picker-local query left from an earlier open so groups are not filtered out.
  const filter = panel.getByRole("textbox", { name: "Filter log sources" });
  await expect(filter).toBeVisible();
  if ((await filter.inputValue()) !== "") {
    await filter.fill("");
  }
  await expect(filter).toHaveValue("");

  await expect(
    panel.getByRole("checkbox", { name: "Toggle Compose container-gui", exact: true }),
  ).toBeVisible({ timeout: 20_000 });
  return panel;
}

export async function closeSourcePicker(page: Page): Promise<void> {
  const trigger = page.getByRole("button", { name: "Log sources shown" });
  if ((await trigger.getAttribute("aria-expanded")) === "true") {
    await trigger.click();
  }
  await expect(page.locator(".lg-picker-panel")).toBeHidden();
}

export async function clearLogSearch(page: Page): Promise<void> {
  const input = page.getByPlaceholder("Search logs");
  if ((await input.inputValue()) !== "") {
    await input.fill("");
  }
  await expect(input).toHaveValue("");
}

/** Keeps Virtuoso pinned to the newest lines so live rows stay mounted in the viewport. */
export async function ensureFollow(page: Page): Promise<void> {
  const follow = page.getByRole("button", { name: "Follow", exact: true });
  await expect(follow).toBeVisible();
  if (!((await follow.getAttribute("class")) ?? "").includes("ant-btn-primary")) {
    await follow.click();
  }
  await expect(follow).toHaveClass(/ant-btn-primary/);
  // Move off the toolbar so the Follow tooltip cannot cover header buttons.
  await page.mouse.move(0, 0);
}

export async function setLogView(page: Page, target: "merged" | "split"): Promise<void> {
  const viewRoot = target === "merged" ? page.getByRole("log") : page.locator(".g-split");
  if (await viewRoot.first().isVisible()) {
    await ensureFollow(page);
    return;
  }

  await page.keyboard.press("F1");
  const modal = page.locator(".cmd-palette-modal");
  await expect(modal).toBeVisible();

  const label = target === "merged" ? "Show merged log view" : "Show side-by-side log view";
  await modal.getByPlaceholder("Type a command or search…").fill(label);
  const command = modal.getByRole("button", { name: label }).first();
  await expect(command).toBeEnabled();
  await command.click();

  await expect(modal).toBeHidden();
  await expect(viewRoot.first()).toBeVisible();
  await ensureFollow(page);
}

export async function selectDockerOnly(page: Page): Promise<void> {
  const panel = await openSourcePicker(page);
  const dockerOnly = panel.getByRole("button", { name: "Docker only", exact: true });
  await dockerOnly.click();
  await expect(dockerOnly).toHaveClass(/ant-btn-primary/);
  await closeSourcePicker(page);
}

/**
 * Selects only the 8 baseline containers of the `container-gui` Compose group, so other
 * containers on the host daemon (e.g. the `minikube` node VM) do not flood the merged view.
 */
export async function selectComposeProject(page: Page): Promise<void> {
  const panel = await openSourcePicker(page);
  await panel.getByRole("button", { name: "None", exact: true }).click();
  const composeGroup = panel.getByRole("checkbox", { name: "Toggle Compose container-gui", exact: true });
  await composeGroup.click();
  await expect(composeGroup).toBeChecked();
  await closeSourcePicker(page);
}

/** Restores deterministic session filters (compose group, merged view, empty search, following). */
export async function resetUnifiedLogs(page: Page): Promise<void> {
  await openUnifiedLogs(page);
  await clearLogSearch(page);
  await selectComposeProject(page);
  await setLogView(page, "merged");
}
