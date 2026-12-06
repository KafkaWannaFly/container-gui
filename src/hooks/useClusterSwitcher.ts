import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { queryKeys } from "../lib/queryClient";
import { listKubeClusters, probeKubeCluster } from "../services/tauriApi";
import { customClusterId, useKubernetesStore } from "../stores/kubernetesStore";
import type { KubeCluster, KubeProbeRequest, KubeStatus } from "../types/kubernetes";

const PROBE_STALE_MS = 30_000;
/** The selected cluster is re-probed on this interval so the status bar dot
 * and the Start/Stop buttons follow a cluster started or stopped elsewhere. */
const SELECTED_POLL_MS = 15_000;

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

/**
 * Cluster list and picking shared by the Settings card and the status bar
 * drop-up. Both read and write the pick through `useKubernetesStore`, so
 * they always show the same cluster. Picking is app-local: kubeconfig files
 * are never rewritten.
 */
export function useClusterSwitcher() {
  const queryClient = useQueryClient();
  const selection = useKubernetesStore((state) => state.selection);
  const setSelection = useKubernetesStore((state) => state.select);
  const customEndpoints = useKubernetesStore((state) => state.customEndpoints);
  const removedIds = useKubernetesStore((state) => state.removedIds);
  // Dropdown probes run only while this instance's dropdown is open.
  const [probing, setProbing] = useState(false);

  const clusters = useQuery({
    queryKey: queryKeys.kubeClusters(),
    queryFn: listKubeClusters,
    staleTime: PROBE_STALE_MS,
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
    return list;
  }, [clusters.data, customEndpoints, removedIds]);

  const value =
    selection !== null && entries.some((entry) => entry.id === selection.id)
      ? selection.id
      : (entries[0]?.id ?? "");
  const selectedEntry = entries.find((entry) => entry.id === value) ?? null;

  // Live probe of the picked cluster: drives the status bar dot, the version
  // readout and the Start/Stop buttons without opening any dropdown. A
  // stopped minikube profile may have no endpoint yet — nothing to probe.
  const status = useQuery({
    queryKey: queryKeys.kubeProbe(value),
    queryFn: () => probeKubeCluster(probeRequest(selectedEntry as Entry)),
    enabled: selectedEntry !== null && selectedEntry.endpoint !== "",
    staleTime: 5_000,
    retry: false,
    refetchInterval: SELECTED_POLL_MS,
  });

  // Reachability of every listed cluster, probed while the dropdown is open.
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
      const probe: KubeStatus | null = entry.id === value ? (status.data ?? null) : probed[index];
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

  const onDropdownOpenChange = useCallback((open: boolean) => setProbing(open), []);

  // Forget learned reachability so probes re-run; invalidate keeps the
  // always-active selected-cluster probe fetching instead of going stale.
  const resetProbes = useCallback(
    () => queryClient.invalidateQueries({ queryKey: [queryKeys.kubeProbe("")[0]] }),
    [queryClient],
  );

  const switchTo = (next: string) => {
    const option = options.find((item) => item.value === next);
    if (option) setSelection({ id: option.value, name: option.name, endpoint: option.endpoint });
  };

  return {
    options,
    value,
    selected,
    switchTo,
    onDropdownOpenChange,
    resetProbes,
    clusters,
    status,
  };
}
