import { clearMocks } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "vitest-browser-react";
import { page } from "vitest/browser";
import { findPageCommand, getPageCommand } from "../../test/commands";
import { makeContainer, makeImage, makePruneImagesResult } from "../../test/fixtures/docker";
import { setupIpcMock } from "../../test/ipc";
import { renderWithProviders } from "../../test/render";
import { resetCommandPaletteStore } from "../../test/stores";
import type { ContainerSummary, ImageItem, PruneImagesResult } from "../../types/docker";
import ImageListPage from "./ImageListPage";

const NGINX_ID = "sha256:1111111111111111111111111111111111111111111111111111111111111111";
const REDIS_ID = "sha256:2222222222222222222222222222222222222222222222222222222222222222";
const ALPINE_ID = "sha256:3333333333333333333333333333333333333333333333333333333333333333";

function makeSampleImages(): ImageItem[] {
  return [
    makeImage({
      id: NGINX_ID,
      repoTags: ["nginx:1.27"],
      size: 45_000_000,
    }),
    makeImage({
      id: REDIS_ID,
      repoTags: ["redis:7"],
      size: 30_000_000,
    }),
    makeImage({
      id: ALPINE_ID,
      repoTags: ["alpine:3.20"],
      size: 8_000_000,
    }),
  ];
}

function makeSampleContainers(): ContainerSummary[] {
  return [
    makeContainer({
      id: "aaaa1111",
      names: ["web"],
      image: "nginx:1.27",
      imageId: NGINX_ID,
      state: "running",
      composeProject: null,
    }),
  ];
}

function setupImageListIpc(
  images: ImageItem[] = makeSampleImages(),
  containers: ContainerSummary[] = makeSampleContainers(),
  pruneResult: PruneImagesResult = makePruneImagesResult({ removed: 2, errors: [] }),
) {
  let currentImages = [...images];
  return setupIpcMock({
    list_images: () => currentImages,
    list_containers: () => containers,
    remove_image: (args) => {
      const ref = String(args.id);
      currentImages = currentImages.filter((img) => img.id !== ref && !img.repoTags.includes(ref));
      return Promise.resolve();
    },
    prune_images: () => {
      currentImages = currentImages.filter((img) => img.id === NGINX_ID);
      return Promise.resolve(pruneResult);
    },
  });
}

