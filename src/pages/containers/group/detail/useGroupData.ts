import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { queryKeys } from "../../../../lib/queryClient";
import { getComposeProject, listContainers, metricsLatest } from "../../../../services/tauriApi";
import type { ContainerStats } from "../../../../types/docker";
import { useImages, useInspects } from "../hooks";
import {
  activeProfiles as activeProfilesOf,
  filesOf,
  groupByService,
  servicesOf,
  svcState,
  workdirOf,
} from "../model";
import { STATS_INTERVAL_MS } from "./model";

export function useGroupData(project: string, tab: string) {
  const containersQuery = useQuery({
    queryKey: queryKeys.containers(true),
    queryFn: () => listContainers(true),
  });

  const containers = useMemo(
    () => (containersQuery.data ?? []).filter((ctr) => ctr.composeProject === project),
    [containersQuery.data, project],
  );

  const workdir = workdirOf(containers[0]);
  const files = useMemo(() => filesOf(containers[0]), [containers]);

  const composeQuery = useQuery({
    queryKey: [...queryKeys.composeProject(workdir ?? ""), project] as const,
    queryFn: () => getComposeProject(workdir as string, files),
    enabled: Boolean(workdir && files.length),
    staleTime: 15_000,
  });
  const config = composeQuery.data;

  const services = useMemo(() => servicesOf(config?.config), [config]);
  const activeProfiles = useMemo(() => activeProfilesOf(services, containers), [services, containers]);
  const byService = useMemo(() => groupByService(containers), [containers]);

  const statsQuery = useQuery({
    queryKey: queryKeys.containerStats(),
    queryFn: () => metricsLatest(),
    refetchInterval: STATS_INTERVAL_MS,
    enabled: containers.length > 0,
  });

  const inspectById = useInspects(containers, tab === "info" || tab === "env");
  const imageById = useImages(inspectById, tab === "env");

  const statsById = useMemo(() => {
    const ids = new Set(
      containers.filter((ctr) => ctr.state === "running" || ctr.state === "paused").map((ctr) => ctr.id),
    );
    const map = new Map<string, ContainerStats>();
    for (const stat of statsQuery.data ?? []) if (ids.has(stat.id)) map.set(stat.id, stat);
    return map;
  }, [statsQuery.data, containers]);

  const states = useMemo(() => {
    const map = new Map<string, string>();
    for (const ctr of containers) map.set(ctr.id, ctr.state);
    return map;
  }, [containers]);

  const serviceStates = useMemo(() => {
    const map = new Map<string, ReturnType<typeof svcState>>();
    for (const svc of services) map.set(svc.name, svcState(svc.name, containers));
    return map;
  }, [services, containers]);

  return {
    containersQuery,
    containers,
    workdir,
    files,
    composeQuery,
    config,
    services,
    activeProfiles,
    byService,
    inspectById,
    imageById,
    statsById,
    states,
    serviceStates,
  };
}
