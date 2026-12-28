import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";
import { queryKeys } from "../lib/queryClient";
import { listKubeClusters, probeKubeCluster } from "../services/tauriApi";
import { useClusterLifecycleStore } from "../stores/clusterLifecycleStore";
import { type ClusterSelection, customClusterId, useKubernetesStore } from "../stores/kubernetesStore";
import type { KubeCluster, KubeProbeRequest, KubeStatus } from "../types/kubernetes";

const PROBE_STALE_MS = 30_000;
/** The selected cluster is re-probed on this interval so the status bar dot
 * and the Start/Stop buttons follow a cluster started or stopped elsewhere.
 * Paused while the window is hidden. */
const SELECTED_POLL_MS = 15_000;
/** Faster cadence while the selected cluster is starting, so the spinner
 * clears as soon as the API server answers. */
const STARTING_POLL_MS = 3_000;

export interface ClusterOption {
  value: string;
  label: string;
  name: string;
  endpoint: string;
  reachable: boolean;
  /** Discovered cluster; null for an endpoint typed in by the user. */
  cluster: KubeCluster | null;
}

interface Entry {
  id: string;
  endpoint: string;
  cluster: KubeCluster | null;
}

function probeRequest(entry: Entry): KubeProbeRequest {
  return {
    endpoint: entry.endpoint,
    context: entry.cluster?.name ?? null,
    distro: entry.cluster?.distro ?? null,
  };
}

/** Rebuild a cluster record for the persisted pick when discovery hasn't
 * listed it (e.g. a WSL cluster before any full scan). Details remembered in
 * the selection win; older picks recover what their id encodes. */
function clusterFromSelection(selection: ClusterSelection): KubeCluster | null {
  const base = {
    id: selection.id,
    name: selection.name,
    endpoint: selection.endpoint,
    provider: selection.profile ? "minikube" : "other",
    profile: selection.profile ?? null,
  };
  if (selection.source) {
    return { ...base, source: selection.source, distro: selection.distro ?? null };
  }
  const wsl = /^wsl:([^:]+):/.exec(selection.id);
  if (wsl) return { ...base, source: "wsl", distro: wsl[1] ?? null };
  if (selection.id.startsWith("windows:")) return { ...base, source: "windows", distro: null };
  return null;
}

/**
 * Cluster list and picking shared by the Settings card and the status bar
 * drop-up. Both read and write the pick through `useKubernetesStore`, so
 * they always show the same cluster. Picking is app-local: kubeconfig files
 * are never rewritten.
 *
 * Discovery is Windows-only until the user opens the cluster list or asks
 * for a scan: WSL reads go through the \\wsl.localhost share and would boot
 * every stopped distro at launch otherwise.
 */
