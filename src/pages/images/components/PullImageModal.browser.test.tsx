import type { Channel } from "@tauri-apps/api/core";
import { clearMocks } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";
import { queryKeys } from "../../../lib/queryClient";
import { makeImagePullProgress } from "../../../test/fixtures/docker";
import { setupIpcMock } from "../../../test/ipc";
import { renderWithProviders } from "../../../test/render";
import type { ImagePullProgress } from "../../../types/docker";
import PullImageModal from "./PullImageModal";

function createDeferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("PullImageModal", () => {
  beforeEach(() => {
    clearMocks();
  });

  afterEach(async () => {
    await cleanup();
    clearMocks();
    vi.restoreAllMocks();
  });

  it("validates empty or whitespace-only image references and does not start a pull", async () => {
    const ipc = setupIpcMock({
      pull_image: () => Promise.resolve(),
    });
    const onClose = vi.fn<() => void>();

    await renderWithProviders(<PullImageModal open onClose={onClose} />, { withRouter: false });

    const input = page.getByPlaceholder("redis:alpine");
    await expect.element(input).toHaveValue("nginx:latest");
    await expect.element(page.getByText("Progress appears here once the pull starts.")).toBeVisible();

    await input.fill("   ");
    await page.getByRole("button", { name: /pull/i }).click();

    expect(ipc.callsFor("pull_image")).toHaveLength(0);
    await expect.element(page.getByText("Progress appears here once the pull starts.")).toBeVisible();
  });

  it("streams per-layer progress, updates completion counts, and invalidates queries on completion", async () => {
    const deferred = createDeferred();
    let activeChannel: Channel<ImagePullProgress> | null = null;

    const ipc = setupIpcMock({
      pull_image: (args) => {
        activeChannel = args.onProgress as Channel<ImagePullProgress>;
        return deferred.promise;
      },
    });
    const onClose = vi.fn<() => void>();

    const { queryClient } = await renderWithProviders(<PullImageModal open onClose={onClose} />, {
      withRouter: false,
    });
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    const input = page.getByPlaceholder("redis:alpine");
    await input.fill("  redis:7-alpine  ");
    await page.getByRole("button", { name: /pull/i }).click();

    expect(ipc.callsFor("pull_image")).toHaveLength(1);
    expect(ipc.callsFor("pull_image")[0]?.args.imageName).toBe("redis:7-alpine");

    // Input and footer Close button are disabled while pulling.
    const footerCloseButton = page.getByRole("button", { name: "Close", exact: true }).filter({
      hasText: "Close",
    });
    await expect.element(input).toBeDisabled();
    await expect.element(footerCloseButton).toBeDisabled();

    // Emit progress for two layers via the real Tauri Channel.
    expect(activeChannel).not.toBeNull();
    activeChannel!.onmessage(
      makeImagePullProgress({
        id: "b2c3d4e5f6a1",
        status: "Downloading",
        currentBytes: 5_242_880,
        totalBytes: 10_485_760,
        percent: 50,
      }),
    );
    activeChannel!.onmessage(
      makeImagePullProgress({
        id: "a1b2c3d4e5f6",
        status: "Pull complete",
        currentBytes: 2_097_152,
        totalBytes: 2_097_152,
        percent: 100,
      }),
    );

    await expect.element(page.getByText("Layers · 1/2 complete")).toBeVisible();
    await expect.element(page.getByText("a1b2c3d4e5f6")).toBeVisible();
    await expect.element(page.getByText("b2c3d4e5f6a1")).toBeVisible();
    await expect.element(page.getByText(/Downloading · 5\.0 MB \/ 10\.0 MB · 50%/)).toBeVisible();
    await expect.element(page.getByText(/Pull complete · 2\.0 MB \/ 2\.0 MB · 100%/)).toBeVisible();

    // Finish second layer and resolve the pull command.
    activeChannel!.onmessage(
      makeImagePullProgress({
        id: "b2c3d4e5f6a1",
        status: "Pull complete",
        currentBytes: 10_485_760,
        totalBytes: 10_485_760,
        percent: 100,
      }),
    );
    deferred.resolve();

    await expect.element(page.getByText("Layers · 2/2 complete")).toBeVisible();
    await expect.element(page.getByText("Pulled redis:7-alpine")).toBeVisible();
    await expect.element(input).toBeEnabled();
    await expect.element(footerCloseButton).toBeEnabled();

    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.images() });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.system() });
  });

  it("starts pulling when pressing Enter in the image reference input", async () => {
    const deferred = createDeferred();
    const ipc = setupIpcMock({
      pull_image: () => deferred.promise,
    });

    await renderWithProviders(<PullImageModal open onClose={vi.fn<() => void>()} />, { withRouter: false });

    const input = page.getByPlaceholder("redis:alpine");
    await input.fill("alpine:3.20");
    await userEvent.keyboard("{Enter}");

    expect(ipc.callsFor("pull_image")).toHaveLength(1);
    expect(ipc.callsFor("pull_image")[0]?.args.imageName).toBe("alpine:3.20");

    deferred.resolve();
    await expect.element(page.getByText("Pulled alpine:3.20")).toBeVisible();
  });

  it("cancels an in-flight pull and invokes cancel_pull when closed via the modal X button", async () => {
    const deferred = createDeferred();
    const ipc = setupIpcMock({
      pull_image: () => deferred.promise,
      cancel_pull: () => Promise.resolve(),
    });
    const onClose = vi.fn<() => void>();

    await renderWithProviders(<PullImageModal open onClose={onClose} />, { withRouter: false });

    await page.getByPlaceholder("redis:alpine").fill("postgres:16");
    await page.getByRole("button", { name: /pull/i }).click();
    expect(ipc.callsFor("pull_image")).toHaveLength(1);

    // Header X button triggers Modal's onCancel -> close() -> stop() -> cancel_pull + onClose().
    await page.getByRole("button", { name: "Close" }).first().click();

    expect(ipc.callsFor("cancel_pull")).toHaveLength(1);
    expect(ipc.callsFor("cancel_pull")[0]?.args).toEqual({ imageName: "postgres:16" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("shows an error state instead of a success toast when pull_image rejects", async () => {
    setupIpcMock({
      pull_image: () => Promise.reject(new Error("manifest unknown")),
    });

    await renderWithProviders(<PullImageModal open onClose={vi.fn<() => void>()} />, { withRouter: false });

    await page.getByPlaceholder("redis:alpine").fill("nonexistent/image:bad");
    await page.getByRole("button", { name: /pull/i }).click();

    await expect.element(page.getByText(/manifest unknown/i), { timeout: 1000 }).toBeVisible();
    await expect
      .element(page.getByText("Pulled nonexistent/image:bad"), { timeout: 500 })
      .not.toBeInTheDocument();
  });
});
