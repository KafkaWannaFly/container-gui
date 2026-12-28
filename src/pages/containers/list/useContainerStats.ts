import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { queryKeys } from "../../../lib/queryClient";
import { metricsLatest } from "../../../services/tauriApi";
import type { ContainerStats, ContainerSummary } from "../../../types/docker";
import { STATS_INTERVAL_MS, sumStats } from "./model";

export function useContainerStats(data: ContainerSummary[] | undefined) {
  const liveIds = useMemo(
    () => new Set((data ?? []).filter((c) => c.state === "running" || c.state === "paused").map((c) => c.id)),
    [data],
  );

  const stats = useQuery({
    queryKey: queryKeys.containerStats(),
    queryFn: () => metricsLatest(),
    refetchInterval: STATS_INTERVAL_MS,
    enabled: liveIds.size > 0,
  });

  // A disabled query keeps its last result, and the sampler can lag a stop by
  // one tick; only count samples for containers that are live right now.
  const liveStats = useMemo(
    () => (stats.data ? stats.data.filter((item) => liveIds.has(item.id)) : undefined),
    [stats.data, liveIds],
  );

  const statsById = useMemo(() => {
    const map = new Map<string, ContainerStats>();
    for (const item of liveStats ?? []) map.set(item.id, item);
    return map;
  }, [liveStats]);

  const totals = useMemo(() => sumStats(liveStats ?? []), [liveStats]);
  // Nothing live means the totals are known to be zero, sampled or not.
  const haveTotals = liveStats !== undefined || (data !== undefined && liveIds.size === 0);

  return { statsById, totals, haveTotals };
}
