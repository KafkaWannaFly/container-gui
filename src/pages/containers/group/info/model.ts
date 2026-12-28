import type { ComposeProject, ContainerSummary, PortMapping } from "../../../../types/docker";
import type { ServiceInfo } from "../model";

export const SECTIONS = ["general", "services", "deps", "networks", "volumes"];

export const nameOf = (ctr: ContainerSummary) => (ctr.names[0] ?? ctr.id.slice(0, 12)).replace(/^\//, "");

export function runningCount(containers: ContainerSummary[], states: Map<string, string>) {
  return containers.filter((ctr) => states.get(ctr.id) === "running").length;
}

export function earliestCreated(containers: ContainerSummary[]): number | undefined {
  return containers.reduce(
    (min, ctr) => (min == null || ctr.created < min ? ctr.created : min),
    undefined as number | undefined,
  );
}

export function publishedPorts(ports: PortMapping[]): PortMapping[] {
  return [
    ...new Map(
      ports.filter((port) => port.publicPort).map((port) => [port.publicPort, port] as const),
    ).values(),
  ];
}

export function inactiveServices(services: ServiceInfo[], activeProfiles: string[]): ServiceInfo[] {
  return services.filter(
    (svc) => svc.profiles.length && !svc.profiles.some((p) => activeProfiles.includes(p)),
  );
}

export function buildVolumeRows(services: ServiceInfo[]) {
  return services.flatMap((svc) =>
    (svc.config.volumes ?? []).map((volume) => ({
      key: `${svc.name}-${volume.source}-${volume.target}`,
      type: volume.type,
      name: volume.source ?? "",
      target: volume.target ?? "",
      ro: Boolean(volume.read_only),
      service: svc.name,
    })),
  );
}

export function buildNetworkRows(config: ComposeProject, services: ServiceInfo[]) {
  const networks = config.config.networks ?? {};
  return Object.entries(networks).map(([key, network]) => ({
    key,
    name: network.name ?? key,
    external: Boolean(network.external),
    services: services.filter((svc) => key in (svc.config.networks ?? {})).map((svc) => svc.name),
  }));
}
