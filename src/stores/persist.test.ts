import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { migrateWith, readLegacyJSON, retireLegacyKeys, zodStorage } from "./persist";

function createMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => [...data.keys()][index] ?? null,
    removeItem: (key: string) => {
      data.delete(key);
    },
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

const PrefsSchema = z.object({
  theme: z.enum(["dark", "light"]).default("dark"),
  pageSize: z.number().int().positive(),
});

describe("persist helpers", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", createMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe("zodStorage", () => {
    it("returns null when the key is missing or contains invalid JSON", () => {
      const storage = zodStorage(PrefsSchema, 2);
      expect(storage.getItem("prefs")).toBeNull();

      localStorage.setItem("prefs", "{not-json");
      expect(storage.getItem("prefs")).toBeNull();
    });

    it("loads and validates values stored at the current version", () => {
      const storage = zodStorage(PrefsSchema, 2);
      localStorage.setItem("prefs", JSON.stringify({ state: { pageSize: 25 }, version: 2 }));

      expect(storage.getItem("prefs")).toEqual({
        state: { theme: "dark", pageSize: 25 },
        version: 2,
      });
    });

    it("rejects invalid values stored at the current version by returning null", () => {
      const storage = zodStorage(PrefsSchema, 2);
      localStorage.setItem("prefs", JSON.stringify({ state: { theme: "neon", pageSize: -1 }, version: 2 }));

      expect(storage.getItem("prefs")).toBeNull();
    });

    it("passes older versioned entries through unvalidated so Zustand migrate can run", () => {
      const storage = zodStorage(PrefsSchema, 2);
      localStorage.setItem("prefs", JSON.stringify({ state: { legacyField: true }, version: 1 }));

      expect(storage.getItem("prefs")).toEqual({
        state: { legacyField: true },
        version: 1,
      });
    });

    it("treats bare pre-versioned objects as version 0", () => {
      const storage = zodStorage(PrefsSchema, 2);
      localStorage.setItem("prefs", JSON.stringify({ theme: "light", pageSize: 50 }));

      expect(storage.getItem("prefs")).toEqual({
        state: { theme: "light", pageSize: 50 },
        version: 0,
      });
    });

    it("writes wrapped { state, version } JSON on setItem and deletes on removeItem", () => {
      const storage = zodStorage(PrefsSchema, 3);
      storage.setItem("prefs", { state: { theme: "light", pageSize: 10 } });
      expect(JSON.parse(localStorage.getItem("prefs") ?? "")).toEqual({
        state: { theme: "light", pageSize: 10 },
        version: 3,
      });

      storage.setItem("prefs", { state: { theme: "dark", pageSize: 20 }, version: 5 });
      expect(JSON.parse(localStorage.getItem("prefs") ?? "")).toEqual({
        state: { theme: "dark", pageSize: 20 },
        version: 5,
      });

      storage.removeItem("prefs");
      expect(localStorage.getItem("prefs")).toBeNull();
    });
  });

  describe("migrateWith", () => {
    it("returns parsed state when valid and invokes fallback when invalid", () => {
      const fallback = vi.fn<() => { theme: "dark" | "light"; pageSize: number }>(() => ({
        theme: "dark" as const,
        pageSize: 20,
      }));
      const migrate = migrateWith(PrefsSchema, fallback);

      expect(migrate({ pageSize: 40 })).toEqual({ theme: "dark", pageSize: 40 });
      expect(fallback).not.toHaveBeenCalled();

      expect(migrate({ pageSize: 0 })).toEqual({ theme: "dark", pageSize: 20 });
      expect(fallback).toHaveBeenCalledTimes(1);
    });
  });

  describe("readLegacyJSON", () => {
    it("reads and validates cgui:-prefixed keys, returning null on missing, corrupt, or invalid data", () => {
      expect(readLegacyJSON("theme", z.enum(["dark", "light"]))).toBeNull();

      localStorage.setItem("cgui:theme", JSON.stringify("light"));
      expect(readLegacyJSON("theme", z.enum(["dark", "light"]))).toBe("light");

      localStorage.setItem("cgui:theme", JSON.stringify("sepia"));
      expect(readLegacyJSON("theme", z.enum(["dark", "light"]))).toBeNull();

      localStorage.setItem("cgui:theme", "{broken");
      expect(readLegacyJSON("theme", z.enum(["dark", "light"]))).toBeNull();
    });
  });

  describe("retireLegacyKeys", () => {
    it("persists state and removes present legacy keys immediately when already hydrated", () => {
      localStorage.setItem("cgui:a", "1");
      localStorage.setItem("cgui:other", "keep");
      const setState = vi.fn<(partial: object) => void>();

      retireLegacyKeys(
        {
          setState,
          persist: {
            hasHydrated: () => true,
            onFinishHydration: vi.fn<() => () => void>(() => () => {}),
          },
        },
        ["a", "b"],
      );

      expect(setState).toHaveBeenCalledWith({});
      expect(localStorage.getItem("cgui:a")).toBeNull();
      expect(localStorage.getItem("cgui:other")).toBe("keep");
    });

    it("does nothing when none of the legacy keys are present", () => {
      const setState = vi.fn<(partial: object) => void>();

      retireLegacyKeys(
        {
          setState,
          persist: {
            hasHydrated: () => true,
            onFinishHydration: vi.fn<() => () => void>(() => () => {}),
          },
        },
        ["a", "b"],
      );

      expect(setState).not.toHaveBeenCalled();
    });

    it("waits for onFinishHydration when the store is not yet hydrated", () => {
      localStorage.setItem("cgui:a", "1");
      const setState = vi.fn<(partial: object) => void>();
      let onFinish: (() => void) | undefined;

      retireLegacyKeys(
        {
          setState,
          persist: {
            hasHydrated: () => false,
            onFinishHydration: (fn) => {
              onFinish = fn;
              return () => {};
            },
          },
        },
        ["a"],
      );

      expect(setState).not.toHaveBeenCalled();
      expect(localStorage.getItem("cgui:a")).toBe("1");

      onFinish?.();

      expect(setState).toHaveBeenCalledWith({});
      expect(localStorage.getItem("cgui:a")).toBeNull();
    });
  });
});
