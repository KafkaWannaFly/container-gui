import { useQuery } from "@tanstack/react-query";
import { useSize } from "ahooks";
import { Button, Empty, Result, Select, Spin, Tooltip } from "antd";
import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ExpandAltOutlined, ReloadOutlined, ShrinkOutlined, WarningOutlined } from "../../components/icons";
import { SearchInput, useSearch } from "../../components/ui";
import { useClusterSwitcher } from "../../hooks/useClusterSwitcher";
import { queryKeys } from "../../lib/queryClient";
import { getKubeSnapshot } from "../../services/tauriApi";
import { useKubernetesStore } from "../../stores/kubernetesStore";
import type { KubeEdgeFamily, KubeSnapshot } from "../../types/kubernetes";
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

/* The split-pane handle is a focusable, arrow-key-resizable ARIA separator. */
/* oxlint-disable jsx-a11y/prefer-tag-over-role */

const FAMILY_LEGEND: { family: KubeEdgeFamily; label: string; title: string }[] = [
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
// `default` exists in every cluster, so it is the start.
const DEFAULT_NAMESPACES = ["default"];

/** Namespaces Kubernetes creates for itself (kube-system, kube-public, kube-node-lease). */
const isSystemNamespace = (name: string) => name.startsWith("kube-");

/** Width of the draggable gutter between the graph and the tree. */
const SPLITTER_WIDTH = 12;
const MIN_TREE_WIDTH = 260;
const MIN_GRAPH_WIDTH = 320;
const KEYBOARD_RESIZE_STEP = 24;

/** Matches the old responsive default: clamp(300px, 26vw, 420px) within the workspace. */
function defaultTreeWidth(workspaceWidth: number): number {
  return Math.min(420, Math.max(300, workspaceWidth * 0.26));
}

function maxTreeWidth(workspaceWidth: number): number {
  return Math.max(MIN_TREE_WIDTH, workspaceWidth - MIN_GRAPH_WIDTH - SPLITTER_WIDTH);
}

function clampTreeWidth(width: number, workspaceWidth: number): number {
  return Math.min(maxTreeWidth(workspaceWidth), Math.max(MIN_TREE_WIDTH, width));
}

type FilterAction<T> = { label: string; next: T[]; disabled: boolean; pressed?: boolean };

/** Bulk actions under a filter's options. `extra` sits between All and Reset. */
function filterActions<T extends string>(
  all: T[],
  defaults: T[],
  value: T[],
  onChange: (next: T[]) => void,
  extra: FilterAction<T>[] = [],
) {
  const isDefault = value.length === defaults.length && defaults.every((item) => value.includes(item));
  const allShown = all.length > 0 && all.every((item) => value.includes(item));
  const actions: FilterAction<T>[] = [
    // Toggles everything: clears when all are shown, selects all otherwise.
    { label: "All", next: allShown ? [] : all, disabled: all.length === 0, pressed: allShown },
    ...extra,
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
            aria-pressed={action.pressed}
            onClick={() => onChange(action.next)}
          >
            {action.label}
          </Button>
        ))}
      </div>
    </>
  );
}

/**
 * Tree rows that can open: namespace shells, workloads and pods. Every
 * namespace is listed when the tree is unscoped, so empty ones count too.
 */
