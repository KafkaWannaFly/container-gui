import { clearMocks } from "@tauri-apps/api/mocks";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";
import { usePageCommands } from "../hooks/usePageCommands";
import { type PaletteCommand, useCommandPaletteStore } from "../stores/commandPaletteStore";
import { makeContainer, makeImage, makePruneImagesResult, makeVolume } from "../test/fixtures/docker";
import { setupIpcMock } from "../test/ipc";
import { renderWithProviders } from "../test/render";
import { resetCommandPaletteStore } from "../test/stores";
import CommandPalette from "./CommandPalette";

function makePageCmd(overrides: Partial<PaletteCommand> & { id: string; label: string }): PaletteCommand {
  return {
    group: "Page",
    icon: null,
    action: vi.fn<() => void>(),
    ...overrides,
  };
}

function PageCommandsHost({ onPing }: { onPing: (count: number) => void }) {
  const [count, setCount] = useState(1);
  usePageCommands([
    {
      id: "page.ping",
      group: "Selection",
      label: "Ping selected",
      badge: `#${count}`,
      icon: null,
      action: () => {
        onPing(count);
      },
    },
  ]);
  return (
    <button type="button" onClick={() => setCount((c) => c + 1)}>
      Increment
    </button>
  );
}

function PageCommandsHarness({ showHost, onPing }: { showHost: boolean; onPing: (count: number) => void }) {
  return (
    <>
      {showHost ? <PageCommandsHost onPing={onPing} /> : null}
      <CommandPalette />
    </>
  );
}

function MultiSourceCommandsHost({ label, onRun }: { label: string; onRun: () => void }) {
  usePageCommands([
    {
      id: "source.alpha",
      group: "Alpha",
      label: "Alpha action",
      icon: null,
      action: () => {},
    },
  ]);
  usePageCommands([
    {
      id: "source.beta",
      group: "Beta",
      label,
      icon: null,
      action: onRun,
    },
  ]);
  return null;
}

