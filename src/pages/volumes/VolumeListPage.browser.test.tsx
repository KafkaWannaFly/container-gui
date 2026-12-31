import { clearMocks } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";
import { getPageCommand } from "../../test/commands";
import { makeUnmeasuredVolume, makeVolume } from "../../test/fixtures/docker";
import { setupIpcMock } from "../../test/ipc";
import { renderWithProviders } from "../../test/render";
import { resetCommandPaletteStore } from "../../test/stores";
import type { VolumeItem } from "../../types/docker";
import VolumeListPage from "./VolumeListPage";

function makeSampleVolumes(): VolumeItem[] {
  return [
    makeVolume({
      name: "app-data",
      driver: "local",
      mountpoint: "/var/lib/docker/volumes/app-data/_data",
      createdAt: "2026-12-25T10:00:00Z",
      sizeBytes: 12_582_912, // 12 MB
      inUse: true,
      refCount: 2,
    }),
    makeVolume({
      name: "cache-vol",
      driver: "nfs",
      mountpoint: "/var/lib/docker/volumes/cache-vol/_data",
      createdAt: "2026-12-24T08:30:00Z",
      sizeBytes: 5_242_880, // 5 MB
      inUse: false,
      refCount: 0,
    }),
    makeUnmeasuredVolume({
      name: "orphan-vol",
      driver: "local",
      mountpoint: "/var/lib/docker/volumes/orphan-vol/_data",
      createdAt: "2026-12-23T06:00:00Z",
      sizeBytes: null,
      sizeMeasuredAt: null,
      inUse: false,
      refCount: 0,
    }),
  ];
}

function setupVolumeListIpc(
  volumes: VolumeItem[] = makeSampleVolumes(),
  overrides: Record<string, (args: Record<string, unknown>) => unknown> = {},
) {
  let currentVolumes = [...volumes];
  return setupIpcMock({
    list_volumes: () => currentVolumes,
    refresh_volume_sizes: () => Promise.resolve(),
    remove_volume: (args) => {
      const name = String(args.name);
      currentVolumes = currentVolumes.filter((v) => v.name !== name);
      return Promise.resolve();
    },
    prune_volumes: () => {
      currentVolumes = currentVolumes.filter((v) => v.inUse);
      return Promise.resolve(5_242_880);
    },
    ...overrides,
  });
}

