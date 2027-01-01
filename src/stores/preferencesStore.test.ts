import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryStorage } from "../test/memoryStorage";

const STORAGE_KEY = "cgui:preferences";

async function loadStore() {
  vi.resetModules();
  const mod = await import("./preferencesStore");
  return mod.usePreferencesStore;
}

describe("preferencesStore", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", createMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("initializes with expected defaults", async () => {
    const usePreferencesStore = await loadStore();
    const state = usePreferencesStore.getState();

    expect(state.logs).toEqual({ stamps: "local", wrap: true, pretty: true, maxStreams: 30 });
    expect(state.image).toEqual({ view: "dockerfile", layers: "table", wrap: false });
    expect(state.files).toEqual({ hidden: false, wrap: false });
    expect(state.exec).toEqual({ cheatsheet: true });
    expect(state.system).toEqual({ closeToTray: true, autoStart: false });
    expect(state.sections).toEqual({});
  });

  it("merges partial patches for logs, image, files, exec, and system preferences", async () => {
    const usePreferencesStore = await loadStore();

    usePreferencesStore.getState().setLogs({ stamps: "utc" });
    expect(usePreferencesStore.getState().logs).toEqual({
      stamps: "utc",
      wrap: true,
      pretty: true,
      maxStreams: 30,
    });

    usePreferencesStore.getState().setLogs({ maxStreams: null });
    expect(usePreferencesStore.getState().logs.maxStreams).toBeNull();
    usePreferencesStore.getState().setLogs({ maxStreams: 50 });

    usePreferencesStore.getState().setImage({ view: "layers", wrap: true });
    expect(usePreferencesStore.getState().image).toEqual({ view: "layers", layers: "table", wrap: true });

    usePreferencesStore.getState().setFiles({ hidden: true });
    expect(usePreferencesStore.getState().files).toEqual({ hidden: true, wrap: false });

    usePreferencesStore.getState().setExec({ cheatsheet: false });
    expect(usePreferencesStore.getState().exec).toEqual({ cheatsheet: false });

    usePreferencesStore.getState().setSystem({ closeToTray: false, autoStart: true });
    expect(usePreferencesStore.getState().system).toEqual({ closeToTray: false, autoStart: true });
  });

  it("toggles and replaces collapsed sections per scope without affecting other scopes", async () => {
    const usePreferencesStore = await loadStore();

    usePreferencesStore.getState().toggleSection("info.sections", "env");
    usePreferencesStore.getState().toggleSection("info.sections", "mounts");
    usePreferencesStore.getState().toggleSection("image.sections", "labels");
    expect(usePreferencesStore.getState().sections).toEqual({
      "info.sections": ["env", "mounts"],
      "image.sections": ["labels"],
    });

    usePreferencesStore.getState().toggleSection("info.sections", "env");
    expect(usePreferencesStore.getState().sections).toEqual({
      "info.sections": ["mounts"],
      "image.sections": ["labels"],
    });

    usePreferencesStore.getState().setSections("info.sections", ["ports", "network"]);
    expect(usePreferencesStore.getState().sections).toEqual({
      "info.sections": ["ports", "network"],
      "image.sections": ["labels"],
    });
  });

  it("round-trips persisted preferences across reloads", async () => {
    const first = await loadStore();
    first.getState().setLogs({ stamps: "none", wrap: false, maxStreams: 50 });
    first.getState().setImage({ view: "layers", layers: "raw" });
    first.getState().setFiles({ hidden: true, wrap: true });
    first.getState().setExec({ cheatsheet: false });
    first.getState().setSystem({ closeToTray: false });
    first.getState().setSections("volume-detail.overview", ["meta"]);

    const second = await loadStore();
    const state = second.getState();
    expect(state.logs).toEqual({ stamps: "none", wrap: false, pretty: true, maxStreams: 50 });
    expect(state.image).toEqual({ view: "layers", layers: "raw", wrap: false });
    expect(state.files).toEqual({ hidden: true, wrap: true });
    expect(state.exec).toEqual({ cheatsheet: false });
    expect(state.system).toEqual({ closeToTray: false, autoStart: false });
    expect(state.sections).toEqual({ "volume-detail.overview": ["meta"] });
  });

  it("round-trips an unlimited (null) stream limit and falls back on invalid persisted values", async () => {
    const first = await loadStore();
    first.getState().setLogs({ maxStreams: null });
    const second = await loadStore();
    expect(second.getState().logs.maxStreams).toBeNull();

    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        state: { logs: { stamps: "local", wrap: true, pretty: true, maxStreams: 0 } },
        version: 1,
      }),
    );
    const third = await loadStore();
    expect(third.getState().logs.maxStreams).toBe(30);
  });

  it("recovers field by field when persisted data contains invalid values", async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        state: {
          logs: { stamps: "utc", wrap: "not-a-bool", pretty: false, maxStreams: -4 },
          image: { view: "invalid-view", layers: "raw", wrap: true },
          files: "corrupt-group",
          exec: { cheatsheet: false },
          system: { closeToTray: false, autoStart: 123 },
          sections: { "info.sections": ["env"] },
        },
        version: 1,
      }),
    );

    const usePreferencesStore = await loadStore();
    const state = usePreferencesStore.getState();
    expect(state.logs).toEqual({ stamps: "utc", wrap: true, pretty: false, maxStreams: 30 });
    expect(state.image).toEqual({ view: "dockerfile", layers: "raw", wrap: true });
    expect(state.files).toEqual({ hidden: false, wrap: false });
    expect(state.exec).toEqual({ cheatsheet: false });
    expect(state.system).toEqual({ closeToTray: false, autoStart: false });
    expect(state.sections).toEqual({ "info.sections": ["env"] });
  });

  it("falls back to defaults on corrupt JSON or non-object state", async () => {
    localStorage.setItem(STORAGE_KEY, "{not-json");
    const fromCorrupt = await loadStore();
    expect(fromCorrupt.getState().logs).toEqual({
      stamps: "local",
      wrap: true,
      pretty: true,
      maxStreams: 30,
    });

    localStorage.setItem(STORAGE_KEY, JSON.stringify({ state: 42, version: 1 }));
    const fromNonObject = await loadStore();
    expect(fromNonObject.getState().image).toEqual({ view: "dockerfile", layers: "table", wrap: false });
  });

  it("seeds from legacy per-setting keys and retires them", async () => {
    localStorage.setItem("cgui:logs.timestamps", JSON.stringify("relative"));
    localStorage.setItem("cgui:logs.wrap", JSON.stringify(false));
    localStorage.setItem("cgui:image.view", JSON.stringify("layers"));
    localStorage.setItem("cgui:files.hidden", JSON.stringify(true));
    localStorage.setItem("cgui:exec.cheatsheet", JSON.stringify(false));
    localStorage.setItem("cgui:info.sections", JSON.stringify(["mounts"]));

    const usePreferencesStore = await loadStore();
    const state = usePreferencesStore.getState();
    expect(state.logs).toEqual({ stamps: "relative", wrap: false, pretty: true, maxStreams: 30 });
    expect(state.image).toEqual({ view: "layers", layers: "table", wrap: false });
    expect(state.files).toEqual({ hidden: true, wrap: false });
    expect(state.exec).toEqual({ cheatsheet: false });
    expect(state.sections).toEqual({ "info.sections": ["mounts"] });

    expect(localStorage.getItem("cgui:logs.timestamps")).toBeNull();
    expect(localStorage.getItem("cgui:logs.wrap")).toBeNull();
    expect(localStorage.getItem("cgui:image.view")).toBeNull();
    expect(localStorage.getItem("cgui:files.hidden")).toBeNull();
    expect(localStorage.getItem("cgui:exec.cheatsheet")).toBeNull();
    expect(localStorage.getItem("cgui:info.sections")).toBeNull();
    expect(localStorage.getItem(STORAGE_KEY)).not.toBeNull();
  });
});