describe("CommandPalette", () => {
  beforeEach(() => {
    resetCommandPaletteStore();
    setupIpcMock(() => undefined);
  });

  afterEach(async () => {
    await cleanup();
    clearMocks();
    resetCommandPaletteStore();
    vi.restoreAllMocks();
  });

  describe("open, close, and F1 hotkey", () => {
    it("is closed by default, opens via store and F1, closes via Escape and F1, and resets query on reopen", async () => {
      const screen = await renderWithProviders(<CommandPalette />);
      const searchInput = screen.getByPlaceholder("Type a command or search…");

      await expect.element(searchInput).not.toBeInTheDocument();

      // Open via F1
      await userEvent.keyboard("{F1}");
      await expect.element(searchInput).toBeVisible();
      await expect.element(screen.getByText("Navigation")).toBeVisible();
      await expect.element(screen.getByText("Containers")).toBeVisible();
      await expect.element(screen.getByText("Prune")).toBeVisible();

      // Type a query, then close via F1
      await userEvent.fill(searchInput, "images");
      await expect.element(searchInput).toHaveValue("images");
      await userEvent.keyboard("{F1}");
      await expect.element(searchInput).not.toBeInTheDocument();

      // Reopen via store: query and activeIndex reset
      useCommandPaletteStore.getState().openPalette();
      await expect.element(searchInput).toBeVisible();
      await expect.element(searchInput).toHaveValue("");

      // Close via Escape
      await userEvent.keyboard("{Escape}");
      await expect.element(searchInput).not.toBeInTheDocument();
      expect(useCommandPaletteStore.getState().open).toBe(false);
    });
  });

  describe("filtering by query", () => {
    it("filters by label, multi-term group + keywords, badge, and shows empty state", async () => {
      const badgeCmd = makePageCmd({
        id: "page.deploy",
        group: "Cluster",
        label: "Rollout restart",
        badge: "3 selected",
      });
      useCommandPaletteStore.getState().setPageCommands([badgeCmd]);
      useCommandPaletteStore.getState().openPalette();

      const screen = await renderWithProviders(<CommandPalette />);
      const searchInput = screen.getByPlaceholder("Type a command or search…");
      await expect.element(searchInput).toBeVisible();

      // Match by keyword ("k8s")
      await userEvent.fill(searchInput, "k8s");
      await expect.element(screen.getByRole("button", { name: "Go to Kubernetes" })).toBeVisible();
      await expect.element(screen.getByRole("button", { name: "Go to Containers" })).not.toBeInTheDocument();

      // Multi-term match across group ("navigation") + keyword ("storage")
      await userEvent.fill(searchInput, "nav storage");
      await expect.element(screen.getByRole("button", { name: "Go to Volumes" })).toBeVisible();
      await expect.element(screen.getByRole("button", { name: "Go to Kubernetes" })).not.toBeInTheDocument();

      // Match by badge text
      await userEvent.fill(searchInput, "3 selected");
      await expect.element(screen.getByRole("button", { name: /Rollout restart/i })).toBeVisible();

      // No matching commands
      await userEvent.fill(searchInput, "definitely-no-match-xyz");
      await expect.element(screen.getByText("No matching commands")).toBeVisible();
    });
  });

  describe("keyboard navigation and Enter execution", () => {
    it("skips disabled items on ArrowDown/ArrowUp, wraps around, and runs the active item on Enter", async () => {
      const disabledFirst = vi.fn<() => void>();
      const firstEnabled = vi.fn<() => void>();
      const disabledMiddle = vi.fn<() => void>();
      const secondEnabled = vi.fn<() => void>();

      useCommandPaletteStore.getState().setPageCommands([
        makePageCmd({
          id: "test.disabled-1",
          group: "Custom",
          label: "Alpha Disabled",
          keywords: "navtest",
          disabled: true,
          action: disabledFirst,
        }),
        makePageCmd({
          id: "test.enabled-1",
          group: "Custom",
          label: "Beta Enabled",
          keywords: "navtest",
          action: firstEnabled,
        }),
        makePageCmd({
          id: "test.disabled-2",
          group: "Custom",
          label: "Gamma Disabled",
          keywords: "navtest",
          disabled: true,
          action: disabledMiddle,
        }),
        makePageCmd({
          id: "test.enabled-2",
          group: "Custom",
          label: "Delta Enabled",
          keywords: "navtest",
          action: secondEnabled,
        }),
      ]);
      useCommandPaletteStore.getState().openPalette();

      const screen = await renderWithProviders(<CommandPalette />);
      const searchInput = screen.getByPlaceholder("Type a command or search…");
      await userEvent.fill(searchInput, "navtest");

      const betaBtn = screen.getByRole("button", { name: "Beta Enabled" });
      const deltaBtn = screen.getByRole("button", { name: "Delta Enabled" });
      const alphaBtn = screen.getByRole("button", { name: "Alpha Disabled" });
      const gammaBtn = screen.getByRole("button", { name: "Gamma Disabled" });

      await expect.element(alphaBtn).toBeDisabled();
      await expect.element(gammaBtn).toBeDisabled();
      // Initial safeActiveIndex skips disabled index 0 and highlights Beta Enabled
      await expect.element(betaBtn).toHaveClass("active");
      await expect.element(deltaBtn).not.toHaveClass("active");

      // ArrowDown skips Gamma Disabled -> Delta Enabled
      await userEvent.keyboard("{ArrowDown}");
      await expect.element(deltaBtn).toHaveClass("active");
      await expect.element(betaBtn).not.toHaveClass("active");

      // ArrowDown wraps back to Beta Enabled
      await userEvent.keyboard("{ArrowDown}");
      await expect.element(betaBtn).toHaveClass("active");

      // ArrowUp wraps to Delta Enabled
      await userEvent.keyboard("{ArrowUp}");
      await expect.element(deltaBtn).toHaveClass("active");

      // Enter executes Delta Enabled and closes the palette
      await userEvent.keyboard("{Enter}");
      expect(secondEnabled).toHaveBeenCalledTimes(1);
      expect(firstEnabled).not.toHaveBeenCalled();
      expect(disabledFirst).not.toHaveBeenCalled();
      expect(disabledMiddle).not.toHaveBeenCalled();
      await expect.element(searchInput).not.toBeInTheDocument();
    });

    it("handles ArrowDown, ArrowUp, and Enter safely on an empty list", async () => {
      useCommandPaletteStore.getState().openPalette();
      const screen = await renderWithProviders(<CommandPalette />);
      const searchInput = screen.getByPlaceholder("Type a command or search…");

      await userEvent.fill(searchInput, "zzz-nothing-matches");
      await expect.element(screen.getByText("No matching commands")).toBeVisible();

      await userEvent.keyboard("{ArrowDown}{ArrowUp}{Enter}");
      await expect.element(searchInput).toBeVisible();
      await expect.element(screen.getByText("No matching commands")).toBeVisible();
    });

    it("handles ArrowDown, ArrowUp, and Enter safely when all matching commands are disabled", async () => {
      const actionA = vi.fn<() => void>();
      const actionB = vi.fn<() => void>();
      useCommandPaletteStore.getState().setPageCommands([
        makePageCmd({
          id: "only-disabled-1",
          label: "Locked Action One",
          keywords: "alllocked",
          disabled: true,
          action: actionA,
        }),
        makePageCmd({
          id: "only-disabled-2",
          label: "Locked Action Two",
          keywords: "alllocked",
          disabled: true,
          action: actionB,
        }),
      ]);
      useCommandPaletteStore.getState().openPalette();

      const screen = await renderWithProviders(<CommandPalette />);
      const searchInput = screen.getByPlaceholder("Type a command or search…");
      await userEvent.fill(searchInput, "alllocked");

      const btnOne = screen.getByRole("button", { name: "Locked Action One" });
      const btnTwo = screen.getByRole("button", { name: "Locked Action Two" });
      await expect.element(btnOne).toBeDisabled();
      await expect.element(btnTwo).toBeDisabled();
      await expect.element(btnOne).not.toHaveClass("active");
      await expect.element(btnTwo).not.toHaveClass("active");

      await userEvent.keyboard("{ArrowDown}{ArrowUp}{Enter}");
      expect(actionA).not.toHaveBeenCalled();
      expect(actionB).not.toHaveBeenCalled();
      await expect.element(searchInput).toBeVisible();
    });
  });

  describe("page commands via usePageCommands and error handling", () => {
    it("registers page commands while mounted, uses latest closure, and clears them on unmount", async () => {
      const recorded: number[] = [];
      const onPing = (count: number) => {
        recorded.push(count);
      };

      const screen = await renderWithProviders(<PageCommandsHarness showHost onPing={onPing} />);
      await screen.getByRole("button", { name: "Increment" }).click();

      useCommandPaletteStore.getState().openPalette();
      const pingBtn = screen.getByRole("button", { name: /Ping selected/i });
      await expect.element(pingBtn).toBeVisible();
      await expect.element(screen.getByText("#2")).toBeVisible();

      await pingBtn.click();
      expect(recorded).toEqual([2]);

      // Unmount HostPage -> page commands are cleared
      await screen.rerender(<PageCommandsHarness showHost={false} onPing={onPing} />);
      useCommandPaletteStore.getState().openPalette();
      await expect.element(screen.getByPlaceholder("Type a command or search…")).toBeVisible();
      await expect.element(screen.getByRole("button", { name: /Ping selected/i })).not.toBeInTheDocument();
    });

    it("merges commands from sibling sources and refreshes context-aware labels", async () => {
      const onRun = vi.fn<() => void>();
      const screen = await renderWithProviders(
        <>
          <MultiSourceCommandsHost label="First label" onRun={onRun} />
          <CommandPalette />
        </>,
      );
      useCommandPaletteStore.getState().openPalette();

      await expect.element(screen.getByRole("button", { name: "Alpha action" })).toBeVisible();
      const beta = screen.getByRole("button", { name: "First label" });
      await expect.element(beta).toBeVisible();

      await screen.rerender(
        <>
          <MultiSourceCommandsHost label="Second label" onRun={onRun} />
          <CommandPalette />
        </>,
      );
      await expect.element(screen.getByRole("button", { name: "Second label" })).toBeVisible();
      await expect.element(screen.getByRole("button", { name: "First label" })).not.toBeInTheDocument();
      await expect.element(screen.getByRole("button", { name: "Alpha action" })).toBeVisible();

      await screen.getByRole("button", { name: "Second label" }).click();
      expect(onRun).toHaveBeenCalledTimes(1);
    });

    it("shows an error toast when a command action rejects", async () => {
      useCommandPaletteStore.getState().setPageCommands([
        makePageCmd({
          id: "page.fail",
          label: "Failing action",
          action: () => Promise.reject(new Error("Daemon rejected request")),
        }),
      ]);
      useCommandPaletteStore.getState().openPalette();

      const screen = await renderWithProviders(<CommandPalette />);
      await screen.getByRole("button", { name: "Failing action" }).click();

      await expect.element(page.getByText("Daemon rejected request")).toBeVisible();
    });
  });

  describe("navigation commands", () => {
    it("navigates to the selected route and closes the palette", async () => {
      const screen = await renderWithProviders(<CommandPalette />, {
        initialEntries: ["/containers"],
        locationProbe: true,
      });

      const navigateViaPalette = async (label: string, expectedPath: string) => {
        useCommandPaletteStore.getState().openPalette();
        await screen.getByRole("button", { name: label }).click();
        await expect.element(screen.getByTestId("test-location")).toHaveTextContent(expectedPath);
        expect(useCommandPaletteStore.getState().open).toBe(false);
      };

      await navigateViaPalette("Go to Images", "/images");
      await navigateViaPalette("Go to Volumes", "/volumes");
      await navigateViaPalette("Go to Kubernetes", "/kubernetes");
      await navigateViaPalette("Go to Settings", "/settings");
      await navigateViaPalette("Go to Containers", "/containers");
    });
  });

  describe("container bulk commands", () => {
    it("starts stopped and unpauses paused containers, skipping already running ones", async () => {
      const containers = [
        makeContainer({ id: "c-run", state: "running" }),
        makeContainer({ id: "c-exit", state: "exited" }),
        makeContainer({ id: "c-pause", state: "paused" }),
      ];
      const ipc = setupIpcMock((cmd) => {
        if (cmd === "list_containers") return containers;
        if (cmd === "container_action") return null;
        return undefined;
      });

      useCommandPaletteStore.getState().openPalette();
      const screen = await renderWithProviders(<CommandPalette />);
      await screen.getByRole("button", { name: "Start all containers" }).click();

      await expect.element(page.getByText("Started 2 container(s)")).toBeVisible();
      expect(ipc.callsFor("container_action").map((c) => c.args)).toEqual([
        { id: "c-exit", action: "start" },
        { id: "c-pause", action: "unpause" },
      ]);
    });

    it("shows info toast when all containers are already running", async () => {
      const ipc = setupIpcMock((cmd) => {
        if (cmd === "list_containers") return [makeContainer({ id: "c-run", state: "running" })];
        return undefined;
      });

      useCommandPaletteStore.getState().openPalette();
      const screen = await renderWithProviders(<CommandPalette />);
      await screen.getByRole("button", { name: "Start all containers" }).click();

      await expect.element(page.getByText("All containers are already running")).toBeVisible();
      expect(ipc.callsFor("container_action")).toHaveLength(0);
    });

    it("stops running, paused, and restarting containers and pauses only running ones", async () => {
      const containers = [
        makeContainer({ id: "c-run", state: "running" }),
        makeContainer({ id: "c-pause", state: "paused" }),
        makeContainer({ id: "c-restart", state: "restarting" }),
        makeContainer({ id: "c-exit", state: "exited" }),
      ];
      const ipc = setupIpcMock((cmd) => {
        if (cmd === "list_containers") return containers;
        if (cmd === "container_action") return null;
        return undefined;
      });

      const screen = await renderWithProviders(<CommandPalette />);

      useCommandPaletteStore.getState().openPalette();
      await screen.getByRole("button", { name: "Pause all containers" }).click();
      await expect.element(page.getByText("Paused 1 container(s)")).toBeVisible();
      expect(ipc.callsFor("container_action").map((c) => c.args)).toEqual([{ id: "c-run", action: "pause" }]);

      useCommandPaletteStore.getState().openPalette();
      await screen.getByRole("button", { name: "Stop all containers" }).click();
      await expect.element(page.getByText("Stopped 3 container(s)")).toBeVisible();
      expect(
        ipc
          .callsFor("container_action")
          .slice(1)
          .map((c) => c.args),
      ).toEqual([
        { id: "c-run", action: "stop" },
        { id: "c-pause", action: "stop" },
        { id: "c-restart", action: "stop" },
      ]);
    });

    it("confirms before deleting all containers and removes them on confirm", async () => {
      const containers = [
        makeContainer({ id: "c-1", state: "running" }),
        makeContainer({ id: "c-2", state: "exited" }),
      ];
      const ipc = setupIpcMock((cmd) => {
        if (cmd === "list_containers") return containers;
        if (cmd === "container_action") return null;
        return undefined;
      });

      useCommandPaletteStore.getState().openPalette();
      const screen = await renderWithProviders(<CommandPalette />);
      await screen.getByRole("button", { name: "Delete all containers" }).click();

      await expect.element(page.getByRole("dialog", { name: "Delete all 2 container(s)?" })).toBeVisible();
      expect(ipc.callsFor("container_action")).toHaveLength(0);

      await page.getByRole("button", { name: "Delete all" }).click();
      await expect.element(page.getByText("Deleted 2 container(s)")).toBeVisible();
      expect(ipc.callsFor("container_action").map((c) => c.args)).toEqual([
        { id: "c-1", action: "remove" },
        { id: "c-2", action: "remove" },
      ]);
    });
  });

  describe("prune images and volumes", () => {
    it("confirms unused images, invokes prune_images, and shows 'Pruned N image(s)' success toast", async () => {
      const usedImage = makeImage({ id: "sha256:used111111111111", repoTags: ["app:latest"] });
      const unusedTagged = makeImage({ id: "sha256:unused2222222222", repoTags: ["old:1.0"] });
      const unusedDangling = makeImage({
        id: "sha256:dangling333333333333",
        repoTags: ["<none>:<none>"],
      });

      const ipc = setupIpcMock((cmd) => {
        if (cmd === "list_images") return [usedImage, unusedTagged, unusedDangling];
        if (cmd === "list_containers") return [makeContainer({ imageId: usedImage.id })];
        if (cmd === "prune_images") return makePruneImagesResult({ removed: 2, errors: [] });
        return undefined;
      });

      useCommandPaletteStore.getState().openPalette();
      const screen = await renderWithProviders(<CommandPalette />);
      await screen.getByRole("button", { name: "Prune unused images" }).click();

      await expect.element(page.getByRole("dialog", { name: "Prune unused images?" })).toBeVisible();
      await expect
        .element(page.getByText("2 image(s) are not used by any running or stopped container:"))
        .toBeVisible();
      await expect.element(page.getByText("old:1.0")).toBeVisible();
      await expect.element(page.getByText("dangling3333")).toBeVisible();
      await expect.element(page.getByText("app:latest")).not.toBeInTheDocument();

      await page.getByRole("button", { name: "Prune", exact: true }).click();
      await expect.element(page.getByText("Pruned 2 image(s)")).toBeVisible();
      expect(ipc.callsFor("prune_images")).toHaveLength(1);
    });

    it("shows a warning toast when prune_images reports partial errors", async () => {
      const unused = makeImage({ id: "sha256:unused4444444444", repoTags: ["stale:1.0"] });
      setupIpcMock((cmd) => {
        if (cmd === "list_images") return [unused];
        if (cmd === "list_containers") return [];
        if (cmd === "prune_images") return makePruneImagesResult();
        return undefined;
      });

      useCommandPaletteStore.getState().openPalette();
      const screen = await renderWithProviders(<CommandPalette />);
      await screen.getByRole("button", { name: "Prune unused images" }).click();
      await page.getByRole("button", { name: "Prune", exact: true }).click();

      await expect
        .element(
          page.getByText("Pruned 2 image(s); 1 could not be removed: image in use by stopped container"),
        )
        .toBeVisible();
    });

    it("shows info toast when there are no unused images to prune", async () => {
      const used = makeImage({ id: "sha256:used9999999999" });
      const ipc = setupIpcMock((cmd) => {
        if (cmd === "list_images") return [used];
        if (cmd === "list_containers") return [makeContainer({ imageId: used.id })];
        return undefined;
      });

      useCommandPaletteStore.getState().openPalette();
      const screen = await renderWithProviders(<CommandPalette />);
      await screen.getByRole("button", { name: "Prune unused images" }).click();

      await expect.element(page.getByText("No unused images to prune")).toBeVisible();
      expect(ipc.callsFor("prune_images")).toHaveLength(0);
    });

    it("confirms orphan volumes, invokes prune_volumes, and shows reclaimed bytes", async () => {
      const activeVol = makeVolume({ name: "active_vol", inUse: true });
      const orphanVol = makeVolume({ name: "orphan_vol", inUse: false, refCount: 0 });
      const ipc = setupIpcMock((cmd) => {
        if (cmd === "list_volumes") return [activeVol, orphanVol];
        if (cmd === "prune_volumes") return 2_097_152;
        return undefined;
      });

      useCommandPaletteStore.getState().openPalette();
      const screen = await renderWithProviders(<CommandPalette />);
      await screen.getByRole("button", { name: "Prune unused volumes" }).click();

      await expect.element(page.getByRole("dialog", { name: "Prune unused volumes?" })).toBeVisible();
      await expect.element(page.getByText("orphan_vol")).toBeVisible();
      await expect.element(page.getByText("active_vol")).not.toBeInTheDocument();

      await page.getByRole("button", { name: "Prune", exact: true }).click();
      await expect.element(page.getByText("Reclaimed 2.0 MB")).toBeVisible();
      expect(ipc.callsFor("prune_volumes")).toHaveLength(1);
    });
  });
});
