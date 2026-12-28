import { expect, test } from "./fixtures.ts";

test("boots and connects to the Docker engine", async ({ appPage }) => {
  // Confirm the debug build loads the bundled frontend rather than the Vite dev server.
  expect(appPage.url()).not.toContain("localhost:1420");

  // Wait for the status bar endpoint switcher to appear once Docker status resolves.
  const endpointButton = appPage.locator("footer.statusbar button[title='Switch endpoint']");
  await expect(endpointButton).toBeVisible({ timeout: 25_000 });
  await expect(endpointButton).not.toContainText("connecting");

  // Standby / unreachable screen must not be shown.
  await expect(appPage.getByText("Container engine not reachable")).toBeHidden();

  // Sidebar navigation is rendered and Containers is the default route.
  await expect(appPage.locator("aside.side").getByRole("link", { name: "Containers" })).toBeVisible();
  await expect(appPage.getByPlaceholder("Search containers")).toBeVisible();
});
