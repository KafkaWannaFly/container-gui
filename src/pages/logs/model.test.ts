import { describe, expect, it } from "vitest";
import { parseLine } from "../../components/logs/logParse";
import { makeContainer } from "../../test/fixtures/docker";
import { makeKubeContainer, makeKubeEdge, makeKubeNode } from "../../test/fixtures/kube";
import type { KubeSnapshot } from "../../types/kubernetes";
import {
  buildSourcePickerModel,
  buildStreamSubscriptions,
  buildUnifiedCatalog,
  compareLogLines,
  countEnabledSources,
  defaultHiddenIds,
  hiddenFromSelected,
  MAX_STREAM_BUDGET,
  streamBudgetError,
  toggleMemberIds,
} from "./model";

function sampleInputs(): { containers: ReturnType<typeof makeContainer>[]; snapshot: KubeSnapshot } {
  const containers = [
    makeContainer({
      id: "c1",
      names: ["/shop-api-1"],
      composeProject: "shop",
      composeService: "api",
      state: "running",
    }),
    makeContainer({
      id: "c2",
      names: ["/shop-worker-1"],
      composeProject: "shop",
      composeService: "worker",
      state: "running",
    }),
    makeContainer({
      id: "c3",
      names: ["/portainer"],
      composeProject: null,
      composeService: null,
      state: "running",
    }),
    makeContainer({
      id: "c4",
      names: ["/infra-traefik-1"],
      composeProject: "infra",
      composeService: "traefik",
      state: "exited",
    }),
  ];
  const deployment = makeKubeNode({
    kind: "Deployment",
    namespace: "shop",
    name: "checkout",
    containers: [],
  });
  const pod1 = makeKubeNode({
    kind: "Pod",
    namespace: "shop",
    name: "checkout-6f8b7d9c4-x2k4m",
    containers: [makeKubeContainer({ name: "app" })],
  });
  const pod2 = makeKubeNode({
    kind: "Pod",
    namespace: "shop",
    name: "checkout-6f8b7d9c4-p9q2v",
    containers: [makeKubeContainer({ name: "app" }), makeKubeContainer({ name: "envoy" })],
  });
  const kubeDefault = makeKubeNode({
    kind: "Pod",
    namespace: "default",
    name: "redis-0",
    containers: [makeKubeContainer({ name: "redis" })],
  });
  const pendingEmpty = makeKubeNode({
    kind: "Pod",
    namespace: "default",
    name: "pending-0",
    state: "Pending",
    containers: [],
  });
  const serviceNode = makeKubeNode({ kind: "Service", namespace: "shop", name: "checkout-svc" });

  const snapshot: KubeSnapshot = {
    namespaces: ["default", "shop"],
    nodes: [deployment, pod1, pod2, kubeDefault, pendingEmpty, serviceNode],
    edges: [
      makeKubeEdge({ from: deployment.id, to: pod1.id }),
      makeKubeEdge({ from: deployment.id, to: pod2.id }),
    ],
    warnings: [],
  };
  return { containers, snapshot };
}

function makeTimedLine(ts: string, seq: number) {
  return { ...parseLine({ ts, stream: "stdout", text: `seq ${seq}` }, seq), sourceId: `s${seq}` };
}

