import { clearMocks } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "vitest-browser-react";
import { page } from "vitest/browser";
import { queryKeys } from "../../../lib/queryClient";
import { setupIpcMock } from "../../../test/ipc";
import { renderWithProviders } from "../../../test/render";
import TagImageModal from "./TagImageModal";

describe("TagImageModal", () => {
  beforeEach(() => {
    clearMocks();
  });

  afterEach(async () => {
    await cleanup();
    clearMocks();
    vi.restoreAllMocks();
  });

  it("stays closed when image is null and pre-fills repository and default tag when opened", async () => {
    setupIpcMock({});
    const onClose = vi.fn<() => void>();

    const screen = await renderWithProviders(<TagImageModal image={null} onClose={onClose} />, {
      withRouter: false,
    });

    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();

    await screen.rerender(
      <TagImageModal image={{ id: "sha256:abcdef0123456789", repo: "nginx" }} onClose={onClose} />,
    );

    await expect.element(page.getByRole("dialog", { name: "Tag image" })).toBeVisible();
    await expect.element(page.getByLabelText("Repository")).toHaveValue("nginx");
    await expect.element(page.getByLabelText("Tag")).toHaveValue("latest");
  });

  it("validates required repository and tag fields before calling tag_image", async () => {
    const ipc = setupIpcMock({
      tag_image: () => Promise.resolve(),
    });
    const onClose = vi.fn<() => void>();

    await renderWithProviders(
      <TagImageModal image={{ id: "sha256:abcdef0123456789", repo: "nginx" }} onClose={onClose} />,
      { withRouter: false },
    );

    await page.getByLabelText("Repository").fill("");
    await page.getByLabelText("Tag").fill("");
    await page.getByRole("button", { name: "Tag", exact: true }).click();

    await expect.element(page.getByText("Repository is required")).toBeVisible();
    await expect.element(page.getByText("Tag is required")).toBeVisible();
    expect(ipc.callsFor("tag_image")).toHaveLength(0);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("submits tag_image with id, repo, and tag, invalidates images, and closes", async () => {
    const ipc = setupIpcMock({
      tag_image: () => Promise.resolve(),
    });
    const onClose = vi.fn<() => void>();

    const { queryClient } = await renderWithProviders(
      <TagImageModal image={{ id: "sha256:abcdef0123456789", repo: "nginx" }} onClose={onClose} />,
      { withRouter: false },
    );
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    await page.getByLabelText("Repository").fill("ghcr.io/acme/web");
    await page.getByLabelText("Tag").fill("2.4.1");
    await page.getByRole("button", { name: "Tag", exact: true }).click();

    await expect.element(page.getByText("Image tagged")).toBeVisible();
    expect(ipc.callsFor("tag_image")).toEqual([
      {
        cmd: "tag_image",
        args: {
          id: "sha256:abcdef0123456789",
          repo: "ghcr.io/acme/web",
          tag: "2.4.1",
        },
      },
    ]);
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.images() });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("displays an error message and stays open when tag_image fails", async () => {
    setupIpcMock({
      tag_image: () => Promise.reject({ kind: "Engine", message: "invalid reference format" }),
    });
    const onClose = vi.fn<() => void>();

    await renderWithProviders(
      <TagImageModal image={{ id: "sha256:abcdef0123456789", repo: "nginx" }} onClose={onClose} />,
      { withRouter: false },
    );

    await page.getByLabelText("Tag").fill("bad tag!!");
    await page.getByRole("button", { name: "Tag", exact: true }).click();

    await expect.element(page.getByText("invalid reference format")).toBeVisible();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("calls onClose without invoking tag_image when Cancel is clicked", async () => {
    const ipc = setupIpcMock({
      tag_image: () => Promise.resolve(),
    });
    const onClose = vi.fn<() => void>();

    await renderWithProviders(
      <TagImageModal image={{ id: "sha256:abcdef0123456789", repo: "nginx" }} onClose={onClose} />,
      { withRouter: false },
    );

    await page.getByRole("button", { name: "Cancel" }).click();

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(ipc.callsFor("tag_image")).toHaveLength(0);
  });
});
