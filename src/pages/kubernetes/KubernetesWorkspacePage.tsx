import { useQuery } from "@tanstack/react-query";
import { Button, Empty, Result, Select, Spin, Tooltip } from "antd";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { ExpandAltOutlined, ReloadOutlined, ShrinkOutlined, WarningOutlined } from "../../components/icons";
import { SearchInput, useSearch } from "../../components/ui";
import { useClusterSwitcher } from "../../hooks/useClusterSwitcher";
import { queryKeys } from "../../lib/queryClient";
import { getKubeSnapshot } from "../../services/tauriApi";
import type { KubeEdgeFamily, KubeNode, KubeSnapshot } from "../../types/kubernetes";
import KubeGraph from "./KubeGraph";
import { KubeKindIcon } from "./KubeKindIcon";
import KubeTree from "./KubeTree";
import {
  ALL_NAMESPACES,
  isPodReady,
  isWorkload,
  type KubeSelection,
  workloadOfPod,
  DEFAULT_KINDS,
  KIND_ORDER,
  kindColor,
  kindLabel,
} from "./model";

const FAMILY_LEGEND: { family: KubeEdgeFamily; label: string; title: string }[] = [
  {
    family: "own",
    label: "owns",
    title: "Owns — lifecycle ownership via ownerReferences. Deleting the owner garbage-collects this.",
  },
  {
    family: "target",
    label: "targets",
    title:
      "Targets — points at another object to route to, allow, protect or scale it: label selectors or named refs.",
  },
  {
    family: "use",
    label: "uses",
    title:
      "Uses — reads, mounts or authenticates with another object at runtime: ConfigMap, Secret, ServiceAccount, PVC.",
  },
];

const ALL_FAMILIES = FAMILY_LEGEND.map((item) => item.family);
const DEFAULT_HIDDEN_KINDS = KIND_ORDER.filter((kind) => !DEFAULT_KINDS.includes(kind));

/** Bulk actions under a filter's options. */
function filterActions<T extends string>(all: T[], defaults: T[], value: T[], onChange: (next: T[]) => void) {
  const isDefault = value.length === defaults.length && defaults.every((item) => value.includes(item));
  const actions = [
    { label: "All", next: all, disabled: value.length === all.length },
    { label: "None", next: [], disabled: value.length === 0 },
    { label: "Reset", next: defaults, disabled: isDefault },
  ];
  return (menu: ReactNode) => (
    <>
      {menu}
      {/* Keeps the Select focused, so the popup stays open. */}
      <div
        className="k8s-filter-actions"
        role="toolbar"
        tabIndex={-1}
        aria-label="Selection actions"
        onMouseDown={(event) => event.preventDefault()}
      >
        {actions.map((action) => (
          <Button
            key={action.label}
            type="link"
            size="small"
            disabled={action.disabled}
            onClick={() => onChange(action.next)}
          >
            {action.label}
          </Button>
        ))}
      </div>
    </>
  );
}

function defaultNamespace(namespaces: string[], nodes: KubeNode[]): string {
  const withWorkloads = new Set(nodes.filter((node) => isWorkload(node.kind)).map((node) => node.namespace));
  if (withWorkloads.has("default")) return "default";
  return namespaces.find((name) => withWorkloads.has(name)) ?? namespaces[0] ?? ALL_NAMESPACES;
}

/**
 * Tree rows that can open: namespace shells, workloads and pods. Every
 * namespace is listed when the tree is unscoped, so empty ones count too.
 */
