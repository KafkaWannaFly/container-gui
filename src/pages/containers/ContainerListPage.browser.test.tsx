import { clearMocks } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "vitest-browser-react";
import { page } from "vitest/browser";
import { findPageCommand, getPageCommand } from "../../test/commands";
import { makeContainer, makeContainerStats, makeSystemInfo } from "../../test/fixtures/docker";
import { setupIpcMock } from "../../test/ipc";
import { renderWithProviders } from "../../test/render";
import { resetCommandPaletteStore } from "../../test/stores";
import type { ContainerSummary } from "../../types/docker";
import ContainerListPage from "./ContainerListPage";

const WEB_ID = "1111111111111111111111111111111111111111111111111111111111111111";
const DB_ID = "2222222222222222222222222222222222222222222222222222222222222222";
const SOLO_ID = "3333333333333333333333333333333333333333333333333333333333333333";

function makeSampleContainers(): ContainerSummary[] {
  return [
    makeContainer({
      id: WEB_ID,
      names: ["web-1"],
      image: "nginx:1.27",
      state: "running",
      composeProject: "demo-stack",
      composeService: "web",
    }),
    makeContainer({
      id: DB_ID,
      names: ["db-1"],
      image: "postgres:16",
      state: "exited",
      status: "Exited (0) 1 hour ago",
      ports: [],
      composeProject: "demo-stack",
      composeService: "db",
    }),
    makeContainer({
      id: SOLO_ID,
      names: ["redis-solo"],
      image: "redis:7-alpine",
      state: "running",
      ports: [],
      composeProject: null,
      composeService: null,
      composeWorkingDir: null,
      composeConfigFiles: null,
    }),
  ];
}

function setupContainerListIpc(containers: ContainerSummary[] = makeSampleContainers()) {
  return setupIpcMock({
    list_containers: containers,
    metrics_latest: [
      makeContainerStats({ id: WEB_ID, cpuPercent: 25, memoryUsage: 67_108_864 }),
      makeContainerStats({ id: SOLO_ID, cpuPercent: 10, memoryUsage: 33_554_432 }),
    ],
    system_info: makeSystemInfo({ cpus: 8, memoryTotal: 16_777_216_000 }),
    container_action: () => Promise.resolve(),
  });
}