export function useClusterSwitcher() {
  const queryClient = useQueryClient();
  const selection = useKubernetesStore((state) => state.selection);
  const setSelection = useKubernetesStore((state) => state.select);
  const customEndpoints = useKubernetesStore((state) => state.customEndpoints);
  const removedIds = useKubernetesStore((state) => state.removedIds);
  const wslScanned = useKubernetesStore((state) => state.wslScanned);
  const markWslScanned = useKubernetesStore((state) => state.markWslScanned);
  const startingId = useClusterLifecycleStore((state) =>
    state.pending?.action === "start" ? state.pending.id : null,
  );
  const markStarted = useClusterLifecycleStore((state) => state.markStarted);
  // Dropdown probes run only while this instance's dropdown is open.
  const [probing, setProbing] = useState(false);
  // No background polling while the window is hidden (tray).
  const [visible, setVisible] = useState(() => document.visibilityState === "visible");
  useEffect(() => {
    const sync = () => setVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, []);

  const clusters = useQuery({
    queryKey: queryKeys.kubeClusters(wslScanned),
    queryFn: () => listKubeClusters(wslScanned),
    staleTime: PROBE_STALE_MS,
    // A stopped minikube profile can have no endpoint yet, so the live
    // probe below is disabled for it. Re-scan on the same cadence while
    // that's the pick, so a cluster started in a terminal is noticed here.
    refetchInterval: (query) => {
      if (!visible || !selection) return false;
      const picked = query.state.data?.find((cluster) => cluster.id === selection.id);
      if (!picked || picked.endpoint !== "") return false;
      return startingId === picked.id ? STARTING_POLL_MS : SELECTED_POLL_MS;
    },
  });

  const entries = useMemo<Entry[]>(() => {
    const removed = new Set(removedIds);
    const list: Entry[] = [];
    for (const cluster of clusters.data ?? []) {
      if (!removed.has(cluster.id)) list.push({ id: cluster.id, endpoint: cluster.endpoint, cluster });
    }
    for (const endpoint of customEndpoints) {
      const id = customClusterId(endpoint);
      if (!removed.has(id) && !list.some((entry) => entry.endpoint === endpoint)) {
        list.push({ id, endpoint, cluster: null });
      }
    }
    // Restore the persisted pick even when discovery hasn't listed it yet,
    // so the status bar shows the right cluster without triggering a scan.
    if (selection && !list.some((entry) => entry.id === selection.id)) {
      list.unshift({
        id: selection.id,
        endpoint: selection.endpoint,
        cluster: clusterFromSelection(selection),
      });
    }
    return list;
  }, [clusters.data, customEndpoints, removedIds, selection]);

  const value =
    selection !== null && entries.some((entry) => entry.id === selection.id)
      ? selection.id
      : (entries[0]?.id ?? "");
  const selectedEntry = entries.find((entry) => entry.id === value) ?? null;

  // Live probe of the picked cluster: drives the status bar dot, the version
  // readout and the Start/Stop buttons without opening any dropdown. A
  // stopped minikube profile may have no endpoint yet — nothing to probe.
  // Probing a WSL cluster reads its kubeconfig through the share, which can
  // boot that one (user-picked) distro; polling pauses while hidden.
  const status = useQuery({
    queryKey: queryKeys.kubeProbe(value),
    queryFn: () => {
      if (!selectedEntry) throw new Error("No cluster selected");
      return probeKubeCluster(probeRequest(selectedEntry));
    },
    enabled: selectedEntry !== null && selectedEntry.endpoint !== "",
    staleTime: 5_000,
    retry: false,
    refetchInterval: visible ? (startingId === value ? STARTING_POLL_MS : SELECTED_POLL_MS) : false,
  });

  const selectedConnected = status.data?.state === "connected";
  useEffect(() => {
    if (selectedConnected && startingId === value) markStarted(value);
  }, [selectedConnected, startingId, value, markStarted]);

  // Reachability of every listed cluster, probed while the dropdown is open
  // (one probe per cluster, only for the open dropdown — not a background
  // fan-out).
  const probed = useQueries({
    queries: entries.map((entry) => ({
      queryKey: queryKeys.kubeProbe(entry.id),
      queryFn: () => probeKubeCluster(probeRequest(entry)),
      staleTime: PROBE_STALE_MS,
      retry: false,
      enabled: probing && entry.id !== value && entry.endpoint !== "",
    })),
    combine: (results) => results.map((probe) => probe.data ?? null),
  });

  const options = useMemo<ClusterOption[]>(() => {
    return entries.map((entry, index): ClusterOption => {
      const probe: KubeStatus | null = entry.id === value ? (status.data ?? null) : (probed[index] ?? null);
      const name = entry.cluster?.name ?? entry.endpoint;
      return {
        value: entry.id,
        label: `${name} · ${entry.endpoint}`,
        name,
        endpoint: entry.endpoint,
        reachable: probe?.state === "connected",
        cluster: entry.cluster,
      };
    });
  }, [entries, probed, value, status.data]);

  const selected = options.find((option) => option.value === value) ?? null;

  const onDropdownOpenChange = useCallback(
    (open: boolean) => {
      setProbing(open);
      // Opening the list is the user's go-ahead to read WSL shares; the
      // flag is shared so settings and status bar agree on the full list.
      if (open) markWslScanned();
    },
    [markWslScanned],
  );

  // Forget learned reachability so probes re-run; invalidate keeps the
  // always-active selected-cluster probe fetching instead of going stale.
  const resetProbes = useCallback(
    () => queryClient.invalidateQueries({ queryKey: [queryKeys.kubeProbe("")[0]] }),
    [queryClient],
  );

  // Explicit rescan (settings Scan button): include WSL this time.
  const rescan = useCallback(() => {
    markWslScanned();
    void resetProbes();
    void queryClient.invalidateQueries({ queryKey: [queryKeys.kubeClusters()[0]] });
  }, [markWslScanned, resetProbes, queryClient]);

  const switchTo = (next: string) => {
    const option = options.find((item) => item.value === next);
    if (!option) return;
    setSelection({
      id: option.value,
      name: option.name,
      endpoint: option.endpoint,
      ...(option.cluster?.source ? { source: option.cluster.source } : {}),
      distro: option.cluster?.distro ?? null,
      profile: option.cluster?.profile ?? null,
    });
  };

  return {
    options,
    value,
    selected,
    switchTo,
    onDropdownOpenChange,
    resetProbes,
    rescan,
    clusters,
    status,
  };
}