describe("ImageListPage", () => {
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

  it("renders images, metrics, and empty state", async () => {
    setupImageListIpc();

    await renderWithProviders(<ImageListPage />, { initialEntries: ["/images"] });

    await expect.element(page.getByRole("link", { name: "nginx:1.27" })).toBeVisible();
    await expect.element(page.getByRole("link", { name: "redis:7" })).toBeVisible();
    await expect.element(page.getByRole("link", { name: "alpine:3.20" })).toBeVisible();
    await expect.element(page.getByText("of 3")).toBeVisible();
  });

  it("renders empty state when no images exist", async () => {
    setupImageListIpc([], []);

    await renderWithProviders(<ImageListPage />, { initialEntries: ["/images"] });

    await expect.element(page.getByText("No images")).toBeVisible();
  });

  it("filters images by search query and usage status", async () => {
    setupImageListIpc();

    await renderWithProviders(<ImageListPage />, { initialEntries: ["/images"] });
    await expect.element(page.getByRole("link", { name: "nginx:1.27" })).toBeVisible();

    // Search filter
    const searchInput = page.getByPlaceholder("Search repository or tag");
    await searchInput.fill("redis");
    await expect.element(page.getByRole("link", { name: "redis:7" })).toBeVisible();
    await expect.element(page.getByRole("link", { name: "nginx:1.27" })).not.toBeInTheDocument();
    await expect.element(page.getByRole("link", { name: "alpine:3.20" })).not.toBeInTheDocument();

    // Clear search and filter by "In use"
    await searchInput.fill("");
    await page.getByRole("combobox").click();
    await page.getByTitle("In use", { exact: true }).click();

    await expect.element(page.getByRole("link", { name: "nginx:1.27" })).toBeVisible();
    await expect.element(page.getByRole("link", { name: "redis:7" })).not.toBeInTheDocument();

    // Filter by "Not in use"
    await page.getByRole("combobox").click();
    await page.getByTitle("Not in use", { exact: true }).click();

    await expect.element(page.getByRole("link", { name: "redis:7" })).toBeVisible();
    await expect.element(page.getByRole("link", { name: "alpine:3.20" })).toBeVisible();
    await expect.element(page.getByRole("link", { name: "nginx:1.27" })).not.toBeInTheDocument();
  });

  it("deletes selected images after Popconfirm confirmation", async () => {
    const ipc = setupImageListIpc();

    await renderWithProviders(<ImageListPage />, { initialEntries: ["/images"] });
    await expect.element(page.getByRole("link", { name: "redis:7" })).toBeVisible();

    const deleteButton = page.getByRole("button", { name: /delete/i });
    await expect.element(deleteButton).toBeDisabled();

    // Select redis:7 and alpine:3.20
    await page.getByRole("row").filter({ hasText: "redis:7" }).getByRole("checkbox").click();
    await page.getByRole("row").filter({ hasText: "alpine:3.20" }).getByRole("checkbox").click();

    await expect.element(page.getByText("2 selected")).toBeVisible();
    await expect.element(deleteButton).toBeEnabled();

    await deleteButton.click();
    await expect.element(page.getByText("Delete 2 image(s)?")).toBeVisible();
    await page.getByRole("tooltip").getByRole("button", { name: "Delete" }).click();

    await expect.poll(() => ipc.callsFor("remove_image")).toHaveLength(2);
    expect(ipc.callsFor("remove_image")).toEqual(
      expect.arrayContaining([
        { cmd: "remove_image", args: { id: "redis:7", force: true } },
        { cmd: "remove_image", args: { id: "alpine:3.20", force: true } },
      ]),
    );
    await expect.element(page.getByText("Deleted 2 image(s)")).toBeVisible();
    await expect.element(page.getByRole("link", { name: "redis:7" })).not.toBeInTheDocument();
    await expect.element(page.getByRole("link", { name: "nginx:1.27" })).toBeVisible();
  });

  it("prunes unused images after confirmation and reports success", async () => {
    const ipc = setupImageListIpc(
      makeSampleImages(),
      makeSampleContainers(),
      makePruneImagesResult({ removed: 2, errors: [] }),
    );

    await renderWithProviders(<ImageListPage />, { initialEntries: ["/images"] });
    await expect.element(page.getByRole("link", { name: "redis:7" })).toBeVisible();

    await page.getByRole("button", { name: /prune unused/i }).click();
    await expect.element(page.getByText("Prune 2 unused image(s)?")).toBeVisible();
    await page.getByRole("tooltip").getByRole("button", { name: "Prune" }).click();

    await expect.poll(() => ipc.callsFor("prune_images")).toHaveLength(1);
    await expect.element(page.getByText("Pruned 2 image(s)")).toBeVisible();
    await expect.element(page.getByRole("link", { name: "redis:7" })).not.toBeInTheDocument();
    await expect.element(page.getByRole("link", { name: "nginx:1.27" })).toBeVisible();
  });

  it("shows a warning when prune_images returns partial errors", async () => {
    setupImageListIpc(
      makeSampleImages(),
      makeSampleContainers(),
      makePruneImagesResult({ removed: 1, errors: ["image in use by stopped container"] }),
    );

    await renderWithProviders(<ImageListPage />, { initialEntries: ["/images"] });
    await expect.element(page.getByRole("link", { name: "redis:7" })).toBeVisible();

    await page.getByRole("button", { name: /prune unused/i }).click();
    await page.getByRole("tooltip").getByRole("button", { name: "Prune" }).click();

    await expect
      .element(
        page.getByText(/Pruned 1 image\(s\); 1 could not be removed: image in use by stopped container/),
      )
      .toBeVisible();
  });

  it("registers context-aware commands for pull, prune, and group expansion", async () => {
    // Two tags in the same repository create a group for the expand/collapse command.
    const images = [
      makeImage({ id: NGINX_ID, repoTags: ["nginx:1.27"], size: 45_000_000 }),
      makeImage({ id: REDIS_ID, repoTags: ["nginx:1.26"], size: 30_000_000 }),
      makeImage({ id: ALPINE_ID, repoTags: ["alpine:3.20"], size: 8_000_000 }),
    ];
    const ipc = setupImageListIpc(images);

    await renderWithProviders(<ImageListPage />, { initialEntries: ["/images"] });
    await expect.element(page.getByRole("link", { name: "nginx:1.27" })).toBeVisible();

    const toggleBefore = getPageCommand("images.toggle-groups");
    expect(toggleBefore.disabled).toBe(false);
    void toggleBefore.action();
    await expect.poll(() => findPageCommand("images.toggle-groups")?.label).not.toBe(toggleBefore.label);
    void getPageCommand("images.toggle-groups").action();
    await expect.element(page.getByRole("link", { name: "nginx:1.27" })).toBeVisible();

    void getPageCommand("images.pull").action();
    const pullDialog = page.getByRole("dialog").filter({ hasText: "Image reference" });
    await expect.element(pullDialog).toBeVisible();
    await pullDialog.getByRole("button", { name: "Close", exact: true }).filter({ hasText: "Close" }).click();
    await expect.element(pullDialog).not.toBeInTheDocument();

    const prune = getPageCommand("images.prune-unused");
    expect(prune.disabled).toBe(false);
    expect(prune.badge).toBe("2 unused");
    void prune.action();
    const pruneDialog = page.getByRole("dialog").filter({ hasText: "Prune 2 unused image(s)?" });
    await expect.element(pruneDialog).toBeVisible();
    await page.getByRole("button", { name: "Prune", exact: true }).click();
    await expect.poll(() => ipc.callsFor("prune_images")).toHaveLength(1);
    await expect.element(page.getByText("Pruned 2 image(s)")).toBeVisible();
  });

  it("opens PullImageModal from toolbar and TagImageModal from row actions", async () => {
    setupImageListIpc();

    await renderWithProviders(<ImageListPage />, { initialEntries: ["/images"] });
    await expect.element(page.getByRole("link", { name: "nginx:1.27" })).toBeVisible();

    // Open PullImageModal
    await page.getByRole("button", { name: /pull image/i }).click();
    const pullDialog = page.getByRole("dialog").filter({ hasText: "Image reference" });
    await expect.element(pullDialog).toBeVisible();
    await pullDialog.getByRole("button", { name: "Close", exact: true }).filter({ hasText: "Close" }).click();
    await expect.element(pullDialog).not.toBeInTheDocument();

    // Open TagImageModal via row Actions menu
    const nginxRow = page.getByRole("row").filter({ hasText: "nginx:1.27" });
    await nginxRow.getByRole("button", { name: "Actions" }).click();
    await page.getByRole("menuitem", { name: "Tag image" }).click();

    const tagDialog = page.getByRole("dialog").filter({ hasText: "Tag image" });
    await expect.element(tagDialog).toBeVisible();
    await expect.element(page.getByLabelText("Repository")).toHaveValue("nginx");
  });
});
