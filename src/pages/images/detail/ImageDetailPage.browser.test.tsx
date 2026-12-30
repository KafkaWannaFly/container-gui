import { clearMocks } from "@tauri-apps/api/mocks";
import { Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "vitest-browser-react";
import { page } from "vitest/browser";
import { findPageCommand, getPageCommand } from "../../../test/commands";
import { makeImage } from "../../../test/fixtures/docker";
import { setupIpcMock } from "../../../test/ipc";
import { renderWithProviders } from "../../../test/render";
import { resetCommandPaletteStore } from "../../../test/stores";
import ImageDetailPage from "./ImageDetailPage";

const IMAGE_ID = "sha256:1111111111111111111111111111111111111111111111111111111111111111";

describe("ImageDetailPage commands", () => {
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

  it("registers delete, copy, and tab commands with current tab context", async () => {
    const ipc = setupIpcMock({
      inspect_image: {
        Id: IMAGE_ID,
        RepoTags: ["nginx:1.27"],
        Created: "2026-12-25T10:00:00Z",
        Size: 42,
        Config: { Env: [], Labels: {}, Cmd: [], Entrypoint: [] },
      },
      list_images: [makeImage({ id: IMAGE_ID, repoTags: ["nginx:1.27"] })],
      list_containers: [],
      image_history: [],
      remove_image: () => undefined,
    });

    await renderWithProviders(
      <Routes>
        <Route path="/images/:id" element={<ImageDetailPage />} />
      </Routes>,
      { initialEntries: [`/images/${encodeURIComponent(IMAGE_ID)}`] },
    );

    await expect.poll(() => findPageCommand("image.delete")?.disabled).toBe(false);
    expect(getPageCommand("image.copy-id").disabled).toBe(false);
    expect(getPageCommand("image.copy-reference").disabled).toBe(false);
    expect(getPageCommand("image.tab.overview").badge).toBe("current");

    void getPageCommand("image.tab.build").action();
    await expect.poll(() => getPageCommand("image.tab.build").badge).toBe("current");
    expect(getPageCommand("image.tab.overview").badge).toBeUndefined();
    await expect.poll(() => findPageCommand("image.build.copy")?.disabled).toBe(true);
    expect(getPageCommand("image.build.view-dockerfile").badge).toBe("current");

    void getPageCommand("image.delete").action();
    const dialog = page.getByRole("dialog").filter({ hasText: "Delete image?" });
    await expect.element(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Delete", exact: true }).click();
    await expect
      .poll(() => ipc.callsFor("remove_image"))
      .toEqual([{ cmd: "remove_image", args: { id: IMAGE_ID, force: true } }]);
  });
});
