import { type Browser, chromium, expect, type Page, test as base } from "@playwright/test";
import { CDP_URL } from "./env.ts";

type WorkerFixtures = {
  cdpBrowser: Browser;
};

type TestFixtures = {
  appPage: Page;
};

export const test = base.extend<TestFixtures, WorkerFixtures>({
  cdpBrowser: [
    // oxlint-disable-next-line no-empty-pattern
    async ({}, use) => {
      const browser = await chromium.connectOverCDP(CDP_URL);
      await use(browser);
      await browser.close();
    },
    { scope: "worker" },
  ],

  appPage: async ({ cdpBrowser }, use, testInfo) => {
    const context = cdpBrowser.contexts()[0];
    if (!context) {
      throw new Error(`No browser context found on CDP endpoint ${CDP_URL}.`);
    }

    let page = context.pages()[0];
    if (!page) {
      page = await context.waitForEvent("page", { timeout: 15_000 });
    }
    await page.waitForLoadState("domcontentloaded");

    // Record a trace per test when connected over CDP and keep it only on failure.
    let tracingActive = false;
    try {
      await context.tracing.start({ screenshots: true, snapshots: true });
      tracingActive = true;
    } catch {
      // Tracing may not be supported on some CDP targets; fall back to screenshot on failure.
    }

    await use(page);

    const failed = testInfo.status !== testInfo.expectedStatus;
    if (tracingActive) {
      if (failed) {
        const tracePath = testInfo.outputPath("trace.zip");
        await context.tracing.stop({ path: tracePath });
        await testInfo.attach("trace", { path: tracePath, contentType: "application/zip" });
      } else {
        await context.tracing.stop();
      }
    } else if (failed) {
      const screenshotPath = testInfo.outputPath("failure.png");
      await page.screenshot({ path: screenshotPath }).catch(() => {});
      await testInfo.attach("screenshot", { path: screenshotPath, contentType: "image/png" });
    }
  },
});

export { expect };

/**
 * Navigate via the sidebar nav link so React Router transitions naturally.
 */
export async function navigateToSection(
  page: Page,
  section: "Containers" | "Images" | "Volumes" | "Kubernetes" | "Settings",
): Promise<void> {
  await page.locator("aside.side").getByRole("link", { name: section, exact: true }).click();
}
