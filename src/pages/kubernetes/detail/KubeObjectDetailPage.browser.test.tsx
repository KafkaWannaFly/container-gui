import { clearMocks } from "@tauri-apps/api/mocks";
import { Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "vitest-browser-react";
import { page } from "vitest/browser";
import kubeClusterFixture from "../../../../test-data/ipc/KubeCluster.host.json";
import kubeDetailFixture from "../../../../test-data/ipc/KubeObjectDetail.json";
import kubeStatusFixture from "../../../../test-data/ipc/KubeStatus.connected.json";
import { useKubernetesStore } from "../../../stores/kubernetesStore";
import { findPageCommand, getPageCommand } from "../../../test/commands";
import { makeKubeDetail } from "../../../test/fixtures/kube";
import { type IpcHandlerEntry, setupIpcMock } from "../../../test/ipc";
import { renderWithProviders } from "../../../test/render";
import { resetCommandPaletteStore } from "../../../test/stores";
import KubeObjectDetailPage from "./KubeObjectDetailPage";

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

function setupKubeDetailIpc(detail: IpcHandlerEntry) {
  return setupIpcMock({
    kubernetes_clusters: [kubeClusterFixture],
    kubernetes_probe: kubeStatusFixture,
    kubernetes_object_detail: detail,
    kubernetes_object_action: () => "ok",
  });
}

async function renderDetail(path: string) {
  return renderWithProviders(
    <Routes>
      <Route path="/kubernetes/:kind/:namespace/:name" element={<KubeObjectDetailPage />} />
    </Routes>,
    { initialEntries: [path] },
  );
}

describe("KubeObjectDetailPage commands", () => {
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

  it("registers kind-aware actions, tabs, and manifest commands with context", async () => {
    const ipc = setupKubeDetailIpc(kubeDetailFixture);
    await renderDetail("/kubernetes/Deployment/default/api");

    await expect.poll(() => findPageCommand("kube.detail.scale")?.disabled).toBe(false);
    expect(getPageCommand("kube.detail.scale").label).toBe("Scale Deployment");
    expect(getPageCommand("kube.detail.scale").badge).toBe("2 replicas");
    expect(getPageCommand("kube.detail.restart").label).toBe("Restart Deployment");
    expect(getPageCommand("kube.detail.delete").label).toBe("Delete Deployment");
    expect(getPageCommand("kube.detail.delete").badge).toBe("api");
    expect(getPageCommand("kube.detail.tab.overview").badge).toBe("current");
    expect(getPageCommand("kube.detail.copy-manifest").disabled).toBe(false);

    const detailCalls = ipc.callsFor("kubernetes_object_detail").length;
    void getPageCommand("kube.detail.refresh").action();
    await expect.poll(() => ipc.callsFor("kubernetes_object_detail").length).toBeGreaterThan(detailCalls);

    void getPageCommand("kube.detail.restart").action();
    const dialog = page.getByRole("dialog").filter({ hasText: "Restart Deployment?" });
    await expect.element(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Restart", exact: true }).click();
    await expect
      .poll(() => ipc.callsFor("kubernetes_object_action"))
      .toContainEqual({
        cmd: "kubernetes_object_action",
        args: expect.objectContaining({
          request: expect.objectContaining({
            kind: "Deployment",
            name: "api",
            action: expect.objectContaining({ kind: "restart" }),
          }),
        }),
      });

    void getPageCommand("kube.detail.tab.yaml").action();
    await expect.poll(() => getPageCommand("kube.detail.tab.yaml").badge).toBe("current");
    expect(getPageCommand("kube.detail.tab.overview").badge).toBeUndefined();
    await expect.poll(() => findPageCommand("kube.yaml.edit")?.disabled).toBe(false);
    const copyYaml = getPageCommand("kube.yaml.copy");
    expect(copyYaml.label).toBe("Copy YAML manifest");
    expect(copyYaml.disabled).toBe(false);
  });

  it("enables only Pod actions that fit the pod phase", async () => {
    setupKubeDetailIpc(
      makeKubeDetail({
        kind: "Pod",
        name: "pod-1",
        namespace: "default",
        object: {
          spec: { containers: [{ name: "app", image: "nginx:1.27" }] },
          status: { phase: "Pending" },
        },
      }),
    );
    await renderDetail("/kubernetes/Pod/default/pod-1");

    await expect.poll(() => findPageCommand("kube.detail.pod.logs")?.disabled).toBe(false);
    expect(getPageCommand("kube.detail.pod.exec").disabled).toBe(true);
    expect(getPageCommand("kube.detail.pod.exec").badge).toBe("Pending");
    expect(getPageCommand("kube.detail.tab.logs").disabled).toBe(false);
    expect(findPageCommand("kube.detail.scale")).toBeUndefined();
  });
});
