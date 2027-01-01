import { useQuery } from "@tanstack/react-query";
import { type Dispatch, type SetStateAction, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useSearch } from "../../../components/ui";
import { useClusterSwitcher } from "../../../hooks/useClusterSwitcher";
import { queryKeys } from "../../../lib/queryClient";
import { getKubeSnapshot } from "../../../services/tauriApi";
import { useKubernetesStore } from "../../../stores/kubernetesStore";
import type { KubeNode, KubeSnapshot } from "../../../types/kubernetes";
import {
  ALL_NAMESPACES,
  DEFAULT_KINDS,
  KIND_ORDER,
  type KubeSelection,
  isPodReady,
  isWorkload,
  kubeDetailPath,
  workloadOfPod,
} from "../model";
import { DEFAULT_HIDDEN_KINDS, DEFAULT_NAMESPACES, expandableKeys, isSystemNamespace } from "./helpers";

export type ClusterSelection = {
  id: string;
  name: string;
  endpoint: string | null;
  distro: string | null;
};

function useKubeSnapshotQuery(
  selection: ClusterSelection | null,
  allPicked: boolean,
  namespaceChoice: string[],
) {
  const [visible, setVisible] = useState(() => document.visibilityState === "visible");

  useEffect(() => {
    const sync = () => setVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, []);

  const custom = selection?.id.startsWith("custom:") ?? false;
  const scope = useMemo(
    () => (allPicked ? null : [...namespaceChoice].toSorted()),
    [allPicked, namespaceChoice],
  );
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
    // A failed snapshot has no cached data for React Query to fall back on,
    // so remounting the page would normally retry from scratch. Keep the
    // error until the cluster changes, an event invalidates it, or the user
    // retries/refreshes explicitly.
    retryOnMount: false,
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

  return { snapshotQuery, snapshot, byId };
}

function useScopeFilters({
  selection,
  snapshot,
  byId,
  namespaceChoice,
  allPicked,
  selected,
  onClearSelection,
  onClearSearch,
}: {
  selection: ClusterSelection | null;
  snapshot: KubeSnapshot | undefined;
  byId: Map<string, KubeNode>;
  namespaceChoice: string[];
  allPicked: boolean;
  selected: KubeSelection | null;
  onClearSelection: () => void;
  onClearSearch: () => void;
}) {
  const setNamespaces = useKubernetesStore((state) => state.setNamespaces);
  const storedHiddenKinds = useKubernetesStore((state) => state.hiddenKinds);
  const setStoredHiddenKinds = useKubernetesStore((state) => state.setHiddenKinds);
  const hiddenKinds = useMemo(() => new Set(storedHiddenKinds ?? DEFAULT_HIDDEN_KINDS), [storedHiddenKinds]);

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
    onClearSelection();
    onClearSearch();
  };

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
    if (selectedKind && !kinds.includes(selectedKind)) onClearSelection();
  };

  const workloads = scoped.filter((node) => isWorkload(node.kind));
  const pods = scoped.filter((node) => node.kind === "Pod");
  // Completed Job pods are done, not unready.
  const livePods = pods.filter((node) => node.state !== "Succeeded");
  const readyPods = livePods.filter(isPodReady).length;

  return {
    hiddenKinds,
    allNamespaces,
    shownNamespaces,
    grouped,
    systemAction,
    scoped,
    presentKinds,
    shownKinds,
    defaultKinds,
    workloads,
    pods,
    livePods,
    readyPods,
    selectNamespaces,
    showKinds,
  };
}

function useTreeExpansion({
  snapshot,
  byId,
  shownNamespaces,
  grouped,
  expanded,
  setExpanded,
}: {
  snapshot: KubeSnapshot | undefined;
  byId: Map<string, KubeNode>;
  shownNamespaces: string[];
  grouped: boolean;
  expanded: Set<string>;
  setExpanded: Dispatch<SetStateAction<Set<string>>>;
}) {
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

  const toggle = (key: string) => {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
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

  return { reveal, toggle, expandable, allExpanded, toggleAll };
}

export function useWorkspaceState() {
  const navigate = useNavigate();
  // The status bar and this page resolve the picked cluster the same way:
  // a persisted pick, or the first discovered cluster until the user picks.
  const { selected: pickedCluster } = useClusterSwitcher();
  const selection: ClusterSelection | null = pickedCluster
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
  const [selected, setSelected] = useState<KubeSelection | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const search = useSearch();
  const setSearchQuery = search.setQuery;
  const [lastCluster, setLastCluster] = useState(selection?.id ?? "");
  // Tree keys already opened once by default; new ones open on arrival.
  const [seen, setSeen] = useState<Set<string>>(new Set());
  const [seenAt, setSeenAt] = useState(0);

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

  // Only the picked namespaces are sent back; ALL_NAMESPACES reads every
  // namespace, including ones created later.
  const allPicked = namespaceChoice.includes(ALL_NAMESPACES);
  const { snapshotQuery, snapshot, byId } = useKubeSnapshotQuery(selection, allPicked, namespaceChoice);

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

  const filters = useScopeFilters({
    selection,
    snapshot,
    byId,
    namespaceChoice,
    allPicked,
    selected,
    onClearSelection: () => setSelected(null),
    onClearSearch: () => setSearchQuery(""),
  });

  const openDetail = (target: {
    kind: string;
    namespace: string | null;
    name: string;
    container?: string | null;
  }) => {
    void navigate(
      kubeDetailPath(target.kind, target.namespace, target.name, {
        ...(target.container ? { tab: "containers" } : {}),
        ...(target.container !== undefined ? { container: target.container } : {}),
      }),
    );
  };

  const { reveal, toggle, expandable, allExpanded, toggleAll } = useTreeExpansion({
    snapshot,
    byId,
    shownNamespaces: filters.shownNamespaces,
    grouped: filters.grouped,
    expanded,
    setExpanded,
  });

  const selectNode = (next: KubeSelection) => {
    setSelected(next);
    reveal(next.id);
  };

  return {
    selection,
    snapshotQuery,
    snapshot,
    search,
    expanded,
    activeSelection,
    allPicked,
    expandable,
    allExpanded,
    clusterLabel: selection?.name ?? "No cluster",
    ...filters,
    setSelected,
    openDetail,
    selectNode,
    toggle,
    toggleAll,
  };
}
