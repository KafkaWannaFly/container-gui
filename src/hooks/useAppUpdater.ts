import { useUpdaterStore, type UpdaterStatus } from "../stores/updaterStore";

export type { UpdaterStatus };

/**
 * Reads the shared updater state. The download and install happen in the
 * store, so the notifier and the settings page stay in sync whichever one
 * starts the update.
 */
export function useAppUpdater() {
  const status = useUpdaterStore((state) => state.status);
  const update = useUpdaterStore((state) => state.update);
  const percent = useUpdaterStore((state) => state.percent);
  const error = useUpdaterStore((state) => state.error);
  const checkForUpdate = useUpdaterStore((state) => state.checkForUpdate);
  const installUpdate = useUpdaterStore((state) => state.installUpdate);

  return { status, update, percent, error, checkForUpdate, installUpdate };
}
