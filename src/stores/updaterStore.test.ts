import type { DownloadEvent, Update } from "@tauri-apps/plugin-updater";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { checkMock, relaunchMock } = vi.hoisted(() => ({
  checkMock: vi.fn<() => Promise<Update | null>>(),
  relaunchMock: vi.fn<() => Promise<void>>(),
}));

vi.mock("@tauri-apps/plugin-updater", () => ({
  check: checkMock,
}));

vi.mock("@tauri-apps/plugin-process", () => ({
  relaunch: relaunchMock,
}));

import { useUpdaterStore } from "./updaterStore";

function createFakeUpdate(
  downloadImpl: (cb?: (event: DownloadEvent) => void) => Promise<void> = async () => {},
) {
  const downloadAndInstall = vi.fn<(cb?: (event: DownloadEvent) => void) => Promise<void>>(downloadImpl);
  const update = {
    version: "1.2.3",
    downloadAndInstall,
  } as unknown as Update;
  return { update, downloadAndInstall };
}

function resetStore() {
  useUpdaterStore.setState({
    status: "idle",
    update: null,
    percent: null,
    error: null,
  });
}

describe("updaterStore", () => {
  beforeEach(() => {
    resetStore();
    checkMock.mockReset();
    relaunchMock.mockReset();
    relaunchMock.mockResolvedValue(undefined);
  });

  it("initializes idle with null update, percent, and error", () => {
    const state = useUpdaterStore.getState();
    expect(state.status).toBe("idle");
    expect(state.update).toBeNull();
    expect(state.percent).toBeNull();
    expect(state.error).toBeNull();
  });

  it("transitions to available when check() finds an update", async () => {
    const { update: fakeUpdate } = createFakeUpdate();
    let resolveCheck: ((value: Update | null) => void) | undefined;
    checkMock.mockReturnValue(
      new Promise<Update | null>((resolve) => {
        resolveCheck = resolve;
      }),
    );

    const pending = useUpdaterStore.getState().checkForUpdate();
    expect(useUpdaterStore.getState().status).toBe("checking");
    expect(useUpdaterStore.getState().error).toBeNull();

    resolveCheck?.(fakeUpdate);
    const result = await pending;

    expect(result).toBe(fakeUpdate);
    expect(useUpdaterStore.getState().status).toBe("available");
    expect(useUpdaterStore.getState().update).toBe(fakeUpdate);
  });

  it("transitions to up-to-date when check() returns null", async () => {
    checkMock.mockResolvedValue(null);

    const result = await useUpdaterStore.getState().checkForUpdate();

    expect(result).toBeNull();
    expect(useUpdaterStore.getState().status).toBe("up-to-date");
    expect(useUpdaterStore.getState().update).toBeNull();
  });

  it("transitions to error when check() rejects", async () => {
    checkMock.mockRejectedValue(new Error("network down"));

    const result = await useUpdaterStore.getState().checkForUpdate();

    expect(result).toBeNull();
    expect(useUpdaterStore.getState().status).toBe("error");
    expect(useUpdaterStore.getState().error).toContain("network down");
  });

  it.each(["checking", "downloading", "installing"] as const)(
    "guards checkForUpdate while status is %s",
    async (status) => {
      const { update: existing } = createFakeUpdate();
      useUpdaterStore.setState({ status, update: existing });
      const result = await useUpdaterStore.getState().checkForUpdate();
      expect(result).toBe(existing);
      expect(checkMock).not.toHaveBeenCalled();
    },
  );

  it("ignores installUpdate when no target/stored update exists or when already downloading/installing", async () => {
    await useUpdaterStore.getState().installUpdate();
    expect(useUpdaterStore.getState().status).toBe("idle");
    expect(relaunchMock).not.toHaveBeenCalled();

    const { update: fakeUpdate, downloadAndInstall } = createFakeUpdate();
    useUpdaterStore.setState({ status: "downloading", update: fakeUpdate });
    await useUpdaterStore.getState().installUpdate();
    expect(downloadAndInstall).not.toHaveBeenCalled();

    useUpdaterStore.setState({ status: "installing", update: fakeUpdate });
    await useUpdaterStore.getState().installUpdate(fakeUpdate);
    expect(downloadAndInstall).not.toHaveBeenCalled();
  });

  it("tracks download progress percentages, transitions to installing, and relaunches", async () => {
    const seenStates: Array<{ status: string; percent: number | null }> = [];
    const { update: fakeUpdate } = createFakeUpdate(async (onEvent) => {
      onEvent?.({ event: "Started", data: { contentLength: 200 } });
      seenStates.push({
        status: useUpdaterStore.getState().status,
        percent: useUpdaterStore.getState().percent,
      });

      onEvent?.({ event: "Progress", data: { chunkLength: 50 } });
      seenStates.push({
        status: useUpdaterStore.getState().status,
        percent: useUpdaterStore.getState().percent,
      });

      // Exceeding contentLength caps percent at 100
      onEvent?.({ event: "Progress", data: { chunkLength: 200 } });
      seenStates.push({
        status: useUpdaterStore.getState().status,
        percent: useUpdaterStore.getState().percent,
      });

      onEvent?.({ event: "Finished" });
      seenStates.push({
        status: useUpdaterStore.getState().status,
        percent: useUpdaterStore.getState().percent,
      });
    });

    useUpdaterStore.setState({ status: "available", update: fakeUpdate });
    await useUpdaterStore.getState().installUpdate();

    expect(seenStates).toEqual([
      { status: "downloading", percent: 0 },
      { status: "downloading", percent: 25 },
      { status: "downloading", percent: 100 },
      { status: "installing", percent: 100 },
    ]);
    expect(relaunchMock).toHaveBeenCalledTimes(1);
  });

  it("keeps percent null when contentLength is absent and accepts an explicit target", async () => {
    const { update: fakeUpdate } = createFakeUpdate(async (onEvent) => {
      onEvent?.({ event: "Started", data: {} });
      expect(useUpdaterStore.getState().percent).toBeNull();
      onEvent?.({ event: "Progress", data: { chunkLength: 1024 } });
      expect(useUpdaterStore.getState().percent).toBeNull();
      onEvent?.({ event: "Finished" });
    });

    await useUpdaterStore.getState().installUpdate(fakeUpdate);

    expect(useUpdaterStore.getState().status).toBe("installing");
    expect(relaunchMock).toHaveBeenCalledTimes(1);
  });

  it("transitions to error if downloadAndInstall or relaunch rejects", async () => {
    const { update: failingDownload } = createFakeUpdate(async () => {
      throw new Error("checksum mismatch");
    });

    await useUpdaterStore.getState().installUpdate(failingDownload);
    expect(useUpdaterStore.getState().status).toBe("error");
    expect(useUpdaterStore.getState().error).toContain("checksum mismatch");
    expect(relaunchMock).not.toHaveBeenCalled();

    resetStore();
    const { update: okDownload } = createFakeUpdate();
    relaunchMock.mockRejectedValueOnce(new Error("relaunch blocked"));
    await useUpdaterStore.getState().installUpdate(okDownload);
    expect(useUpdaterStore.getState().status).toBe("error");
    expect(useUpdaterStore.getState().error).toContain("relaunch blocked");
  });
});
