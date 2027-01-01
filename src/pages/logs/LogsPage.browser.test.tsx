import type { Channel } from "@tauri-apps/api/core";
import { clearMocks } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "vitest-browser-react";
import { page } from "vitest/browser";
import dockerStatusConnected from "../../../test-data/ipc/DockerStatus.connected.json";
import kubeStatusConnected from "../../../test-data/ipc/KubeStatus.connected.json";
import { useKubernetesStore } from "../../stores/kubernetesStore";
import { useLogsFilterStore } from "../../stores/logsFilterStore";
import { makeContainer } from "../../test/fixtures/docker";
import { makeKubeContainer, makeKubeEdge, makeKubeNode } from "../../test/fixtures/kube";
import { type ChannelDriver, createChannelDriver, setupIpcMock } from "../../test/ipc";
import { renderWithProviders } from "../../test/render";
import { resetCommandPaletteStore } from "../../test/stores";
import type { LogEvent } from "../../types/docker";
import type { KubeLogEvent, KubeSnapshot } from "../../types/kubernetes";
import LogsPage from "./LogsPage";

const API_ID = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const WORKER_ID = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const SOLO_ID = "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";

const CLUSTER = {
  id: "host:kind-dev",
  name: "kind-dev",
  endpoint: "https://127.0.0.1:6443",
  source: "host",
  distro: null,
  provider: "kind",
  profile: null,
};

const POD_1 = "checkout-abc123-x2k4m";
const POD_2 = "checkout-abc123-p9q2v";
const EXTRA_POD = "queue-worker-def456-m7x2k";

function sampleContainers() {
  return [
    makeContainer({
      id: API_ID,
      names: ["/shop-api-1"],
      composeProject: "shop",
      composeService: "api",
      state: "running",
    }),
    makeContainer({
      id: WORKER_ID,
      names: ["/shop-worker-1"],
      composeProject: "shop",
      composeService: "worker",
      state: "running",
    }),
    makeContainer({
      id: SOLO_ID,
      names: ["/portainer"],
      composeProject: null,
      composeService: null,
      state: "running",
    }),
  ];
}

function sampleSnapshot(): KubeSnapshot {
  const deployment = makeKubeNode({
    kind: "Deployment",
    namespace: "shop",
    name: "checkout",
    containers: [],
  });
  const pod1 = makeKubeNode({
    kind: "Pod",
    namespace: "shop",
    name: POD_1,
    containers: [makeKubeContainer({ name: "app" })],
  });
  const pod2 = makeKubeNode({
    kind: "Pod",
    namespace: "shop",
    name: POD_2,
    containers: [makeKubeContainer({ name: "app" })],
  });
  const extra = makeKubeNode({
    kind: "Pod",
    namespace: "observability",
    name: EXTRA_POD,
    containers: [makeKubeContainer({ name: "agent" })],
  });
  return {
    namespaces: ["observability", "shop"],
    nodes: [deployment, pod1, pod2, extra],
    edges: [
      makeKubeEdge({ from: deployment.id, to: pod1.id }),
      makeKubeEdge({ from: deployment.id, to: pod2.id }),
    ],
    warnings: [],
  };
}

interface CapturedStream<T> {
  streamId: string;
  args: Record<string, unknown>;
  driver: ChannelDriver<T>;
}

function setupUnifiedIpc() {
  const dockerStreams: CapturedStream<LogEvent>[] = [];
  const kubeStreams: CapturedStream<KubeLogEvent>[] = [];
  const stopped: string[] = [];

  setupIpcMock((cmd, args) => {
    if (cmd === "docker_status") return dockerStatusConnected;
    if (cmd === "list_containers") return sampleContainers();
    if (cmd === "kubernetes_clusters") return [CLUSTER];
    if (cmd === "kubernetes_probe") return kubeStatusConnected;
    if (cmd === "kubernetes_snapshot") return sampleSnapshot();
    if (cmd === "stream_container_logs") {
      dockerStreams.push({
        streamId: String(args.streamId),
        args,
        driver: createChannelDriver(args.onEvent as Channel<LogEvent>),
      });
      return new Promise(() => {});
    }
    if (cmd === "kubernetes_stream_logs") {
      kubeStreams.push({
        streamId: String(args.streamId),
        args,
        driver: createChannelDriver(args.onEvent as Channel<KubeLogEvent>),
      });
      return new Promise(() => {});
    }
    if (cmd === "stop_stream") {
      stopped.push(String(args.streamId));
      return null;
    }
    return undefined;
  });

  return { dockerStreams, kubeStreams, stopped };
}

