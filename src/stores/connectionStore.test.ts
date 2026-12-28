import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryStorage } from "../test/memoryStorage";

const STORAGE_KEY = "cgui:connection";

async function loadStore() {
  vi.resetModules();
  const mod = await import("./connectionStore");
  return mod.useConnectionStore;
}

describe("connectionStore", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", createMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("initializes with empty lists, null selection, and switchSeq 0", async () => {
    const useConnectionStore = await loadStore();
    const state = useConnectionStore.getState();

    expect(state.selection).toBeNull();
    expect(state.customEndpoints).toEqual([]);
    expect(state.removedEndpoints).toEqual([]);
    expect(state.switchSeq).toBe(0);
  });

  it("increments switchSeq monotonically on beginSwitch", async () => {
    const useConnectionStore = await loadStore();

    expect(useConnectionStore.getState().beginSwitch()).toBe(1);
    expect(useConnectionStore.getState().beginSwitch()).toBe(2);
    expect(useConnectionStore.getState().switchSeq).toBe(2);
  });

  it("selects and clears endpoint selection", async () => {
    const useConnectionStore = await loadStore();

    useConnectionStore.getState().select({ endpoint: "tcp://localhost:2375", name: "Local TCP" });
    expect(useConnectionStore.getState().selection).toEqual({
      endpoint: "tcp://localhost:2375",
      name: "Local TCP",
    });

    useConnectionStore.getState().select(null);
    expect(useConnectionStore.getState().selection).toBeNull();
  });

  it("adds trimmed endpoints, deduplicates, ignores blanks, and un-removes previously removed endpoints", async () => {
    const useConnectionStore = await loadStore();

    useConnectionStore.getState().addEndpoint("   ");
    expect(useConnectionStore.getState().customEndpoints).toEqual([]);

    useConnectionStore.getState().removeEndpoint("tcp://10.0.0.1:2375");
    expect(useConnectionStore.getState().removedEndpoints).toEqual(["tcp://10.0.0.1:2375"]);

    useConnectionStore.getState().addEndpoint("  tcp://10.0.0.1:2375  ");
    expect(useConnectionStore.getState().customEndpoints).toEqual(["tcp://10.0.0.1:2375"]);
    expect(useConnectionStore.getState().removedEndpoints).toEqual([]);

    useConnectionStore.getState().addEndpoint("tcp://10.0.0.1:2375");
    expect(useConnectionStore.getState().customEndpoints).toEqual(["tcp://10.0.0.1:2375"]);
  });

  it("removes endpoints, deduplicates removedEndpoints, and clears selection only when matching", async () => {
    const useConnectionStore = await loadStore();

    useConnectionStore.getState().addEndpoint("tcp://a:2375");
    useConnectionStore.getState().addEndpoint("tcp://b:2375");
    useConnectionStore.getState().select({ endpoint: "tcp://a:2375", name: "A" });

    useConnectionStore.getState().removeEndpoint("tcp://b:2375");
    expect(useConnectionStore.getState().customEndpoints).toEqual(["tcp://a:2375"]);
    expect(useConnectionStore.getState().removedEndpoints).toEqual(["tcp://b:2375"]);
    expect(useConnectionStore.getState().selection).toEqual({ endpoint: "tcp://a:2375", name: "A" });

    useConnectionStore.getState().removeEndpoint("tcp://a:2375");
    useConnectionStore.getState().removeEndpoint("tcp://a:2375");
    expect(useConnectionStore.getState().customEndpoints).toEqual([]);
    expect(useConnectionStore.getState().removedEndpoints).toEqual(["tcp://b:2375", "tcp://a:2375"]);
    expect(useConnectionStore.getState().selection).toBeNull();

    useConnectionStore.getState().resetRemovedEndpoints();
    expect(useConnectionStore.getState().removedEndpoints).toEqual([]);
  });

  it("persists only customEndpoints and removedEndpoints across reloads", async () => {
    const first = await loadStore();
    first.getState().addEndpoint("tcp://remote:2375");
    first.getState().removeEndpoint("npipe:////./pipe/docker_engine");
    first.getState().select({ endpoint: "tcp://remote:2375", name: "Remote" });
    first.getState().beginSwitch();

    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "")).toEqual({
      state: {
        customEndpoints: ["tcp://remote:2375"],
        removedEndpoints: ["npipe:////./pipe/docker_engine"],
      },
      version: 1,
    });

    const second = await loadStore();
    expect(second.getState().customEndpoints).toEqual(["tcp://remote:2375"]);
    expect(second.getState().removedEndpoints).toEqual(["npipe:////./pipe/docker_engine"]);
    expect(second.getState().selection).toBeNull();
    expect(second.getState().switchSeq).toBe(0);
  });

  it("rejects corrupt persisted data and recovers invalid fields individually", async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        state: { customEndpoints: ["tcp://ok:2375"], removedEndpoints: "bad" },
        version: 1,
      }),
    );
    const partial = await loadStore();
    expect(partial.getState().customEndpoints).toEqual(["tcp://ok:2375"]);
    expect(partial.getState().removedEndpoints).toEqual([]);

    localStorage.setItem(STORAGE_KEY, "{broken");
    const corrupt = await loadStore();
    expect(corrupt.getState().customEndpoints).toEqual([]);
    expect(corrupt.getState().removedEndpoints).toEqual([]);
  });

  it("seeds from legacy keys and retires them", async () => {
    localStorage.setItem("cgui:custom-endpoints", JSON.stringify(["tcp://legacy:2375"]));
    localStorage.setItem("cgui:removed-endpoints", JSON.stringify(["unix:///var/run/docker.sock"]));

    const useConnectionStore = await loadStore();
    expect(useConnectionStore.getState().customEndpoints).toEqual(["tcp://legacy:2375"]);
    expect(useConnectionStore.getState().removedEndpoints).toEqual(["unix:///var/run/docker.sock"]);
    expect(localStorage.getItem("cgui:custom-endpoints")).toBeNull();
    expect(localStorage.getItem("cgui:removed-endpoints")).toBeNull();
  });
});
