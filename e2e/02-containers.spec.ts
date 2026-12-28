import { expect, navigateToSection, test } from "./fixtures.ts";

test.describe("Containers list and lifecycle", () => {
  test("lists bare container and compose group, and opens group services", async ({ appPage }) => {
    await navigateToSection(appPage, "Containers");

    const search = appPage.getByPlaceholder("Search containers");
    await expect(search).toBeVisible();

    // Verify bare fixture container is listed.
    await search.fill("cgui-sample-bare");
    await expect(appPage.getByRole("link", { name: "cgui-sample-bare" })).toBeVisible();

    // Verify the `container-gui` compose group is listed and open it.
    await search.fill("container-gui-api");
    const groupLink = appPage.getByRole("link", { name: "container-gui", exact: true });
    await expect(groupLink).toBeVisible();
    await groupLink.click();

    await expect(appPage).toHaveURL(/#\/containers\/group\/container-gui/);
    await expect(appPage.locator(".detail-title")).toContainText("container-gui");
    await expect(appPage.locator(".detail-title")).toContainText("compose");
    await expect(appPage.locator(".detail-sub")).toContainText("8 containers");

    // Verify the group's containers/services are shown in the group view.
    for (const container of ["cgui-gateway", "cgui-postgres", "cgui-redis", "cgui-mailer", "cgui-flaky"]) {
      await expect(appPage.locator(".detail-body").getByText(container).first()).toBeVisible();
    }
    await expect(
      appPage
        .locator(".detail-body")
        .getByText(/-api-1/)
        .first(),
    ).toBeVisible();
    await expect(appPage.locator(".detail-body").getByText("from 8 of 8 containers")).toBeVisible();
  });

  test("stops and starts a fixture container and reflects live state updates", async ({ appPage }) => {
    await navigateToSection(appPage, "Containers");

    const search = appPage.getByPlaceholder("Search containers");
    await search.fill("cgui-sample-bare");

    const row = appPage.locator("tr").filter({
      has: appPage.getByRole("link", { name: "cgui-sample-bare" }),
    });
    await expect(row).toBeVisible();

    // Stop the running container and wait for Docker event invalidation to flip the action button to Start.
    const stopButton = row.getByRole("button", { name: "Stop", exact: true });
    await expect(stopButton).toBeVisible();
    await stopButton.click();

    const startButton = row.getByRole("button", { name: "Start", exact: true });
    await expect(startButton).toBeVisible({ timeout: 25_000 });

    // Start it back up and verify the action button flips back to Stop.
    await startButton.click();
    await expect(stopButton).toBeVisible({ timeout: 25_000 });

    await search.fill("");
  });
});
