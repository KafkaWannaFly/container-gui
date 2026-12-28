import { Button, Table } from "antd";
import { useMemo } from "react";
import { PlayCircleOutlined } from "../../../../components/icons";
import { Pill, useColumnMaxChars, useRowContextMenu } from "../../../../components/ui";
import { useSvcColor } from "../../../../hooks/useSvcColor";
import type { ContainerInspect, ContainerStats, ContainerSummary } from "../../../../types/docker";
import type { ServiceInfo } from "../model";
import { inactiveServices } from "./model";
import { createServiceColumns } from "./serviceColumns";
import { createServiceRowMenuGroups } from "./serviceMenu";

export function ServicesSection({
  containers,
  byService,
  services,
  activeProfiles,
  statsById,
  inspectById,
  states,
  flash,
  onOpenContainer,
  onLogs,
  onScale,
  onToggleProfile,
  act,
  pause,
}: {
  containers: ContainerSummary[];
  byService: Map<string, ContainerSummary[]>;
  services: ServiceInfo[];
  activeProfiles: string[];
  statsById: Map<string, ContainerStats>;
  inspectById: Map<string, ContainerInspect>;
  states: Map<string, string>;
  flash: string | null;
  onOpenContainer: (id: string, tab: string) => void;
  onLogs: (id: string) => void;
  onScale: (service: string, replicas: number) => void;
  onToggleProfile: (name: string) => void;
  act: (ctr: ContainerSummary, verb: "start" | "stop" | "restart") => void;
  pause: (ctr: ContainerSummary) => void;
}) {
  const serviceNameSet = useMemo(() => new Set(services.map((svc) => svc.name)), [services]);
  const rowMenuGroups = createServiceRowMenuGroups({
    serviceNameSet,
    states,
    onLogs,
    onOpenContainer,
    act,
    pause,
  });
  const rowContext = useRowContextMenu(rowMenuGroups);
  const serviceCol = useColumnMaxChars();
  const svcColor = useSvcColor();
  const inactive = inactiveServices(services, activeProfiles);
  const svcColumns = createServiceColumns({
    services,
    byService,
    serviceNameSet,
    serviceCol,
    statsById,
    inspectById,
    states,
    rowMenuGroups,
    onScale,
    act,
  });

  return (
    <>
      <Table<ContainerSummary>
        className="svc-table"
        size="small"
        pagination={false}
        rowKey="id"
        dataSource={containers}
        columns={svcColumns}
        scroll={{ x: "max-content" }}
        rowClassName={(ctr) => (flash === ctr.composeService ? "g-flash" : "")}
        onRow={(ctr) => ({
          onClick: () => onOpenContainer(ctr.id, "info"),
          ...rowContext.onRow(ctr),
        })}
      />
      {rowContext.contextMenu}
      {inactive.length ? (
        <div className="g-inactive">
          <div className="dim" style={{ fontSize: 12, marginBottom: 4 }}>
            Defined but not running — profile off
          </div>
          {inactive.map((svc) => (
            <div key={svc.name} className="g-inactive-row">
              <span style={{ width: 3, height: 12, borderRadius: 2, background: svcColor(svc.name) }} />
              <span className="muted">{svc.name}</span>
              <Pill tone="neutral">profile: {svc.profiles.join(",")}</Pill>
              <span style={{ flex: 1 }} />
              <Button
                size="small"
                icon={<PlayCircleOutlined />}
                onClick={() => {
                  const profile = svc.profiles[0];
                  if (profile) onToggleProfile(profile);
                }}
              >
                Enable {svc.profiles[0]}
              </Button>
            </div>
          ))}
        </div>
      ) : null}
    </>
  );
}