function expandableKeys(snapshot: KubeSnapshot, namespace: string): string[] {
  const keys: string[] = [];
  for (const node of snapshot.nodes) {
    const workload = isWorkload(node.kind);
    if (!workload && node.kind !== "Pod") continue;
    if (namespace !== ALL_NAMESPACES && node.namespace !== namespace) continue;
    keys.push(`${workload ? "w" : "p"}:${node.id}`);
  }
  if (namespace === ALL_NAMESPACES) {
    for (const name of snapshot.namespaces) keys.push(`ns:${name}`);
  }
  return keys;
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

export default function KubernetesWorkspacePage() {
  // The status bar and this page resolve the picked cluster the same way:
  // a persisted pick, or the first discovered cluster until the user picks.
  const { selected: pickedCluster } = useClusterSwitcher();
  const selection = pickedCluster
    ? {
        id: pickedCluster.value,
        name: pickedCluster.name,
        endpoint: pickedCluster.endpoint,
        distro: pickedCluster.cluster?.distro ?? null,
      }
    : null;
  const [namespaceChoice, setNamespaceChoice] = useState<string | null>(null);
  const [selected, setSelected] = useState<KubeSelection | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [hiddenKinds, setHiddenKinds] = useState<Set<string>>(() => new Set(DEFAULT_HIDDEN_KINDS));
  const [hiddenFamilies, setHiddenFamilies] = useState<Set<KubeEdgeFamily>>(() => new Set());
  const search = useSearch();
  const setSearchQuery = search.setQuery;
  const [visible, setVisible] = useState(() => document.visibilityState === "visible");
  const [lastCluster, setLastCluster] = useState(selection?.id ?? "");
  const [initKey, setInitKey] = useState<string | null>(null);

  useEffect(() => {
    const sync = () => setVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, []);

  // A different cluster is a different graph: drop the namespace pick and
  // selection so nothing carries across clusters. Adjusting state during render
  // is React's pattern for this (rather than a cascading effect).
  const clusterKey = selection?.id ?? "";
  if (clusterKey !== lastCluster) {
    setLastCluster(clusterKey);
    setInitKey(null);
    setNamespaceChoice(null);
    setSelected(null);
    setExpanded(new Set());
    setSearchQuery("");
  }

  const custom = selection?.id.startsWith("custom:") ?? false;
  const snapshotQuery = useQuery({
    queryKey: queryKeys.kubeSnapshot(selection?.id ?? ""),
    queryFn: () =>
      getKubeSnapshot({
        endpoint: selection?.endpoint ?? "",
        context: custom ? null : (selection?.name ?? null),
        distro: custom ? null : (selection?.distro ?? null),
      }),
    enabled: Boolean(selection?.endpoint),
    staleTime: 10_000,
    retry: false,
    // The cluster changes outside the app too (kubectl apply). Poll while the
    // window is visible; the status bar probe handles reachability.
    refetchInterval: visible ? 30_000 : false,
  });
  const snapshot = snapshotQuery.data;
  const byId = useMemo(
    () => new Map(snapshot?.nodes.map((node) => [node.id, node]) ?? []),
    [snapshot?.nodes],
  );
  const namespace = namespaceChoice ?? defaultNamespace(snapshot?.namespaces ?? [], snapshot?.nodes ?? []);

  // Expand the current namespace and every workload once per cluster/namespace
  // arrival. Refetches (same key) must not fight a user's collapse.
  const arrivalsKey = snapshot ? `${clusterKey}:${namespace}` : null;
  if (snapshot && arrivalsKey !== initKey) {
    setInitKey(arrivalsKey);
    const next = new Set<string>();
    for (const name of snapshot.namespaces) next.add(`ns:${name}`);
    for (const node of snapshot.nodes) {
      if (isWorkload(node.kind)) next.add(`w:${node.id}`);
    }
    setExpanded(next);
  }

  // A refetch can remove the selected object (kubectl delete). Keep the
  // selection state, but stop highlighting something that no longer exists.
  const activeSelection = selected && byId.has(selected.id) ? selected : null;

  const reveal = (id: string) => {
    if (!snapshot) return;
    const node = byId.get(id);
    if (!node) return;
    setExpanded((previous) => {
      const next = new Set(previous);
      next.add(`ns:${node.namespace}`);
      const owner = workloadOfPod(id, snapshot.edges);
      if (owner) next.add(`w:${owner}`);
      if (node.kind === "Pod") next.add(`p:${node.id}`);
      return next;
    });
  };

  const selectNode = (next: KubeSelection) => {
    setSelected(next);
    reveal(next.id);
  };

  const selectNamespace = (value: string) => {
    setNamespaceChoice(value);
    setSelected(null);
    setSearchQuery("");
  };

  const toggle = (key: string) => {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const shownFamilies = ALL_FAMILIES.filter((family) => !hiddenFamilies.has(family));
  const scoped = useMemo(
    () =>
      (snapshot?.nodes ?? []).filter((node) => namespace === ALL_NAMESPACES || node.namespace === namespace),
    [snapshot?.nodes, namespace],
  );
  // Only the types the current namespace actually has are offered.
  const presentKinds = KIND_ORDER.filter((kind) => scoped.some((node) => node.kind === kind));
  const shownKinds = presentKinds.filter((kind) => !hiddenKinds.has(kind));
  const defaultKinds = presentKinds.filter((kind) => DEFAULT_KINDS.includes(kind));

  const showKinds = (kinds: string[]) => {
    // Types absent from this namespace keep their setting.
    setHiddenKinds((previous) => {
      const next = new Set(previous);
      for (const kind of presentKinds) {
        if (kinds.includes(kind)) next.delete(kind);
        else next.add(kind);
      }
      return next;
    });
    const selectedKind = selected ? byId.get(selected.id)?.kind : undefined;
    if (selectedKind && !kinds.includes(selectedKind)) setSelected(null);
  };

  const showFamilies = (families: KubeEdgeFamily[]) => {
    setHiddenFamilies(new Set(ALL_FAMILIES.filter((family) => !families.includes(family))));
  };

  // Every key the tree can expand in the current scope. The header toggle
  // compares against these to decide whether it expands or collapses.
  const expandable = useMemo(
    () => (snapshot ? expandableKeys(snapshot, namespace) : []),
    [snapshot, namespace],
  );
  const allExpanded = expandable.length > 0 && expandable.every((key) => expanded.has(key));

  const toggleAll = () => {
    setExpanded((previous) => {
      const next = new Set(previous);
      for (const key of expandable) {
        if (allExpanded) next.delete(key);
        else next.add(key);
      }
      return next;
    });
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelected(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const workloads = scoped.filter((node) => isWorkload(node.kind));
  const pods = scoped.filter((node) => node.kind === "Pod");
  // Completed Job pods are done, not unready.
  const livePods = pods.filter((node) => node.state !== "Succeeded");
  const readyPods = livePods.filter(isPodReady).length;
  const clusterLabel = selection?.name ?? "No cluster";

  const namespaceOptions = [
    { value: ALL_NAMESPACES, label: "All namespaces" },
    ...(snapshot?.namespaces ?? []).map((name) => ({ value: name, label: name })),
  ];

  const body = (() => {
    if (!selection) {
      return (
        <div className="k8s-fill-empty">
          <Empty description="Select a Kubernetes cluster in the status bar" />
        </div>
      );
    }
    if (!selection.endpoint) {
      return (
        <div className="k8s-fill-empty">
          <Empty description="This cluster is stopped. Start it, then refresh." />
        </div>
      );
    }
    if (snapshotQuery.isLoading) {
      return (
        <div className="k8s-fill-empty">
          <Spin />
        </div>
      );
    }
    if (snapshotQuery.isError && !snapshot) {
      return (
        <div className="k8s-fill-empty">
          <Result
            status="warning"
            title="Snapshot unavailable"
            subTitle={
              isAbortError(snapshotQuery.error)
                ? "The cluster did not answer in time."
                : snapshotQuery.error.message
            }
            extra={
              <Button icon={<ReloadOutlined />} onClick={() => void snapshotQuery.refetch()}>
                Retry
              </Button>
            }
          />
        </div>
      );
    }
    if (!snapshot) {
      return (
        <div className="k8s-fill-empty">
          <Empty description="No snapshot" />
        </div>
      );
    }
    return (
      <div className="k8s-workspace">
        <section className="k8s-panel k8s-graph-card">
          <div className="k8s-panel-head">
            <h2>Relationships</h2>
            <span className="k8s-hint">
              {namespace === ALL_NAMESPACES
                ? `scope: all namespaces · ${scoped.length} objects`
                : `${namespace} · ${scoped.length} objects`}
            </span>
            {snapshot.warnings.length ? (
              <Tooltip
                title={
                  <div className="k8s-warn-list">
                    {snapshot.warnings.map((warning) => (
                      <div key={warning}>{warning}</div>
                    ))}
                  </div>
                }
              >
                <span className="k8s-warn">
                  <WarningOutlined /> {snapshot.warnings.length}
                </span>
              </Tooltip>
            ) : null}
            <span className="spacer" />
            <Select
              mode="multiple"
              size="small"
              className="k8s-filter"
              aria-label="Relations shown"
              value={shownFamilies}
              onChange={showFamilies}
              popupRender={filterActions(ALL_FAMILIES, ALL_FAMILIES, shownFamilies, showFamilies)}
              options={FAMILY_LEGEND.map((item) => ({
                value: item.family,
                label: item.label,
                title: item.title,
              }))}
              optionRender={(option) => (
                <span className="k8s-filter-option">
                  <span className={`k8s-swatch ${option.value}`} />
                  {option.label}
                </span>
              )}
              showSearch={false}
              maxTagCount={0}
              maxTagPlaceholder={(omitted) => `Relations ${omitted.length}/${FAMILY_LEGEND.length}`}
              placeholder={`Relations 0/${FAMILY_LEGEND.length}`}
              popupMatchSelectWidth={180}
            />
            <Select
              mode="multiple"
              size="small"
              className="k8s-filter"
              aria-label="Object types shown"
              value={shownKinds}
              onChange={showKinds}
              popupRender={filterActions(presentKinds, defaultKinds, shownKinds, showKinds)}
              options={presentKinds.map((kind) => ({ value: kind, label: kindLabel(kind) }))}
              optionRender={(option) => (
                <span className="k8s-filter-option">
                  <KubeKindIcon kind={String(option.value)} color={kindColor(String(option.value))} />
                  {option.label}
                </span>
              )}
              showSearch={false}
              maxTagCount={0}
              maxTagPlaceholder={(omitted) => `Types ${omitted.length}/${presentKinds.length}`}
              placeholder={`Types 0/${presentKinds.length}`}
              popupMatchSelectWidth={240}
              listHeight={480}
            />
          </div>
          <div className="k8s-panel-body">
            <KubeGraph
              snapshot={snapshot}
              namespace={namespace}
              hiddenKinds={hiddenKinds}
              hiddenFamilies={hiddenFamilies}
              selectedId={activeSelection?.id ?? null}
              onSelect={(id) => selectNode({ id, container: null })}
            />
          </div>
        </section>

        <section className="k8s-panel k8s-tree-card">
          <div className="k8s-panel-head">
            <h2>Objects</h2>
            <span className="k8s-hint">
              {pods.length} pods · {workloads.length} workloads
            </span>
            <span className="spacer" />
            <Tooltip title={allExpanded ? "Collapse all" : "Expand all"}>
              <Button
                type="text"
                size="small"
                aria-label={allExpanded ? "Collapse all" : "Expand all"}
                aria-pressed={allExpanded}
                icon={allExpanded ? <ShrinkOutlined /> : <ExpandAltOutlined />}
                disabled={expandable.length === 0}
                onClick={toggleAll}
              />
            </Tooltip>
          </div>
          <div className="k8s-panel-body">
            <KubeTree
              snapshot={snapshot}
              namespace={namespace}
              namespaces={snapshot.namespaces}
              search={search}
              selected={activeSelection}
              expanded={expanded}
              onToggle={toggle}
              onSelect={selectNode}
            />
          </div>
        </section>
      </div>
    );
  })();

  return (
    <div className="k8s-page">
      <div className="k8s-head">
        <div className="k8s-title">
          <span className="k8s-sub">
            {clusterLabel}
            {pods.length ? (
              <>
                {" · "}
                <span className={readyPods < livePods.length ? "k8s-attention" : undefined}>
                  {readyPods}/{livePods.length} pods ready
                </span>
              </>
            ) : null}
          </span>
        </div>
        <span className="spacer" />
        <Select
          value={namespace}
          onChange={(value) => selectNamespace(String(value))}
          options={namespaceOptions}
          style={{ width: 190 }}
          aria-label="Namespace"
          showSearch
          disabled={!snapshot}
        />
        <SearchInput {...search.inputProps} placeholder="Search objects" style={{ width: 260 }} />
        <Tooltip title="Refresh snapshot">
          <Button
            type="text"
            aria-label="Refresh snapshot"
            icon={<ReloadOutlined />}
            loading={snapshotQuery.isFetching}
            disabled={!selection?.endpoint}
            onClick={() => void snapshotQuery.refetch()}
          />
        </Tooltip>
      </div>
      {body}
    </div>
  );
}
