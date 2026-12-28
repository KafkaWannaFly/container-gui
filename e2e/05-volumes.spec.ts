import { expect, navigateToSection, test } from "./fixtures.ts";

const COMPOSE_VOLUMES = [
  "container-gui_pgdata",
  "container-gui_redis-data",
  "container-gui_gateway-conf",
  "container-gui_api-cache",
];

test("lists compose volumes and opens volume detail", async ({ appPage }) => {
  await navigateToSection(appPage, "Volumes");

  const search = appPage.getByPlaceholder("Search volumes");
  await expect(search).toBeVisible();
  await search.fill("container-gui_");

  for (const volume of COMPOSE_VOLUMES) {
    await expect(appPage.getByRole("link", { name: volume })).toBeVisible();
  }

  // Open detail page for one of the compose volumes.
  await appPage.getByRole("link", { name: "container-gui_pgdata" }).click();

  await expect(appPage).toHaveURL(/#\/volumes\/container-gui_pgdata/);
  await expect(appPage.locator(".detail-title")).toContainText("container-gui_pgdata");
  await expect(appPage.getByText("Storage", { exact: true })).toBeVisible();
  await expect(appPage.locator(".detail-body").getByRole("link", { name: "container-gui" })).toBeVisible();
});
