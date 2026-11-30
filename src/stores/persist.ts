import type { z } from "zod";
import type { PersistStorage, StorageValue } from "zustand/middleware";

const LEGACY_PREFIX = "cgui:";

/**
 * Zustand storage writing `{ state, version }` JSON. Entries saved before
 * versioning (the bare state object) load as version 0 so `migrate` runs.
 * Entries at the current `version` are validated with `schema`; older ones
 * are handed to `migrate` unvalidated. An unreadable entry is treated as
 * absent so the store falls back to its defaults.
 */
export function zodStorage<T>(schema: z.ZodType<T>, version: number): PersistStorage<T> {
  return {
    getItem: (name) => {
      const raw = localStorage.getItem(name);
      if (raw === null) return null;
      try {
        const json: unknown = JSON.parse(raw);
        const wrapped =
          typeof json === "object" &&
          json !== null &&
          "state" in json &&
          "version" in json &&
          typeof json.version === "number";
        const storedVersion = wrapped ? (json.version as number) : 0;
        const state: unknown = wrapped ? json.state : json;
        if (storedVersion !== version) {
          return { state: state as T, version: storedVersion } satisfies StorageValue<T>;
        }
        const parsed = schema.safeParse(state);
        return parsed.success ? ({ state: parsed.data, version } satisfies StorageValue<T>) : null;
      } catch {
        return null;
      }
    },
    setItem: (name, value) =>
      localStorage.setItem(name, JSON.stringify({ state: value.state, version: value.version ?? version })),
    removeItem: (name) => localStorage.removeItem(name),
  };
}

/** `migrate` for stores whose schema copes with older shapes field by field. */
export function migrateWith<T>(schema: z.ZodType<T>, fallback: () => T) {
  return (persisted: unknown): T => {
    const parsed = schema.safeParse(persisted);
    return parsed.success ? parsed.data : fallback();
  };
}

/** Reads a preference written by the previous `useLocalStorageState` hook. */
export function readLegacyJSON<T>(key: string, schema: z.ZodType<T>): T | null {
  try {
    const raw = localStorage.getItem(`${LEGACY_PREFIX}${key}`);
    if (raw === null) return null;
    const parsed = schema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

interface PersistedStore {
  setState: (partial: object) => void;
  persist: {
    hasHydrated: () => boolean;
    onFinishHydration: (fn: () => void) => () => void;
  };
}

/**
 * Once the store has hydrated, write its state to its own key and delete the
 * per-setting legacy keys it was seeded from, so they are read only once.
 */
export function retireLegacyKeys(store: PersistedStore, keys: readonly string[]) {
  const run = () => {
    const present = keys.filter((key) => localStorage.getItem(`${LEGACY_PREFIX}${key}`) !== null);
    if (present.length === 0) return;
    // Any set makes the persist middleware save the current state.
    store.setState({});
    for (const key of present) localStorage.removeItem(`${LEGACY_PREFIX}${key}`);
  };
  if (store.persist.hasHydrated()) run();
  else store.persist.onFinishHydration(run);
}