describe("unified log model", () => {
  it("builds one flat collision-free catalog for Compose, standalone Docker and K8s pod containers", () => {
    const { containers, snapshot } = sampleInputs();
    const catalog = buildUnifiedCatalog(containers, snapshot);

    // 4 Docker + (1 pod1 app + 2 pod2 containers + 1 redis) K8s = 8 sources
    expect(catalog).toHaveLength(8);
    expect(new Set(catalog.map((s) => s.id)).size).toBe(8);
    expect(
      catalog.every(
        (s) => s.kind === "docker" || s.id.startsWith("k8s:default/") || s.id.startsWith("k8s:shop/"),
      ),
    ).toBe(true);

    const api = catalog.find((s) => s.id === "docker:c1");
    expect(api).toMatchObject({ label: "api", scopeKind: "compose", scopeName: "shop", workload: "api" });

    const portainer = catalog.find((s) => s.id === "docker:c3");
    expect(portainer).toMatchObject({ label: "portainer", scopeKind: "standalone", scopeName: "Standalone" });

    const sidecar = catalog.find((s) => s.id === "k8s:shop/checkout-6f8b7d9c4-p9q2v/envoy");
    expect(sidecar).toMatchObject({
      workload: "checkout",
      workloadKind: "Deployment",
      namespace: "shop",
      pod: "checkout-6f8b7d9c4-p9q2v",
      container: "envoy",
    });
    expect(sidecar?.label).toContain("envoy");

    // Compact labels for scaled pods keep the pod hash suffix so replicas stay distinct.
    const apps = catalog.filter((s) => s.workload === "checkout" && s.container === "app");
    expect(new Set(apps.map((s) => s.label)).size).toBe(2);
  });

  it("defaults to Docker only sources, clamping to the first N when over the stream limit", () => {
    const { containers, snapshot } = sampleInputs();
    const catalog = buildUnifiedCatalog(containers, snapshot);

    // Default limit (30): all 4 Docker sources selected, every K8s source hidden.
    const allDockerHidden = new Set(defaultHiddenIds(catalog));
    const selectedDefault = catalog.filter((s) => !allDockerHidden.has(s.id));
    expect(selectedDefault).toHaveLength(4);
    expect(selectedDefault.every((s) => s.kind === "docker")).toBe(true);

    // Limit 2: only the first 2 Docker sources in catalog order are selected.
    const firstTwo = catalog
      .filter((s) => s.kind === "docker")
      .slice(0, 2)
      .map((s) => s.id);
    const cappedHidden = new Set(defaultHiddenIds(catalog, 2));
    expect(catalog.filter((s) => !cappedHidden.has(s.id)).map((s) => s.id)).toEqual(firstTwo);

    // No limit (null): all Docker sources still selected, never K8s.
    const unlimitedHidden = new Set(defaultHiddenIds(catalog, null));
    expect(countEnabledSources(catalog, unlimitedHidden)).toBe(4);

    // No Docker sources on the engine: falls back to running sources up to the limit.
    const k8sOnly = catalog.filter((s) => s.kind === "k8s");
    const k8sOnlySelected = k8sOnly.filter((s) => !new Set(defaultHiddenIds(k8sOnly, 2)).has(s.id));
    expect(k8sOnlySelected.length).toBeLessThanOrEqual(2);
    expect(k8sOnlySelected.every((s) => s.kind === "k8s")).toBe(true);
  });

  it("groups by Project/Namespace without collapsing same-named Compose project and namespace", () => {
    const { containers, snapshot } = sampleInputs();
    const catalog = buildUnifiedCatalog(containers, snapshot);
    const model = buildSourcePickerModel(catalog, "");

    const titles = model.groups.map((g) => `${g.title}:${g.chip}`);
    expect(titles).toContain("shop:Compose");
    expect(titles).toContain("shop:Namespace");
    expect(titles).toContain("Standalone:Ungrouped");
    expect(model.expandableKeys).toHaveLength(model.groups.length);
  });

  it("filters picker sources by namespace, project or container and keeps group self-matches whole", () => {
    const { containers, snapshot } = sampleInputs();
    const catalog = buildUnifiedCatalog(containers, snapshot);

    const byContainer = buildSourcePickerModel(catalog, "envoy");
    expect(byContainer.groups).toHaveLength(1);
    expect(byContainer.visibleMembers).toHaveLength(1);
    expect(byContainer.visibleMembers[0]?.container).toBe("envoy");

    const byGroupTitle = buildSourcePickerModel(catalog, "infra");
    const infra = byGroupTitle.groups.find((g) => g.title === "infra");
    expect(infra?.members).toHaveLength(1); // group self-match includes all its members
  });

  it("toggles group selections flatly and enforces the stream budget", () => {
    const { containers, snapshot } = sampleInputs();
    const catalog = buildUnifiedCatalog(containers, snapshot);
    const hidden = new Set(defaultHiddenIds(catalog));

    const shopNsIds = catalog.filter((s) => s.namespace === "shop").map((s) => s.id);
    // shop namespace is partially selected by default -> toggle enables all of its members.
    const enabled = toggleMemberIds(hidden, shopNsIds);
    expect(shopNsIds.every((id) => !enabled.has(id))).toBe(true);
    // Now all-on -> toggle disables the whole group.
    const disabled = toggleMemberIds(enabled, shopNsIds);
    expect(shopNsIds.every((id) => disabled.has(id))).toBe(true);

    const allEnabledHidden = new Set(
      hiddenFromSelected(
        catalog,
        catalog.map((s) => s.id),
      ),
    );
    expect(streamBudgetError(catalog, allEnabledHidden, 4)).toContain("exceeds");
    expect(streamBudgetError(catalog, new Set(), MAX_STREAM_BUDGET)).toBeNull();
    expect(streamBudgetError(catalog, allEnabledHidden, null)).toBeNull(); // null = no limit
  });

  it("orders merged lines by event timestamp rather than arrival sequence", () => {
    const lines = [
      makeTimedLine("2027-01-01T10:00:02.000000001Z", 0),
      makeTimedLine("2027-01-01T10:00:01.5Z", 1),
      makeTimedLine("2027-01-01T10:00:02.000000000Z", 2),
    ];
    const sorted = lines.toSorted(compareLogLines).map((l) => l.seq);
    expect(sorted).toEqual([1, 2, 0]);
  });

  it("builds one Docker subscription per container and one K8s subscription per namespace with stable keys", () => {
    const { containers, snapshot } = sampleInputs();
    const catalog = buildUnifiedCatalog(containers, snapshot);
    const baseIds = new Set([
      "docker:c1",
      "docker:c2",
      "k8s:shop/checkout-6f8b7d9c4-x2k4m/app",
      "k8s:default/redis-0/redis",
    ]);
    const base = buildStreamSubscriptions(
      catalog.filter((s) => baseIds.has(s.id)),
      "500",
    );

    expect(base).toHaveLength(4); // 2 Docker + ns shop + ns default
    expect(base.filter((s) => s.kind === "docker")).toHaveLength(2);
    const nsSubs = base.filter((s) => s.kind === "k8s");
    expect(nsSubs.map((s) => (s.kind === "k8s" ? s.namespace : "")).toSorted()).toEqual(["default", "shop"]);

    // Adding a target in namespace shop keeps default's subscription key unchanged.
    const addedId = "k8s:shop/checkout-6f8b7d9c4-p9q2v/app";
    const expanded = buildStreamSubscriptions(
      catalog.filter((s) => baseIds.has(s.id) || s.id === addedId),
      "500",
    );
    const keyOfNs = (subs: typeof base, ns: string) =>
      subs.find((s) => s.kind === "k8s" && s.namespace === ns)?.key;
    expect(keyOfNs(expanded, "default")).toBe(keyOfNs(base, "default"));
    expect(keyOfNs(expanded, "shop")).not.toBe(keyOfNs(base, "shop"));
  });
});
