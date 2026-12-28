import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryStorage } from "../test/memoryStorage";
import {
  customClusterId,
  GRAPH_ZOOM_DEFAULT,
  GRAPH_ZOOM_MAX,
  GRAPH_ZOOM_MIN,
  isValidEndpoint,
} from "./kubernetesStore";

const STORAGE_KEY = "cgui:kubernetes";

async function loadStore() {
  vi.resetModules();
  const mod = await import("./kubernetesStore");
  return mod.useKubernetesStore;
}

describe("kubernetesStore helpers", () => {
  it("formats customClusterId with custom: prefix", () => {
    expect(customClusterId("https://127.0.0.1:6443")).toBe("custom:https://127.0.0.1:6443");
  });

  it("validates http(s) endpoints and rejects invalid schemes, whitespace, and control chars", () => {
    expect(isValidEndpoint("https://127.0.0.1:6443")).toBe(true);
    expect(isValidEndpoint("http://localhost:8080/k8s")).toBe(true);

    expect(isValidEndpoint("")).toBe(false);
    expect(isValidEndpoint("tcp://127.0.0.1:6443")).toBe(false);
    expect(isValidEndpoint("127.0.0.1:6443")).toBe(false);
    expect(isValidEndpoint("https://127.0.0.1:6443 /bad")).toBe(false);
    expect(isValidEndpoint("https://127.0.0.1:6443\t")).toBe(false);
    expect(isValidEndpoint("https://127.0.0.1:6443\n")).toBe(false);
    expect(isValidEndpoint("https://127.0.0.1:6443\x00")).toBe(false);
    expect(isValidEndpoint("https://127.0.0.1:6443\x7f")).toBe(false);
  });
});

