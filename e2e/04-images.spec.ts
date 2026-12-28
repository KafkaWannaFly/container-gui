import { expect, navigateToSection, test } from "./fixtures.ts";

test("lists fixture images and opens image detail", async ({ appPage }) => {
  await navigateToSection(appPage, "Images");

  const search = appPage.getByPlaceholder("Search repository or tag");
  await expect(search).toBeVisible();

  // Image search matches repository or tag separately.
  await search.fill("alpine");
  await expect(appPage.getByRole("link", { name: "alpine:3.20" })).toBeVisible();

  // Check nginx:alpine fixture image and open its detail page.
  await search.fill("nginx");
  const nginxLink = appPage.getByRole("link", { name: "nginx:alpine" });
  await expect(nginxLink).toBeVisible();
  await nginxLink.click();

  await expect(appPage).toHaveURL(/#\/images\//);
  await expect(appPage.locator(".detail-title")).toContainText("nginx:alpine");
  await expect(appPage.getByRole("tab", { name: /Overview/ })).toHaveAttribute("aria-selected", "true");
  await expect(appPage.getByText("Image ID", { exact: true })).toBeVisible();
  await expect(appPage.locator(".detail-body").getByText("Platform", { exact: true })).toBeVisible();
});
