import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryStorage } from "../test/memoryStorage";
import { DEFAULT_ICON_PACK_ID, DEFAULT_THEME_ID } from "../theme/antdTheme";

const STORAGE_KEY = "cgui:appearance";

async function loadStore() {
  vi.resetModules();
  const mod = await import("./appearanceStore");
  return mod.useAppearanceStore;
}

describe("appearanceStore", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", createMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("initializes with default theme and icon pack", async () => {
    const useAppearanceStore = await loadStore();

    expect(useAppearanceStore.getState().themeId).toBe(DEFAULT_THEME_ID);
    expect(useAppearanceStore.getState().iconPackId).toBe(DEFAULT_ICON_PACK_ID);
  });

  it("updates themeId and iconPackId and persists only state fields", async () => {
    const useAppearanceStore = await loadStore();

    useAppearanceStore.getState().setThemeId("aurora");
    useAppearanceStore.getState().setIconPackId("lucide");

    expect(useAppearanceStore.getState().themeId).toBe("aurora");
    expect(useAppearanceStore.getState().iconPackId).toBe("lucide");

    const raw = localStorage.getItem(STORAGE_KEY);
    expect(raw).not.toBeNull();
    expect(JSON.parse(raw ?? "")).toEqual({
      state: { themeId: "aurora", iconPackId: "lucide" },
      version: 1,
    });
  });

  it("round-trips persisted state across reloads", async () => {
    const first = await loadStore();
    first.getState().setThemeId("swiss-minimal");
    first.getState().setIconPackId("catppuccin");

    const second = await loadStore();
    expect(second.getState().themeId).toBe("swiss-minimal");
    expect(second.getState().iconPackId).toBe("catppuccin");
  });

  it("falls back per field when persisted values are invalid", async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        state: { themeId: "not-a-theme", iconPackId: "fluent-color" },
        version: 1,
      }),
    );

    const useAppearanceStore = await loadStore();
    expect(useAppearanceStore.getState().themeId).toBe(DEFAULT_THEME_ID);
    expect(useAppearanceStore.getState().iconPackId).toBe("fluent-color");
  });

  it("ignores corrupt JSON and non-object persisted payloads", async () => {
    localStorage.setItem(STORAGE_KEY, "{broken");
    const fromCorrupt = await loadStore();
    expect(fromCorrupt.getState().themeId).toBe(DEFAULT_THEME_ID);
    expect(fromCorrupt.getState().iconPackId).toBe(DEFAULT_ICON_PACK_ID);

    localStorage.setItem(STORAGE_KEY, JSON.stringify({ state: "invalid", version: 1 }));
    const fromNonObject = await loadStore();
    expect(fromNonObject.getState().themeId).toBe(DEFAULT_THEME_ID);
    expect(fromNonObject.getState().iconPackId).toBe(DEFAULT_ICON_PACK_ID);
  });

  it("migrates pre-versioned (v0) entries", async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ themeId: "origami", iconPackId: "icon-park" }));

    const useAppearanceStore = await loadStore();
    expect(useAppearanceStore.getState().themeId).toBe("origami");
    expect(useAppearanceStore.getState().iconPackId).toBe("icon-park");
  });

  it("seeds from legacy keys and retires them after hydration", async () => {
    localStorage.setItem("cgui:theme", JSON.stringify("memphis"));
    localStorage.setItem("cgui:icon-pack", JSON.stringify("material-icon-theme"));

    const useAppearanceStore = await loadStore();
    expect(useAppearanceStore.getState().themeId).toBe("memphis");
    expect(useAppearanceStore.getState().iconPackId).toBe("material-icon-theme");
    expect(localStorage.getItem("cgui:theme")).toBeNull();
    expect(localStorage.getItem("cgui:icon-pack")).toBeNull();
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "")).toEqual({
      state: { themeId: "memphis", iconPackId: "material-icon-theme" },
      version: 1,
    });
  });

  it("ignores invalid legacy key values and still retires them", async () => {
    localStorage.setItem("cgui:theme", JSON.stringify("invalid-theme"));
    localStorage.setItem("cgui:icon-pack", "{bad");

    const useAppearanceStore = await loadStore();
    expect(useAppearanceStore.getState().themeId).toBe(DEFAULT_THEME_ID);
    expect(useAppearanceStore.getState().iconPackId).toBe(DEFAULT_ICON_PACK_ID);
    expect(localStorage.getItem("cgui:theme")).toBeNull();
    expect(localStorage.getItem("cgui:icon-pack")).toBeNull();
  });
});