describe("kubernetesStore", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", createMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("initializes with expected defaults", async () => {
    const useKubernetesStore = await loadStore();
    const state = useKubernetesStore.getState();

    expect(state.selection).toBeNull();
    expect(state.customEndpoints).toEqual([]);
    expect(state.removedIds).toEqual([]);
    expect(state.wslScanned).toBe(false);
    expect(state.hiddenKinds).toBeNull();
    expect(state.namespaces).toEqual({});
    expect(state.treeWidth).toBeNull();
    expect(state.graphZoom).toBe(GRAPH_ZOOM_DEFAULT);
  });

  it("updates view settings, namespaces per cluster, selection, and wslScanned", async () => {
    const useKubernetesStore = await loadStore();

    useKubernetesStore.getState().setHiddenKinds(["Event", "Secret"]);
    useKubernetesStore.getState().setNamespaces("c1", ["default", "kube-system"]);
    useKubernetesStore.getState().setNamespaces("c2", ["app"]);
    useKubernetesStore.getState().setTreeWidth(320);
    useKubernetesStore.getState().setGraphZoom(1.5);
    useKubernetesStore.getState().markWslScanned();
    useKubernetesStore.getState().select({
      id: "wsl:Ubuntu:minikube",
      name: "minikube",
      endpoint: "https://127.0.0.1:8443",
      source: "wsl",
      distro: "Ubuntu",
      profile: "minikube",
    });

    const state = useKubernetesStore.getState();
    expect(state.hiddenKinds).toEqual(["Event", "Secret"]);
    expect(state.namespaces).toEqual({ c1: ["default", "kube-system"], c2: ["app"] });
    expect(state.treeWidth).toBe(320);
    expect(state.graphZoom).toBe(1.5);
    expect(state.wslScanned).toBe(true);
    expect(state.selection).toEqual({
      id: "wsl:Ubuntu:minikube",
      name: "minikube",
      endpoint: "https://127.0.0.1:8443",
      source: "wsl",
      distro: "Ubuntu",
      profile: "minikube",
    });
  });

  it("validates, trims, deduplicates, and selects endpoints in addEndpoint", async () => {
    const useKubernetesStore = await loadStore();

    expect(useKubernetesStore.getState().addEndpoint("not-a-url")).toBe(false);
    expect(useKubernetesStore.getState().customEndpoints).toEqual([]);
    expect(useKubernetesStore.getState().selection).toBeNull();

    expect(useKubernetesStore.getState().addEndpoint("  https://10.0.0.5:6443  ")).toBe(true);
    expect(useKubernetesStore.getState().customEndpoints).toEqual(["https://10.0.0.5:6443"]);
    expect(useKubernetesStore.getState().selection).toEqual({
      id: "custom:https://10.0.0.5:6443",
      name: "https://10.0.0.5:6443",
      endpoint: "https://10.0.0.5:6443",
    });

    // Adding the same endpoint again does not duplicate it
    expect(useKubernetesStore.getState().addEndpoint("https://10.0.0.5:6443")).toBe(true);
    expect(useKubernetesStore.getState().customEndpoints).toEqual(["https://10.0.0.5:6443"]);
  });

  it("handles removeId differently for custom vs discovered clusters and resets removedIds", async () => {
    const useKubernetesStore = await loadStore();

    useKubernetesStore.getState().addEndpoint("https://custom.local:6443");
    const customId = customClusterId("https://custom.local:6443");

    // Removing a custom id drops the endpoint and clears selection, without adding to removedIds
    useKubernetesStore.getState().removeId(customId);
    expect(useKubernetesStore.getState().customEndpoints).toEqual([]);
    expect(useKubernetesStore.getState().removedIds).toEqual([]);
    expect(useKubernetesStore.getState().selection).toBeNull();

    // Removing a discovered id adds to removedIds (deduplicated) and clears matching selection
    useKubernetesStore.getState().select({
      id: "win:docker-desktop",
      name: "docker-desktop",
      endpoint: "https://127.0.0.1:6443",
      source: "host",
    });
    useKubernetesStore.getState().removeId("win:other");
    expect(useKubernetesStore.getState().selection?.id).toBe("win:docker-desktop");

    useKubernetesStore.getState().removeId("win:docker-desktop");
    useKubernetesStore.getState().removeId("win:docker-desktop");
    expect(useKubernetesStore.getState().removedIds).toEqual(["win:other", "win:docker-desktop"]);
    expect(useKubernetesStore.getState().selection).toBeNull();

    useKubernetesStore.getState().resetRemovedIds();
    expect(useKubernetesStore.getState().removedIds).toEqual([]);
  });

  it("persists state except wslScanned across reloads", async () => {
    const first = await loadStore();
    first.getState().addEndpoint("https://cluster.example:6443");
    first.getState().removeId("win:kind");
    first.getState().setHiddenKinds(["Secret"]);
    first.getState().setNamespaces("c1", ["prod"]);
    first.getState().setTreeWidth(280);
    first.getState().setGraphZoom(1.25);
    first.getState().markWslScanned();

    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "") as {
      state: Record<string, unknown>;
      version: number;
    };
    expect(stored.version).toBe(2);
    expect("wslScanned" in stored.state).toBe(false);

    const second = await loadStore();
    const state = second.getState();
    expect(state.wslScanned).toBe(false);
    expect(state.customEndpoints).toEqual(["https://cluster.example:6443"]);
    expect(state.removedIds).toEqual(["win:kind"]);
    expect(state.selection?.id).toBe("custom:https://cluster.example:6443");
    expect(state.hiddenKinds).toEqual(["Secret"]);
    expect(state.namespaces).toEqual({ c1: ["prod"] });
    expect(state.treeWidth).toBe(280);
    expect(state.graphZoom).toBe(1.25);
  });

  it("validates persisted fields, coerces legacy single-string namespaces, and rejects invalid values", async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        state: {
          selection: { id: "x", name: "x", endpoint: "https://x", source: "invalid-source" },
          customEndpoints: ["https://ok:6443"],
          removedIds: 123,
          hiddenKinds: ["Pod"],
          namespaces: { legacyCluster: "default", listCluster: ["a", "b"] },
          treeWidth: -50,
          graphZoom: GRAPH_ZOOM_MAX + 1,
        },
        version: 2,
      }),
    );

    const partial = await loadStore();
    expect(partial.getState().selection).toBeNull();
    expect(partial.getState().customEndpoints).toEqual(["https://ok:6443"]);
    expect(partial.getState().removedIds).toEqual([]);
    expect(partial.getState().hiddenKinds).toEqual(["Pod"]);
    expect(partial.getState().namespaces).toEqual({
      legacyCluster: ["default"],
      listCluster: ["a", "b"],
    });
    expect(partial.getState().treeWidth).toBeNull();
    expect(partial.getState().graphZoom).toBe(GRAPH_ZOOM_DEFAULT);

    // Below GRAPH_ZOOM_MIN also falls back to default
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        state: { graphZoom: GRAPH_ZOOM_MIN - 0.1 },
        version: 2,
      }),
    );
    const lowZoom = await loadStore();
    expect(lowZoom.getState().graphZoom).toBe(GRAPH_ZOOM_DEFAULT);

    // Corrupt JSON falls back to defaults
    localStorage.setItem(STORAGE_KEY, "{broken");
    const corrupt = await loadStore();
    expect(corrupt.getState().customEndpoints).toEqual([]);
    expect(corrupt.getState().graphZoom).toBe(GRAPH_ZOOM_DEFAULT);
  });
  it("renames the v1 host side from windows", async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        state: {
          selection: { id: "windows:dev", name: "dev", endpoint: "https://x", source: "windows" },
          removedIds: ["windows:old", "wsl:Ubuntu:kind"],
          namespaces: { "windows:dev": ["prod"] },
          graphZoom: 1.5,
        },
        version: 1,
      }),
    );

    const state = (await loadStore()).getState();
    expect(state.selection).toMatchObject({ id: "host:dev", source: "host" });
    expect(state.removedIds).toEqual(["host:old", "wsl:Ubuntu:kind"]);
    expect(state.namespaces).toEqual({ "host:dev": ["prod"] });
    expect(state.graphZoom).toBe(1.5);
  });
});
