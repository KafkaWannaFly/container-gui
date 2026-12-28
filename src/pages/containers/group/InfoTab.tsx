import { useDebounceFn } from "ahooks";
import { useMemo, useState } from "react";
import type {
  ComposeProject,
  ContainerInspect,
  ContainerStats,
  ContainerSummary,
} from "../../../types/docker";
import { Section, useSections } from "./components";
import DependencyGraph from "./DependencyGraph";
import { GeneralSection } from "./info/GeneralSection";
import { buildNetworkRows, buildVolumeRows, earliestCreated, runningCount, SECTIONS } from "./info/model";
import { NetworksTable, VolumesTable } from "./info/ResourcesSections";
import { ServicesSection } from "./info/ServicesSection";
import { impactOf, type ServiceInfo, type ServiceState } from "./model";

export default function InfoTab({
  config,
  containers,
  byService,
  services,
  activeProfiles,
  statsById,
  inspectById,
  states,
  serviceStates,
  onOpenContainer,
  onLogs,
  onScale,
  onToggleProfile,
  act,
  pause,
}: {
  config: ComposeProject;
  containers: ContainerSummary[];
  byService: Map<string, ContainerSummary[]>;
  services: ServiceInfo[];
  activeProfiles: string[];
  statsById: Map<string, ContainerStats>;
  inspectById: Map<string, ContainerInspect>;
  states: Map<string, string>;
  serviceStates: Map<string, ServiceState>;
  onOpenContainer: (id: string, tab: string) => void;
  onLogs: (id: string) => void;
  onScale: (service: string, replicas: number) => void;
  onToggleProfile: (name: string) => void;
  act: (ctr: ContainerSummary, verb: "start" | "stop" | "restart") => void;
  pause: (ctr: ContainerSummary) => void;
}) {
  const { closed, onToggle, button } = useSections(SECTIONS);
  const [flash, setFlash] = useState<string | null>(null);
  const { run: clearFlash } = useDebounceFn(() => setFlash(null), { wait: 1200 });

  const created = earliestCreated(containers);
  const volumes = useMemo(() => buildVolumeRows(services), [services]);
  const networkRows = useMemo(() => buildNetworkRows(config, services), [config, services]);

  return (
    <div className="tab-stack" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="toolbar">
        <span className="spacer" />
        {button}
      </div>

      <Section id="general" title="General" closed={closed} onToggle={onToggle}>
        <GeneralSection
          config={config}
          services={services}
          activeProfiles={activeProfiles}
          created={created}
          onToggleProfile={onToggleProfile}
        />
      </Section>

      <Section
        id="services"
        title="Services"
        closed={closed}
        onToggle={onToggle}
        extra={
          <span className="dim" style={{ fontSize: 12 }}>
            {services.length} services · {containers.length} containers · click a row to open it
          </span>
        }
      >
        <ServicesSection
          containers={containers}
          byService={byService}
          services={services}
          activeProfiles={activeProfiles}
          statsById={statsById}
          inspectById={inspectById}
          states={states}
          flash={flash}
          onOpenContainer={onOpenContainer}
          onLogs={onLogs}
          onScale={onScale}
          onToggleProfile={onToggleProfile}
          act={act}
          pause={pause}
        />
      </Section>

      <Section id="deps" title="Dependencies" closed={closed} onToggle={onToggle}>
        <DependencyGraph
          services={services}
          states={serviceStates}
          onPick={(name) => {
            setFlash(name);
            clearFlash();
          }}
        />
      </Section>

      <Section id="networks" title="Networks" closed={closed} onToggle={onToggle}>
        <NetworksTable networkRows={networkRows} />
      </Section>

      <Section id="volumes" title="Volumes & mounts" closed={closed} onToggle={onToggle}>
        <VolumesTable volumes={volumes} config={config} />
      </Section>

      <div className="dim" style={{ fontSize: 12 }}>
        {services.length} services · {runningCount(containers, states)} running of {containers.length}
        {activeProfiles.length ? ` · profiles: ${activeProfiles.join(", ")}` : ""}
      </div>
    </div>
  );
}

/* Kept for future use: impact list is rendered by the page's stop/restart confirmation. */
export function dependentsOf(service: string, services: ServiceInfo[]) {
  return impactOf(service, services);
}