async function waitForStreams(list: unknown[], count: number) {
  await vi.waitFor(() => expect(list.length).toBe(count));
}

function mergedRowTexts(): string[] {
  return Array.from(document.querySelectorAll(".g-row")).map((el) => el.textContent ?? "");
}

let testStyle: HTMLStyleElement | null = null;

describe("LogsPage (unified Docker + Kubernetes logs)", () => {
  beforeEach(() => {
    clearMocks();
    resetCommandPaletteStore();
    useLogsFilterStore.setState({ byScope: {} });
    // Stylesheets load only in main.tsx; give Virtuoso's scroll container an explicit viewport height.
    testStyle = document.createElement("style");
    testStyle.textContent = ".lg-list { height: 420px !important; width: 1100px; }";
    document.head.appendChild(testStyle);
    useKubernetesStore.setState({
      selection: { id: CLUSTER.id, name: CLUSTER.name, endpoint: CLUSTER.endpoint },
      namespaces: { [CLUSTER.id]: ["shop"] },
    });
  });

  afterEach(async () => {
    await cleanup();
    testStyle?.remove();
    testStyle = null;
    clearMocks();
    resetCommandPaletteStore();
    useLogsFilterStore.setState({ byScope: {} });
    useKubernetesStore.setState({ selection: null, namespaces: {} });
    localStorage.removeItem("cgui:kubernetes");
    vi.restoreAllMocks();
  });

  it("merges Docker and K8s streams by timestamp and unsubscribes only toggled groups", async () => {
    const ipc = setupUnifiedIpc();
    await renderWithProviders(<LogsPage />, { initialEntries: ["/logs"] });

    // Default selection is Docker only (all 3 Docker containers, no K8s streams).
    await waitForStreams(ipc.dockerStreams, 3);
    await expect
      .element(page.getByRole("button", { name: "Log sources shown" }))
      .toHaveTextContent("Sources 3/6");
    expect(ipc.kubeStreams).toHaveLength(0);

    // Enable the K8s namespace `shop` (2 pod targets, one stream) so both runtimes merge.
    await page.getByRole("button", { name: "Log sources shown" }).click();
    await expect.element(page.getByRole("checkbox", { name: "Toggle Namespace shop" })).toBeVisible();
    await page.getByRole("checkbox", { name: "Toggle Namespace shop" }).click();
    await waitForStreams(ipc.kubeStreams, 1);
    expect(ipc.kubeStreams[0]?.args.request).toMatchObject({ namespace: "shop" });

    // Deliver out of order: K8s line arrives first with a LATER timestamp.
    ipc.kubeStreams[0]?.driver.send({
      kind: "lines",
      lines: [
        { pod: POD_1, container: "app", timestamp: "2027-01-01T10:00:02.000Z", text: "k8s-later-line" },
      ],
    });
    ipc.dockerStreams[0]?.driver.send({
      kind: "lines",
      lines: [{ ts: "2027-01-01T10:00:01.000Z", stream: "stdout", text: "docker-earlier-line" }],
    });

    await expect.element(page.getByText("docker-earlier-line")).toBeVisible();
    await expect.element(page.getByText("k8s-later-line")).toBeVisible();

    const texts = mergedRowTexts();
    const dockerIdx = texts.findIndex((t) => t.includes("docker-earlier-line"));
    const k8sIdx = texts.findIndex((t) => t.includes("k8s-later-line"));
    expect(dockerIdx).toBeGreaterThanOrEqual(0);
    expect(dockerIdx).toBeLessThan(k8sIdx);

    // Both provider badges are rendered.
    expect(document.querySelectorAll(".g-kind-docker").length).toBeGreaterThanOrEqual(1);
    expect(document.querySelectorAll(".g-kind-k8s").length).toBeGreaterThanOrEqual(1);

    // Toggle off the whole K8s namespace (picker is still open).
    await expect.element(page.getByRole("checkbox", { name: "Toggle Namespace shop" })).toBeVisible();
    await page.getByRole("checkbox", { name: "Toggle Namespace shop" }).click();

    await vi.waitFor(() => expect(ipc.stopped).toContain(ipc.kubeStreams[0]?.streamId));
    // Docker streams were NOT restarted or stopped.
    expect(ipc.stopped).not.toContain(ipc.dockerStreams[0]?.streamId);
    expect(ipc.stopped).not.toContain(ipc.dockerStreams[1]?.streamId);
    await expect.element(page.getByText("docker-earlier-line")).toBeVisible();
    await vi.waitFor(() => expect(mergedRowTexts().some((t) => t.includes("k8s-later-line"))).toBe(false));
  });

  it("opens a newly checked source without restarting existing streams, and supports search in the picker", async () => {
    const ipc = setupUnifiedIpc();
    await renderWithProviders(<LogsPage />, { initialEntries: ["/logs"] });
    await waitForStreams(ipc.dockerStreams, 3);
    await expect
      .element(page.getByRole("button", { name: "Log sources shown" }))
      .toHaveTextContent("Sources 3/6");
    expect(ipc.kubeStreams).toHaveLength(0);
    const originalStreamIds = ipc.dockerStreams.map((s) => s.streamId).toSorted();

    await page.getByRole("button", { name: "Log sources shown" }).click();

    // Picker filter narrows to the observability pod and enables it via Select matches.
    const filterInput = page.getByRole("textbox", { name: "Filter log sources" });
    await filterInput.fill("agent");
    await expect.element(page.getByRole("button", { name: /Select 1 matches/ })).toBeVisible();
    await page.getByRole("button", { name: /Select 1 matches/ }).click();

    // A K8s stream for namespace `observability` opens alongside Docker, and Docker streams stay untouched.
    await waitForStreams(ipc.kubeStreams, 1);
    expect(ipc.kubeStreams.map((s) => (s.args.request as { namespace: string }).namespace)).toEqual([
      "observability",
    ]);
    expect(ipc.stopped).toEqual([]);
    expect(ipc.dockerStreams.map((s) => s.streamId).toSorted()).toEqual(originalStreamIds);

    // Picker sticks to Project/Namespace groups with no group-by switcher.
    await page.getByRole("textbox", { name: "Filter log sources" }).clear();
    expect(document.querySelector(".lg-picker-panel .ant-segmented")).toBeNull();
    await expect.element(page.getByText("Compose", { exact: true }).first()).toBeVisible();
    await expect.element(page.getByText("Namespace", { exact: true }).first()).toBeVisible();
  });

  it("restores source selection and search query when navigating away and back", async () => {
    setupUnifiedIpc();
    await renderWithProviders(<LogsPage />, { initialEntries: ["/logs"] });
    await expect
      .element(page.getByRole("button", { name: "Log sources shown" }))
      .toHaveTextContent("Sources 3/6");

    // Add the K8s namespace group on top of the Docker-only default (3 + 2 = 5 selected).
    await page.getByRole("button", { name: "Log sources shown" }).click();
    await page.getByRole("checkbox", { name: "Toggle Namespace shop" }).click();
    await expect
      .element(page.getByRole("button", { name: "Log sources shown" }))
      .toHaveTextContent("Sources 5/6");

    // Type a search query using the native input setter so React receives input.
    const searchInput = document.querySelector<HTMLInputElement>(".card input");
    if (searchInput) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(searchInput, "worker");
      searchInput.dispatchEvent(new Event("input", { bubbles: true }));
    }
    await expect.poll(() => document.querySelector<HTMLInputElement>(".card input")?.value).toBe("worker");

    // Leave the route (unmount) and return (fresh mount).
    await cleanup();
    setupUnifiedIpc();
    await renderWithProviders(<LogsPage />, { initialEntries: ["/logs"] });

    await expect
      .element(page.getByRole("button", { name: "Log sources shown" }))
      .toHaveTextContent("Sources 5/6");
    await expect.poll(() => document.querySelector<HTMLInputElement>(".card input")?.value).toBe("worker");
  });
});
