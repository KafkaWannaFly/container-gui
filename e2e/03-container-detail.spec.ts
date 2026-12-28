import { expect, navigateToSection, test } from "./fixtures.ts";

test("container detail shows Logs, runs Exec command, and lists Files at /", async ({ appPage }) => {
  await navigateToSection(appPage, "Containers");

  const search = appPage.getByPlaceholder("Search containers");
  await search.fill("container-gui-api-1");

  const link = appPage.getByRole("link", { name: "container-gui-api-1" });
  // If the compose group row is collapsed from a prior filter change, expand it first.
  const groupRow = appPage.locator("tr").filter({
    has: appPage.getByRole("link", { name: "container-gui", exact: true }),
  });
  await expect(groupRow).toBeVisible();
  if (!(await link.isVisible())) {
    await groupRow.locator(".anticon").first().click();
  }
  await expect(link).toBeVisible();
  await link.click();

  await expect(appPage.locator(".detail-title")).toContainText("container-gui-api-1");

  // 1. Logs tab (active by default) streams lines from the api service loop.
  const logView = appPage.getByRole("log");
  await expect(logView).toBeVisible();
  await expect(logView).toContainText("request handled", { timeout: 20_000 });

  // 2. Exec tab attaches an xterm session and runs `echo e2e-ok`.
  await appPage.getByRole("tab", { name: /Exec/ }).click();
  await expect(appPage.getByText("attached", { exact: true })).toBeVisible({ timeout: 20_000 });

  const termHost = appPage.locator(".term-host");
  await expect(termHost).toBeVisible();
  const xtermRows = termHost.locator(".xterm-rows");
  await expect(xtermRows).toBeVisible({ timeout: 15_000 });

  // Focus the terminal and run a command with a unique token.
  await termHost.click();
  await appPage.keyboard.type("echo e2e-ok");
  await appPage.keyboard.press("Enter");

  await expect(xtermRows).toContainText("e2e-ok", { timeout: 15_000 });

  // 3. Files tab lists `/` with standard Linux root directories.
  await appPage.getByRole("tab", { name: /Files/ }).click();
  const fsBody = appPage.locator(".fs-body");
  await expect(fsBody).toBeVisible();
  await expect(fsBody.getByText("bin", { exact: true }).first()).toBeVisible({ timeout: 20_000 });
  await expect(fsBody.getByText("etc", { exact: true }).first()).toBeVisible();
});
