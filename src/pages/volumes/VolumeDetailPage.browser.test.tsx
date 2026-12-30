import { clearMocks } from "@tauri-apps/api/mocks";
import { Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "vitest-browser-react";
import { page } from "vitest/browser";
import { findPageCommand, getPageCommand } from "../../test/commands";
import { makeVolume } from "../../test/fixtures/docker";
import { setupIpcMock } from "../../test/ipc";
import { renderWithProviders } from "../../test/render";
import { resetCommandPaletteStore } from "../../test/stores";
import VolumeDetailPage from "./VolumeDetailPage";

function makeVolumeDetail(name: string, inUse: boolean) {
  return {
    name,
    driver: "local",
    mountpoint: `/var/lib/docker/volumes/${name}/_data`,
    createdAt: "2026-12-25T10:00:00Z",
    scope: "local",
    labels: {},
    options: {},
    containers: inUse
      ? [
          {
            id: "ctr-1",
            name: "web-1",
            image: "nginx:1.27",
            state: "running",
            status: "Up 2 hours",
            mounts: [{ destination: "/data", readOnly: false }],
          },
        ]
      : [],
  };
}

async function renderVolume(name: string) {
  return renderWithProviders(
    <Routes>
      <Route path="/volumes/:name" element={<VolumeDetailPage />} />
    </Routes>,
    { initialEntries: [`/volumes/${name}`], locationProbe: true },
  );
}

describe("VolumeDetailPage commands", () => {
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

  it("disables delete for an in-use volume and switches tabs contextually", async () => {
    setupIpcMock({
      volume_detail: makeVolumeDetail("data", true),
      list_volumes: [makeVolume({ name: "data", inUse: true, refCount: 1 })],
    });
    await renderVolume("data");

    await expect.poll(() => findPageCommand("volume.copy-mountpoint")?.disabled).toBe(false);
    expect(getPageCommand("volume.delete").disabled).toBe(true);
    expect(getPageCommand("volume.tab.overview").badge).toBe("current");

    void getPageCommand("volume.tab.containers").action();
    await expect.poll(() => getPageCommand("volume.tab.containers").badge).toBe("current");
    expect(getPageCommand("volume.tab.overview").badge).toBeUndefined();
  });

  it("deletes an orphan volume from its command after confirmation", async () => {
    const ipc = setupIpcMock({
      volume_detail: makeVolumeDetail("orphan", false),
      list_volumes: [makeVolume({ name: "orphan", inUse: false, refCount: 0 })],
      remove_volume: () => undefined,
    });
    const screen = await renderVolume("orphan");

    await expect.poll(() => findPageCommand("volume.delete")?.disabled).toBe(false);
    void getPageCommand("volume.delete").action();
    const dialog = page.getByRole("dialog").filter({ hasText: "Delete volume?" });
    await expect.element(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Delete", exact: true }).click();

    await expect
      .poll(() => ipc.callsFor("remove_volume"))
      .toEqual([{ cmd: "remove_volume", args: { name: "orphan", force: false } }]);
    await expect.element(screen.getByTestId("test-location")).toHaveTextContent("/volumes");
  });
});