function expandableKeys(snapshot: KubeSnapshot, shown: string[], grouped: boolean): string[] {
  const keys: string[] = [];
  const scope = new Set(shown);
  for (const node of snapshot.nodes) {
    const workload = isWorkload(node.kind);
    if (!workload && node.kind !== "Pod") continue;
    if (!scope.has(node.namespace)) continue;
    keys.push(`${workload ? "w" : "p"}:${node.id}`);
  }
  if (grouped) {
    for (const name of shown) keys.push(`ns:${name}`);
  }
  return keys;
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
  // Filters live in the store so they survive leaving and returning to the page.
  const namespaceChoice = useKubernetesStore((state) =>
    selection ? (state.namespaces[selection.id] ?? DEFAULT_NAMESPACES) : DEFAULT_NAMESPACES,
  );
  const setNamespaces = useKubernetesStore((state) => state.setNamespaces);
  const storedHiddenKinds = useKubernetesStore((state) => state.hiddenKinds);
  const storedHiddenFamilies = useKubernetesStore((state) => state.hiddenFamilies);
  const setStoredHiddenKinds = useKubernetesStore((state) => state.setHiddenKinds);
  const setStoredHiddenFamilies = useKubernetesStore((state) => state.setHiddenFamilies);
  const storedTreeWidth = useKubernetesStore((state) => state.treeWidth);
  const setStoredTreeWidth = useKubernetesStore((state) => state.setTreeWidth);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const workspaceSize = useSize(workspaceRef);
  const workspaceWidth = workspaceSize?.width ?? 0;
  const layoutWidth = workspaceWidth > 0 ? workspaceWidth : 1400;
  const [dragTreeWidth, setDragTreeWidth] = useState<number | null>(null);
  const [resizing, setResizing] = useState(false);
  const resizeRef = useRef<{
    pointerId: number;
    startX: number;
    startWidth: number;
    currentWidth: number;
  } | null>(null);
  const treeWidth =
    dragTreeWidth ?? clampTreeWidth(storedTreeWidth ?? defaultTreeWidth(layoutWidth), layoutWidth);
  const [selected, setSelected] = useState<KubeSelection | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const hiddenKinds = useMemo(() => new Set(storedHiddenKinds ?? DEFAULT_HIDDEN_KINDS), [storedHiddenKinds]);
  const hiddenFamilies = useMemo(
    () => new Set(storedHiddenFamilies as KubeEdgeFamily[]),
    [storedHiddenFamilies],
  );
  const search = useSearch();
  const setSearchQuery = search.setQuery;
  const [visible, setVisible] = useState(() => document.visibilityState === "visible");
  const [lastCluster, setLastCluster] = useState(selection?.id ?? "");
  // Tree keys already opened once by default; new ones open on arrival.
  const [seen, setSeen] = useState<Set<string>>(new Set());
  const [seenAt, setSeenAt] = useState(0);

  useEffect(() => {
    const sync = () => setVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, []);

  // A different cluster is a different graph: drop the selection so nothing
  // carries across clusters (each cluster remembers its own namespace). Adjusting state during render
  // is React's pattern for this (rather than a cascading effect).
  const clusterKey = selection?.id ?? "";
  if (clusterKey !== lastCluster) {
    setLastCluster(clusterKey);
    setSeen(new Set());
    setSeenAt(0);
    setSelected(null);
    setExpanded(new Set());
    setSearchQuery("");
  }

  const custom = selection?.id.startsWith("custom:") ?? false;
  // Only the picked namespaces are sent back; ALL_NAMESPACES reads every
  // namespace, including ones created later.
  const allPicked = namespaceChoice.includes(ALL_NAMESPACES);
  const scope = useMemo(() => (allPicked ? null : [...namespaceChoice].sort()), [allPicked, namespaceChoice]);
  const snapshotQuery = useQuery({
    queryKey: queryKeys.kubeSnapshot(selection?.id ?? "", scope),
    queryFn: () =>
      getKubeSnapshot({
        endpoint: selection?.endpoint ?? "",
        context: custom ? null : (selection?.name ?? null),
        distro: custom ? null : (selection?.distro ?? null),
        namespaces: scope,
      }),
    enabled: Boolean(selection?.endpoint),
    // Keep the last graph (and the namespace list) on screen while another
    // namespace loads, but never across clusters.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === (selection?.id ?? "") ? previous : undefined,
    staleTime: 10_000,
    retry: false,
    // Changes arrive as `kubernetes://changed` (see useDockerEvents), and
    // snapshots are served from the backend's watch cache, so this poll is
    // cheap. It also keeps the backend watch alive while the page is visible;
    // a hidden page lets it stop after a few idle minutes.
    refetchInterval: visible ? 60_000 : false,
  });
  const snapshot = snapshotQuery.data;
  const byId = useMemo(
    () => new Map(snapshot?.nodes.map((node) => [node.id, node]) ?? []),
    [snapshot?.nodes],
  );
  // Namespaces and workloads open the first time they appear (first load,
  // another namespace, or a new Deployment). Anything the user collapsed
  // stays collapsed across refetches and namespace switches.
  if (snapshot && !snapshotQuery.isPlaceholderData && snapshotQuery.dataUpdatedAt !== seenAt) {
    setSeenAt(snapshotQuery.dataUpdatedAt);
    const fresh = [
      ...snapshot.namespaces.map((name) => `ns:${name}`),
      ...snapshot.nodes.filter((node) => isWorkload(node.kind)).map((node) => `w:${node.id}`),
    ].filter((key) => !seen.has(key));
    if (fresh.length) {
      setSeen(new Set([...seen, ...fresh]));
      setExpanded((previous) => new Set([...previous, ...fresh]));
    }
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

  const allNamespaces = snapshot?.namespaces ?? [];
  const shownNamespaces = allPicked
    ? allNamespaces
    : namespaceChoice.filter((name) => !snapshot || allNamespaces.includes(name));
  const grouped = allPicked || shownNamespaces.length > 1;

  // Toggles the system namespaces: removes them when all are shown, adds them otherwise.
  const systemNamespaces = allNamespaces.filter(isSystemNamespace);
  const systemShown =
    systemNamespaces.length > 0 && systemNamespaces.every((name) => shownNamespaces.includes(name));
  const systemAction = {
    label: "System",
    next: systemShown
      ? shownNamespaces.filter((name) => !isSystemNamespace(name))
      : [...new Set([...shownNamespaces, ...systemNamespaces])],
    disabled: systemNamespaces.length === 0,
    pressed: systemShown,
  };

  const selectNamespaces = (values: string[]) => {
    const all = allNamespaces.length > 1 && allNamespaces.every((name) => values.includes(name));
    if (selection) setNamespaces(selection.id, all ? [ALL_NAMESPACES] : values);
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
  const scoped = useMemo(() => {
    const shown = new Set(shownNamespaces);
    return (snapshot?.nodes ?? []).filter((node) => shown.has(node.namespace));
  }, [snapshot?.nodes, shownNamespaces]);
  // Only the types the current namespace actually has are offered.
  const presentKinds = KIND_ORDER.filter((kind) => scoped.some((node) => node.kind === kind));
  const shownKinds = presentKinds.filter((kind) => !hiddenKinds.has(kind));
  const defaultKinds = presentKinds.filter((kind) => DEFAULT_KINDS.includes(kind));

  const showKinds = (kinds: string[]) => {
    // Types absent from this namespace keep their setting.
    const next = new Set(hiddenKinds);
    for (const kind of presentKinds) {
      if (kinds.includes(kind)) next.delete(kind);
      else next.add(kind);
    }
    setStoredHiddenKinds([...next]);
    const selectedKind = selected ? byId.get(selected.id)?.kind : undefined;
    if (selectedKind && !kinds.includes(selectedKind)) setSelected(null);
  };

  const showFamilies = (families: KubeEdgeFamily[]) => {
    setStoredHiddenFamilies(ALL_FAMILIES.filter((family) => !families.includes(family)));
  };

  // Every key the tree can expand in the current scope. The header toggle
  // compares against these to decide whether it expands or collapses.
  const expandable = useMemo(
    () => (snapshot ? expandableKeys(snapshot, shownNamespaces, grouped) : []),
    [snapshot, shownNamespaces, grouped],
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

  const startResize = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    resizeRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startWidth: treeWidth,
      currentWidth: treeWidth,
    };
    setResizing(true);
    setDragTreeWidth(treeWidth);
  };

  const moveResize = (event: PointerEvent<HTMLDivElement>) => {
    const drag = resizeRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    // Dragging left widens the tree on the right.
    const next = clampTreeWidth(drag.startWidth + drag.startX - event.clientX, layoutWidth);
    drag.currentWidth = next;
    setDragTreeWidth(next);
  };

  const endResize = (event: PointerEvent<HTMLDivElement>) => {
    const drag = resizeRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    resizeRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setResizing(false);
    setDragTreeWidth(null);
    setStoredTreeWidth(drag.currentWidth);
  };

  const handleResizeKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? KEYBOARD_RESIZE_STEP * 2 : KEYBOARD_RESIZE_STEP;
    let next: number;
    switch (event.key) {
      case "ArrowLeft":
        next = treeWidth + step;
        break;
      case "ArrowRight":
        next = treeWidth - step;
        break;
      case "Home":
        next = MIN_TREE_WIDTH;
        break;
      case "End":
        next = maxTreeWidth(layoutWidth);
        break;
      default:
        return;
    }
    event.preventDefault();
    setStoredTreeWidth(clampTreeWidth(next, layoutWidth));
  };

  const workloads = scoped.filter((node) => isWorkload(node.kind));
  const pods = scoped.filter((node) => node.kind === "Pod");
  // Completed Job pods are done, not unready.
  const livePods = pods.filter((node) => node.state !== "Succeeded");
  const readyPods = livePods.filter(isPodReady).length;
  const clusterLabel = selection?.name ?? "No cluster";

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
    if (snapshotQuery.isError && !snapshotQuery.isFetching) {
      return (
        <div className="k8s-fill-empty">
          <Result
            status="warning"
            title="Snapshot unavailable"
            subTitle={snapshotQuery.error.message}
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
      <div
        ref={workspaceRef}
        className={resizing ? "k8s-workspace resizing" : "k8s-workspace"}
        style={{ "--k8s-tree-width": `${treeWidth}px` } as CSSProperties}
      >
        <section className="k8s-panel k8s-graph-card">
          <div className="k8s-panel-head">
            <h2>Relationships</h2>
            <span className="k8s-hint">
              {allPicked
                ? `scope: all namespaces · ${scoped.length} objects`
                : shownNamespaces.length === 1
                  ? `${shownNamespaces[0]} · ${scoped.length} objects`
                  : `${shownNamespaces.length} namespaces · ${scoped.length} objects`}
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
              namespaces={shownNamespaces}
              grouped={grouped}
              hiddenKinds={hiddenKinds}
              hiddenFamilies={hiddenFamilies}
              selectedId={activeSelection?.id ?? null}
              onSelect={(id) => selectNode({ id, container: null })}
              onClear={() => setSelected(null)}
            />
          </div>
        </section>

        <div
          role="separator"
          className="k8s-splitter"
          aria-orientation="vertical"
          aria-label="Resize relationships graph and objects tree"
          aria-valuemin={MIN_TREE_WIDTH}
          aria-valuemax={Math.round(maxTreeWidth(layoutWidth))}
          aria-valuenow={Math.round(treeWidth)}
          // A focusable separator is an interactive ARIA widget; keyboard resizing needs tabIndex.
          // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
          tabIndex={0}
          title="Drag to resize · double-click to reset"
          onPointerDown={startResize}
          onPointerMove={moveResize}
          onPointerUp={endResize}
          onPointerCancel={endResize}
          onDoubleClick={() => setStoredTreeWidth(null)}
          onKeyDown={handleResizeKey}
        />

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
              namespaces={shownNamespaces}
              grouped={grouped}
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
          mode="multiple"
          className="k8s-filter"
          value={shownNamespaces}
          onChange={selectNamespaces}
          popupRender={filterActions(allNamespaces, DEFAULT_NAMESPACES, shownNamespaces, selectNamespaces, [
            systemAction,
          ])}
          options={allNamespaces.map((name) => ({ value: name, label: name }))}
          maxTagCount={0}
          maxTagPlaceholder={(omitted) =>
            allPicked
              ? "All namespaces"
              : omitted.length === 1
                ? String(omitted[0]?.value)
                : `Namespaces ${omitted.length}/${allNamespaces.length}`
          }
          placeholder={`Namespaces 0/${allNamespaces.length}`}
          popupMatchSelectWidth={240}
          listHeight={480}
          style={{ width: 190 }}
          aria-label="Namespaces shown"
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