describe("VolumeListPage", () => {
  beforeEach(() => {
    clearMocks();
    resetCommandPaletteStore();
  });

  afterEach(async () => {
    await cleanup();
    clearMocks();
    resetCommandPaletteStore();
    vi.restoreAllMocks();
  });

  it("renders volume rows, metrics, drivers, sizes, dates, and triggers size refresh on mount", async () => {
    const ipc = setupVolumeListIpc();

    await renderWithProviders(<VolumeListPage />, { initialEntries: ["/volumes"] });

    await expect.element(page.getByRole("link", { name: "app-data" })).toBeVisible();
    await expect.element(page.getByRole("link", { name: "cache-vol" })).toBeVisible();
    await expect.element(page.getByRole("link", { name: "orphan-vol" })).toBeVisible();

    // Metrics: 1 of 3 in use, 2 orphaned · 1 unmeasured
    await expect.element(page.getByText("of 3")).toBeVisible();
    await expect.element(page.getByText("2 orphaned · 1 unmeasured")).toBeVisible();

    // Driver pills and formatted size / date
    await expect.element(page.getByText("nfs")).toBeVisible();
    await expect.element(page.getByText("12.0 MB")).toBeVisible();
    await expect.element(page.getByText("2026-12-25")).toBeVisible();

    // Background size measurement runs on mount
    await expect.poll(() => ipc.callsFor("refresh_volume_sizes")).toHaveLength(1);
  });

  it("renders the empty state and disables Delete and Prune buttons when there are no volumes", async () => {
    setupVolumeListIpc([]);

    await renderWithProviders(<VolumeListPage />, { initialEntries: ["/volumes"] });

    await expect.element(page.getByText("No volumes")).toBeVisible();
    await expect.element(page.getByRole("button", { name: /^delete$/i })).toBeDisabled();
    await expect.element(page.getByRole("button", { name: /prune unused/i })).toBeDisabled();
  });

  it("filters volumes by search query and usage status", async () => {
    setupVolumeListIpc();

    await renderWithProviders(<VolumeListPage />, { initialEntries: ["/volumes"] });
    await expect.element(page.getByRole("link", { name: "app-data" })).toBeVisible();

    // Search by name
    const searchInput = page.getByPlaceholder("Search volumes");
    await searchInput.fill("cache");
    await expect.element(page.getByRole("link", { name: "cache-vol" })).toBeVisible();
    await expect.element(page.getByRole("link", { name: "app-data" })).not.toBeInTheDocument();
    await expect.element(page.getByRole("link", { name: "orphan-vol" })).not.toBeInTheDocument();

    // Clear search and filter by "In use"
    await searchInput.fill("");
    await page.getByRole("combobox").click();
    await page.getByTitle("In use", { exact: true }).click();

    await expect.element(page.getByRole("link", { name: "app-data" })).toBeVisible();
    await expect.element(page.getByRole("link", { name: "cache-vol" })).not.toBeInTheDocument();

    // Filter by "Not in use"
    await page.getByRole("combobox").click();
    await page.getByTitle("Not in use", { exact: true }).click();

    await expect.element(page.getByRole("link", { name: "cache-vol" })).toBeVisible();
    await expect.element(page.getByRole("link", { name: "orphan-vol" })).toBeVisible();
    await expect.element(page.getByRole("link", { name: "app-data" })).not.toBeInTheDocument();
  });

  it("sorts by created date by default and supports sorting by name and size", async () => {
    setupVolumeListIpc([
      makeVolume({
        name: "charlie",
        createdAt: "2026-12-23T06:00:00Z",
        sizeBytes: 1_048_576,
      }),
      makeVolume({
        name: "delta",
        createdAt: "2026-12-25T10:00:00Z",
        sizeBytes: 5_242_880,
      }),
      makeVolume({
        name: "alpha",
        createdAt: "2026-12-24T08:00:00Z",
        sizeBytes: 10_485_760,
      }),
    ]);

    const screen = await renderWithProviders(<VolumeListPage />, { initialEntries: ["/volumes"] });
    const rowNames = () =>
      Array.from(screen.container.querySelectorAll("tbody a.row-link"), (link) => link.textContent ?? "");
    const header = (name: RegExp) => page.getByRole("columnheader", { name });

    await expect.poll(rowNames).toEqual(["delta", "alpha", "charlie"]);

    // Ant Design renders sort controls in the header automatically when `sorter` is set.
    const createdHeader = header(/created/i);
    await expect.element(createdHeader).toHaveAttribute("aria-sort", "descending");
    expect(
      screen.container.querySelector("th.ant-table-column-has-sorters .ant-table-column-sorter"),
    ).not.toBeNull();

    await header(/name/i).click();
    await expect.poll(rowNames).toEqual(["alpha", "charlie", "delta"]);
    await expect.element(header(/name/i)).toHaveAttribute("aria-sort", "ascending");

    await header(/name/i).click();
    await expect.poll(rowNames).toEqual(["delta", "charlie", "alpha"]);
    await expect.element(header(/name/i)).toHaveAttribute("aria-sort", "descending");

    await header(/size/i).click();
    await expect.poll(rowNames).toEqual(["charlie", "delta", "alpha"]);

    await header(/size/i).click();
    await expect.poll(rowNames).toEqual(["alpha", "delta", "charlie"]);
  });

  it("deletes an orphaned volume via row actions confirmation modal and disables delete for in-use volumes", async () => {
    const ipc = setupVolumeListIpc();

    await renderWithProviders(<VolumeListPage />, { initialEntries: ["/volumes"] });
    await expect.element(page.getByRole("link", { name: "app-data" })).toBeVisible();

    // In-use volume row: Delete menuitem is disabled
    const inUseRow = page.getByRole("row").filter({ hasText: "app-data" });
    await expect.element(inUseRow.getByRole("checkbox")).toBeDisabled();
    await inUseRow.getByRole("button", { name: "Actions" }).click();
    await expect
      .element(page.getByRole("menuitem", { name: "Delete" }))
      .toHaveAttribute("aria-disabled", "true");

    // Close menu with Escape before opening the unused row's Actions menu
    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByRole("menuitem", { name: "Delete" })).not.toBeInTheDocument();

    const unusedRow = page.getByRole("row").filter({ hasText: "cache-vol" });
    await unusedRow.getByRole("button", { name: "Actions" }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();

    await expect.element(page.getByRole("dialog").filter({ hasText: "Delete volume?" })).toBeVisible();
    await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();

    await expect
      .poll(() => ipc.callsFor("remove_volume"))
      .toEqual([{ cmd: "remove_volume", args: { name: "cache-vol", force: false } }]);
    await expect.element(page.getByRole("link", { name: "cache-vol" })).not.toBeInTheDocument();
    await expect.element(page.getByRole("link", { name: "app-data" })).toBeVisible();
  });

  it("selects unused volumes and batch-deletes them after Popconfirm confirmation", async () => {
    const ipc = setupVolumeListIpc();

    await renderWithProviders(<VolumeListPage />, { initialEntries: ["/volumes"] });
    await expect.element(page.getByRole("link", { name: "cache-vol" })).toBeVisible();

    await page.getByRole("row").filter({ hasText: "cache-vol" }).getByRole("checkbox").click();
    await page.getByRole("row").filter({ hasText: "orphan-vol" }).getByRole("checkbox").click();

    await expect.element(page.getByText("2 selected")).toBeVisible();
    await page.getByRole("button", { name: /^delete$/i }).click();

    await expect.element(page.getByText("Delete 2 volume(s)?")).toBeVisible();
    await page.getByRole("tooltip").getByRole("button", { name: "Delete" }).click();

    await expect
      .poll(() => ipc.callsFor("remove_volume"))
      .toEqual([
        { cmd: "remove_volume", args: { name: "cache-vol", force: false } },
        { cmd: "remove_volume", args: { name: "orphan-vol", force: false } },
      ]);
    await expect.element(page.getByText("Deleted 2 volume(s)")).toBeVisible();
    await expect.element(page.getByRole("link", { name: "cache-vol" })).not.toBeInTheDocument();
    await expect.element(page.getByRole("link", { name: "orphan-vol" })).not.toBeInTheDocument();
    await expect.element(page.getByRole("link", { name: "app-data" })).toBeVisible();
  });

  it("prunes unused volumes after Popconfirm confirmation and shows reclaimed bytes", async () => {
    const ipc = setupVolumeListIpc();

    await renderWithProviders(<VolumeListPage />, { initialEntries: ["/volumes"] });
    await expect.element(page.getByRole("link", { name: "cache-vol" })).toBeVisible();

    const pruneBtn = page.getByRole("button", { name: "Prune unused (2)" });
    await expect.element(pruneBtn).toBeEnabled();
    await pruneBtn.click();

    await expect.element(page.getByText("Prune 2 unused volume(s)?")).toBeVisible();
    await page.getByRole("tooltip").getByRole("button", { name: "Prune" }).click();

    await expect.poll(() => ipc.callsFor("prune_volumes")).toHaveLength(1);
    await expect.element(page.getByText("Reclaimed 5.0 MB")).toBeVisible();
    await expect.element(page.getByRole("link", { name: "cache-vol" })).not.toBeInTheDocument();
    await expect.element(page.getByRole("link", { name: "orphan-vol" })).not.toBeInTheDocument();
    await expect.element(page.getByRole("link", { name: "app-data" })).toBeVisible();
  });

  it("registers context-aware commands for prune and refresh sizes", async () => {
    const ipc = setupVolumeListIpc();

    await renderWithProviders(<VolumeListPage />, { initialEntries: ["/volumes"] });
    await expect.element(page.getByRole("link", { name: "app-data" })).toBeVisible();

    await expect.poll(() => ipc.callsFor("refresh_volume_sizes")).toHaveLength(1);
    await expect.poll(() => getPageCommand("volumes.refresh-sizes").disabled).toBe(false);
    void getPageCommand("volumes.refresh-sizes").action();
    await expect.poll(() => ipc.callsFor("refresh_volume_sizes")).toHaveLength(2);

    const prune = getPageCommand("volumes.prune-unused");
    expect(prune.disabled).toBe(false);
    expect(prune.badge).toBe("2 unused");
    void prune.action();
    await expect
      .element(page.getByRole("dialog").filter({ hasText: "Prune 2 unused volume(s)?" }))
      .toBeVisible();
    await page.getByRole("button", { name: "Prune", exact: true }).click();

    await expect.poll(() => ipc.callsFor("prune_volumes")).toHaveLength(1);
    await expect.element(page.getByText("Reclaimed 5.0 MB")).toBeVisible();
  });

  it("shows an error toast when remove_volume fails and supports right-click context menu", async () => {
    setupVolumeListIpc(makeSampleVolumes(), {
      remove_volume: () => Promise.reject({ kind: "Engine", message: "volume is in use" }),
    });

    await renderWithProviders(<VolumeListPage />, { initialEntries: ["/volumes"] });
    await expect.element(page.getByRole("link", { name: "cache-vol" })).toBeVisible();

    // Open right-click context menu on cache-vol
    await page.getByRole("row").filter({ hasText: "cache-vol" }).click({ button: "right" });
    await expect.element(page.getByRole("menuitem", { name: "Copy mountpoint" })).toBeVisible();
    await page.getByRole("menuitem", { name: "Delete" }).click();

    await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
    await expect.element(page.getByText("volume is in use")).toBeVisible();
    await expect.element(page.getByRole("link", { name: "cache-vol" })).toBeVisible();
  });
});
