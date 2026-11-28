import type { z } from "zod";
import type { PersistStorage, StorageValue } from "zustand/middleware";

/**
 * Zustand storage that keeps the app's original plain-JSON localStorage
 * format. Values are validated with `schema`; an invalid or hand-edited entry
 * is treated as absent so the store falls back to its defaults.
 */
export function zodStorage<T>(schema: z.ZodType<T>): PersistStorage<T> {
  return {
    getItem: (name) => {
      const raw = localStorage.getItem(name);
      if (raw === null) return null;
      try {
        const parsed = schema.safeParse(JSON.parse(raw));
        return parsed.success ? ({ state: parsed.data } satisfies StorageValue<T>) : null;
      } catch {
        return null;
      }
    },
    setItem: (name, value) => localStorage.setItem(name, JSON.stringify(value.state)),
    removeItem: (name) => localStorage.removeItem(name),
  };
}

/** Reads a preference written by the previous `useLocalStorageState` hook. */
export function readLegacyJSON<T>(key: string, schema: z.ZodType<T>): T | null {
  try {
    const raw = localStorage.getItem(`cgui:${key}`);
    if (raw === null) return null;
    const parsed = schema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