describe("ContainerListPage", () => {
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

  it("renders compose groups and standalone rows along with summary metrics", async () => {
    setupContainerListIpc();

    await renderWithProviders(<ContainerListPage />, { initialEntries: ["/containers"] });

    // Compose group header and its auto-expanded children
    await expect.element(page.getByRole("link", { name: "demo-stack" })).toBeVisible();
    await expect.element(page.getByText("2 containers")).toBeVisible();
    await expect.element(page.getByRole("link", { name: "web-1" })).toBeVisible();
    await expect.element(page.getByRole("link", { name: "db-1" })).toBeVisible();

    // Standalone container row
    await expect.element(page.getByRole("link", { name: "redis-solo" })).toBeVisible();

    // Running metric card (2 of 3)
    await expect.element(page.getByText("of 3")).toBeVisible();
  });

  it("renders the empty state when there are no containers", async () => {
    setupContainerListIpc([]);

    await renderWithProviders(<ContainerListPage />, { initialEntries: ["/containers"] });

    await expect.element(page.getByText("No containers")).toBeVisible();
  });

  it("filters containers by search query (name and image) and by status", async () => {
    setupContainerListIpc();

    await renderWithProviders(<ContainerListPage />, { initialEntries: ["/containers"] });
    await expect.element(page.getByRole("link", { name: "web-1" })).toBeVisible();

    // Search by image name
    const searchInput = page.getByPlaceholder("Search containers");
    await searchInput.fill("postgres");
    await expect.element(page.getByRole("link", { name: "db-1" })).toBeVisible();
    await expect.element(page.getByRole("link", { name: "web-1" })).not.toBeInTheDocument();
    await expect.element(page.getByRole("link", { name: "redis-solo" })).not.toBeInTheDocument();

    // Clear search and filter by status = Exited
    await searchInput.fill("");
    await expect.element(page.getByRole("link", { name: "redis-solo" })).toBeVisible();

    await page.getByRole("combobox").click();
    await page.getByTitle("Exited", { exact: true }).click();

    await expect.element(page.getByRole("link", { name: "db-1" })).toBeVisible();
    await expect.element(page.getByRole("link", { name: "web-1" })).not.toBeInTheDocument();
    await expect.element(page.getByRole("link", { name: "redis-solo" })).not.toBeInTheDocument();
  });

  it("collapses and re-expands compose groups via the toolbar toggle button", async () => {
    setupContainerListIpc();

    const screen = await renderWithProviders(<ContainerListPage />, { initialEntries: ["/containers"] });
    await expect.element(page.getByRole("link", { name: "web-1" })).toBeVisible();

    // The toolbar Collapse/Expand all button sits immediately after the status Select in `.toolbar`.
    const toggleBtn = screen.container.querySelector(".toolbar > button");
    expect(toggleBtn).not.toBeNull();

    await page.elementLocator(toggleBtn as HTMLElement).click();
    await expect.element(page.getByRole("link", { name: "web-1" })).not.toBeInTheDocument();
    await expect.element(page.getByRole("link", { name: "demo-stack" })).toBeVisible();
    await expect.element(page.getByRole("link", { name: "redis-solo" })).toBeVisible();

    await page.elementLocator(toggleBtn as HTMLElement).click();
    await expect.element(page.getByRole("link", { name: "web-1" })).toBeVisible();
    await expect.element(page.getByRole("link", { name: "db-1" })).toBeVisible();
  });

  it("selects rows and runs a batch Stop action only for eligible running containers", async () => {
    const ipc = setupContainerListIpc();

    const screen = await renderWithProviders(<ContainerListPage />, { initialEntries: ["/containers"] });
    await expect.element(page.getByRole("link", { name: "web-1" })).toBeVisible();

    // Select the compose group checkbox (selects both web-1 [running] and db-1 [exited])
    const groupRow = page.getByRole("row").filter({ hasText: "demo-stack" });
    await groupRow.getByRole("checkbox").click();

    await expect.element(page.getByText("2 selected")).toBeVisible();

    // Toolbar action buttons: [Refresh, Start, Stop, Pause, Restart, Remove]
    const actionButtons = screen.container.querySelectorAll(".toolbar > div button");
    const stopButton = actionButtons[2] as HTMLElement | undefined;
    expect(stopButton).toBeDefined();

    await page.elementLocator(stopButton!).click();

    await expect
      .poll(() => ipc.callsFor("container_action"))
      .toEqual([{ cmd: "container_action", args: { id: WEB_ID, action: "stop" } }]);
  });

  it("runs a container action from the row right-click context menu", async () => {
    const ipc = setupContainerListIpc();

    await renderWithProviders(<ContainerListPage />, { initialEntries: ["/containers"] });
    await expect.element(page.getByRole("link", { name: "redis-solo" })).toBeVisible();

    const soloRow = page.getByRole("row").filter({ hasText: "redis-solo" });
    await soloRow.click({ button: "right" });

    await page.getByRole("menuitem", { name: "Restart" }).click();

    await expect
      .poll(() => ipc.callsFor("container_action"))
      .toEqual([{ cmd: "container_action", args: { id: SOLO_ID, action: "restart" } }]);
  });

  it("registers context-aware commands for refresh, group expansion, and selected actions", async () => {
    const ipc = setupContainerListIpc();

    await renderWithProviders(<ContainerListPage />, { initialEntries: ["/containers"] });
    await expect.element(page.getByRole("link", { name: "web-1" })).toBeVisible();

    const toggleBefore = getPageCommand("containers.toggle-groups");
    expect(toggleBefore.disabled).toBe(false);
    expect(toggleBefore.label).toMatch(/compose groups/);
    void toggleBefore.action();
    await expect.poll(() => findPageCommand("containers.toggle-groups")?.label).not.toBe(toggleBefore.label);
    await expect.element(page.getByRole("link", { name: "web-1" })).not.toBeInTheDocument();

    const refresh = getPageCommand("containers.refresh");
    const listCallsBefore = ipc.callsFor("list_containers").length;
    void refresh.action();
    await expect.poll(() => ipc.callsFor("list_containers").length).toBeGreaterThan(listCallsBefore);

    // Restore groups so the compose children are selectable again.
    void getPageCommand("containers.toggle-groups").action();
    await expect.element(page.getByRole("link", { name: "web-1" })).toBeVisible();

    const groupRow = page.getByRole("row").filter({ hasText: "demo-stack" });
    await groupRow.getByRole("checkbox").click();
    await expect.element(page.getByText("2 selected")).toBeVisible();

    await expect.poll(() => getPageCommand("containers.start-selected").badge).toBe("1 eligible");
    await expect.poll(() => getPageCommand("containers.stop-selected").badge).toBe("1 eligible");
    await expect.poll(() => getPageCommand("containers.restart-selected").badge).toBe("1 eligible");
    expect(getPageCommand("containers.delete-selected").badge).toBe("2 selected");

    void getPageCommand("containers.restart-selected").action();
    await expect
      .poll(() => ipc.callsFor("container_action"))
      .toEqual([{ cmd: "container_action", args: { id: WEB_ID, action: "restart" } }]);
  });

  it("confirms and removes a container via the row context menu", async () => {
    const ipc = setupContainerListIpc();

    await renderWithProviders(<ContainerListPage />, { initialEntries: ["/containers"] });
    await expect.element(page.getByRole("link", { name: "redis-solo" })).toBeVisible();

    const soloRow = page.getByRole("row").filter({ hasText: "redis-solo" });
    await soloRow.click({ button: "right" });
    await page.getByRole("menuitem", { name: "Remove" }).click();

    await expect.element(page.getByRole("dialog").filter({ hasText: "Remove container?" })).toBeVisible();
    await page.getByRole("dialog").getByRole("button", { name: "Remove", exact: true }).click();

    await expect
      .poll(() => ipc.callsFor("container_action"))
      .toEqual([{ cmd: "container_action", args: { id: SOLO_ID, action: "remove" } }]);
  });
});
