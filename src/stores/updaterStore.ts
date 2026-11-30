import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { create } from "zustand";

export type UpdaterStatus =
  | "idle"
  | "checking"
  | "available"
  | "up-to-date"
  | "downloading"
  | "installing"
  | "error";

interface UpdaterState {
  status: UpdaterStatus;
  update: Update | null;
  percent: number | null;
  error: string | null;
  checkForUpdate: () => Promise<Update | null>;
  installUpdate: (target?: Update) => Promise<void>;
}

/**
 * Shared updater state. The notifier and the settings page both read it, so
 * progress and "installing" stay in sync no matter which view started the
 * download.
 */
export const useUpdaterStore = create<UpdaterState>((set, get) => ({
  status: "idle",
  update: null,
  percent: null,
  error: null,

  checkForUpdate: async () => {
    const { status } = get();
    if (status === "checking" || status === "downloading" || status === "installing") {
      return get().update;
    }

    set({ status: "checking", error: null });
    try {
      const update = await check();
      set({ status: update ? "available" : "up-to-date", update: update ?? null });
      return update ?? null;
    } catch (err) {
      set({ status: "error", error: String(err) });
      return null;
    }
  },

  installUpdate: async (target) => {
    const pending = target ?? get().update;
    if (!pending) return;
    const { status } = get();
    if (status === "downloading" || status === "installing") return;

    set({ status: "downloading", percent: null, error: null });
    const progress = { total: 0, received: 0 };
    try {
      await pending.downloadAndInstall((event) => {
        if (event.event === "Started") {
          progress.total = event.data.contentLength ?? 0;
          set({ percent: progress.total ? 0 : null });
        } else if (event.event === "Progress") {
          progress.received += event.data.chunkLength;
          if (progress.total) {
            set({ percent: Math.min(100, Math.round((progress.received / progress.total) * 100)) });
          }
        } else {
          set({ status: "installing" });
        }
      });
      await relaunch();
    } catch (err) {
      set({ status: "error", error: String(err) });
    }
  },
}));
