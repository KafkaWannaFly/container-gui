import { QueryClient } from "@tanstack/react-query";
import { clearMocks } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";
import kubeClusterFixture from "../../../test-data/ipc/KubeCluster.host.json";
import kubeSnapshotFixture from "../../../test-data/ipc/KubeSnapshot.json";
import kubeStatusFixture from "../../../test-data/ipc/KubeStatus.connected.json";
import { useKubernetesStore } from "../../stores/kubernetesStore";
import { findPageCommand, getPageCommand } from "../../test/commands";
import { setupIpcMock } from "../../test/ipc";
import { renderWithProviders } from "../../test/render";
import { resetCommandPaletteStore } from "../../test/stores";
import KubernetesWorkspacePage from "./KubernetesWorkspacePage";

const CLUSTER_SELECTION = {
  id: "host:minikube",
  name: "minikube",
  endpoint: "https://127.0.0.1:6443",
  source: "host" as const,
  distro: null,
  profile: "minikube",
};

function resetKubeStore() {
  useKubernetesStore.setState({
    selection: null,
    customEndpoints: [],
    removedIds: [],
    wslScanned: false,
    hiddenKinds: null,
    namespaces: {},
  });
}

describe("KubernetesWorkspacePage commands", () => {
  beforeEach(() => {
    clearMocks();
    resetCommandPaletteStore();
    resetKubeStore();
    useKubernetesStore.setState({ selection: CLUSTER_SELECTION });
  });

  afterEach(async () => {
    await cleanup();
    clearMocks();
    resetCommandPaletteStore();
    resetKubeStore();
    vi.restoreAllMocks();
  });

  it("registers context-aware refresh, expansion, filter, and search commands", async () => {
    const ipc = setupIpcMock({
      kubernetes_clusters: [kubeClusterFixture],
      kubernetes_probe: kubeStatusFixture,
      kubernetes_snapshot: kubeSnapshotFixture,
    });

    const screen = await renderWithProviders(<KubernetesWorkspacePage />, {
      initialEntries: ["/kubernetes"],
    });
    await expect.element(page.getByText("Objects")).toBeVisible();
    await expect.poll(() => findPageCommand("kube.workspace.refresh")?.disabled).toBe(false);

    const snapshotCalls = ipc.callsFor("kubernetes_snapshot").length;
    void getPageCommand("kube.workspace.refresh").action();
    await expect.poll(() => ipc.callsFor("kubernetes_snapshot").length).toBeGreaterThan(snapshotCalls);

    const toggle = getPageCommand("kube.workspace.toggle-expand");
    expect(toggle.disabled).toBe(false);
    void toggle.action();
    await expect.poll(() => getPageCommand("kube.workspace.toggle-expand").label).not.toBe(toggle.label);

    const system = getPageCommand("kube.namespaces.system");
    expect(system.label).toBe("Show system namespaces");
    expect(system.disabled).toBe(false);
    void system.action();
    await expect.poll(() => getPageCommand("kube.namespaces.system").label).toBe("Hide system namespaces");
    // Selecting every namespace collapses into the all-namespaces sentinel.
    expect(useKubernetesStore.getState().namespaces[CLUSTER_SELECTION.id]).toEqual(["__all"]);
    expect(getPageCommand("kube.namespaces.all").disabled).toBe(true);
    expect(getPageCommand("kube.namespaces.reset").disabled).toBe(false);

    void getPageCommand("kube.namespaces.reset").action();
    await expect
      .poll(() => useKubernetesStore.getState().namespaces[CLUSTER_SELECTION.id])
      .toEqual(["default"]);
    expect(getPageCommand("kube.namespaces.all").disabled).toBe(false);
    void getPageCommand("kube.namespaces.all").action();
    await expect.poll(() => getPageCommand("kube.namespaces.all").disabled).toBe(true);
    expect(useKubernetesStore.getState().namespaces[CLUSTER_SELECTION.id]).toEqual(["__all"]);
    void getPageCommand("kube.namespaces.reset").action();
    await expect
      .poll(() => useKubernetesStore.getState().namespaces[CLUSTER_SELECTION.id])
      .toEqual(["default"]);

    const searchInput = screen.getByPlaceholder("Search objects");
    await userEvent.fill(searchInput, "api");
    await expect.poll(() => getPageCommand("kube.search.clear").disabled).toBe(false);
    void getPageCommand("kube.search.clear").action();
    await expect.element(searchInput).toHaveValue("");
    await expect.poll(() => getPageCommand("kube.search.clear").disabled).toBe(true);
  });

  it("keeps a failed snapshot cached when the page remounts", async () => {
    const ipc = setupIpcMock({
      kubernetes_clusters: [kubeClusterFixture],
      kubernetes_probe: kubeStatusFixture,
      kubernetes_snapshot: () => {
        throw new Error("cluster unreachable");
      },
    });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const screen = await renderWithProviders(<KubernetesWorkspacePage />, {
      queryClient,
      initialEntries: ["/kubernetes"],
    });
    await expect.element(page.getByText("Snapshot unavailable")).toBeVisible();
    const calls = ipc.callsFor("kubernetes_snapshot").length;

    await screen.rerender(<div />);
    await screen.rerender(<KubernetesWorkspacePage />);

    await expect.element(page.getByText("Snapshot unavailable")).toBeVisible();
    expect(ipc.callsFor("kubernetes_snapshot").length).toBe(calls);
  });
});
