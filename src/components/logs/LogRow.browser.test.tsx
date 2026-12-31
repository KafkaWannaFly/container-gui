import { expect, it } from "vitest";
import { page } from "vitest/browser";
import { renderWithProviders } from "../../test/render";
import type { LogLine, LogSource } from "./logModel";
import { parseLine } from "./logParse";
import { LogRow } from "./LogRow";

it("expands and collapses a JSON log row on click", async () => {
  const parsed = parseLine(
    {
      ts: "2026-03-15T10:20:30.000Z",
      stream: "stdout",
      text: JSON.stringify({ level: "info", msg: "request done", status: 200 }),
    },
    1,
  );
  const line: LogLine = { ...parsed, sourceId: "web" };
  const sources = new Map<string, LogSource>([["web", { id: "web", label: "web", color: "var(--teal)" }]]);

  const screen = await renderWithProviders(
    <LogRow
      line={line}
      withTag
      sources={sources}
      opts={{
        zone: "UTC",
        pretty: true,
        anchor: null,
        highlight: (text) => text,
        onToggleAnchor: () => {},
        onSolo: () => {},
      }}
    />,
  );

  await expect.element(page.getByText("status=200")).toBeVisible();
  expect(screen.container.querySelector(".lg-pretty")).toBeNull();

  await page.getByRole("group").click();
  await expect
    .poll(() => screen.container.querySelector(".lg-pretty")?.textContent ?? "")
    .toContain('"status": 200');

  await page.getByRole("group").click();
  await expect.poll(() => screen.container.querySelector(".lg-pretty")).toBeNull();
});

it("renders a deferred JSON candidate lazily when pretty is enabled", async () => {
  const parsed = parseLine(
    {
      ts: "2026-03-15T10:20:30.000Z",
      stream: "stdout",
      text: JSON.stringify({ level: "info", msg: "request done", status: 200 }),
    },
    2,
    { deferJson: true },
  );
  const line: LogLine = { ...parsed, sourceId: "web" };
  const sources = new Map<string, LogSource>([["web", { id: "web", label: "web", color: "var(--teal)" }]]);

  const screen = await renderWithProviders(
    <LogRow
      line={line}
      withTag
      sources={sources}
      opts={{
        zone: "UTC",
        pretty: true,
        anchor: null,
        highlight: (text) => text,
        onToggleAnchor: () => {},
        onSolo: () => {},
      }}
    />,
  );

  await expect.element(page.getByText("status=200")).toBeVisible();
  await page.getByRole("group").click();
  await expect
    .poll(() => screen.container.querySelector(".lg-pretty")?.textContent ?? "")
    .toContain('"status": 200');
});
