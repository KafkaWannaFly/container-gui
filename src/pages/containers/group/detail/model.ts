import type { ContainerStats, ContainerSummary } from "../../../../types/docker";
import { impactOf, type ServiceInfo } from "../model";

export const STATS_INTERVAL_MS = 2_000;

export function groupHealth(running: number, total: number): [string, string] {
  return running === total
    ? ["green", "all running"]
    : running === 0
      ? ["coral", "stopped"]
      : ["amber", "degraded"];
}

export function groupMetrics(
  containers: ContainerSummary[],
  statsById: Map<string, ContainerStats>,
): { cpu: number; memory: number; top: { name: string; memory: number } | null } {
  const cpu = [...statsById.values()].reduce((sum, stat) => sum + (stat.cpuPercent ?? 0), 0);
  const memory = [...statsById.values()].reduce((sum, stat) => sum + stat.memoryUsage, 0);
  const top = containers.reduce<{ name: string; memory: number } | null>((best, ctr) => {
    const stat = statsById.get(ctr.id);
    if (!stat) return best;
    const name = (ctr.names[0] ?? "").replace(/^\//, "");
    return !best || stat.memoryUsage > best.memory ? { name, memory: stat.memoryUsage } : best;
  }, null);
  return { cpu, memory, top };
}

export function dependentHits(
  ctr: ContainerSummary,
  containers: ContainerSummary[],
  services: ServiceInfo[],
  states: Map<string, string>,
) {
  const service = ctr.composeService;
  if (!service) return [];
  const siblingsUp = containers.some(
    (x) => x.composeService === service && x.id !== ctr.id && states.get(x.id) === "running",
  );
  return siblingsUp
    ? []
    : impactOf(service, services).filter((dep) =>
        containers.some((x) => x.composeService === dep.name && states.get(x.id) !== "exited"),
      );
}

export function hasOrphanContainers(containers: ContainerSummary[], services: ServiceInfo[]): boolean {
  return containers.some((ctr) => !services.some((svc) => svc.name === ctr.composeService));
}
