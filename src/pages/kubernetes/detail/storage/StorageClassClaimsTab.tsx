import { Empty, Table } from "antd";
import type { ColumnsType } from "antd/es/table";
import { Mono, Pill } from "../../../../components/ui";
import type { KubeRelatedPvc } from "../../../../types/kubernetes";
import { KubeObjectLink as ObjectLink } from "../KubeObjectLink";
import type { KubeDetailTabProps } from "../types";
import { AccessModePills } from "./AccessModePills";
import { phaseTone } from "./helpers";

export function StorageClassClaimsTab({ detail, onNavigateObject }: KubeDetailTabProps) {
  const pvcs = detail.related.pvcs;
  const boundCount = pvcs.filter((p) => p.phase === "Bound").length;

  const columns: ColumnsType<KubeRelatedPvc> = [
    {
      title: "Namespace",
      dataIndex: "namespace",
      width: 160,
      render: (value: string) => <span className="mono dim">{value}</span>,
    },
    {
      title: "PVC",
      dataIndex: "name",
      render: (_, row) => (
        <ObjectLink kind="PVC" namespace={row.namespace} name={row.name} onNavigate={onNavigateObject} />
      ),
    },
    {
      title: "Phase",
      dataIndex: "phase",
      width: 110,
      render: (value: string) => <Pill tone={phaseTone(value)}>{value || "Unknown"}</Pill>,
    },
    {
      title: "Capacity",
      key: "capacity",
      width: 130,
      render: (_, row) => {
        const display = row.capacity || row.requested;
        if (!display) return <span className="dim">—</span>;
        return (
          <Mono>
            {display}
            {row.capacity && row.requested && row.capacity !== row.requested ? (
              <span className="dim"> (req {row.requested})</span>
            ) : null}
          </Mono>
        );
      },
    },
    {
      title: "Access Modes",
      dataIndex: "accessModes",
      width: 140,
      render: (modes: string[]) => <AccessModePills modes={modes} compact />,
    },
    {
      title: "Bound PV",
      dataIndex: "volumeName",
      render: (volumeName: string | null) =>
        volumeName ? (
          <ObjectLink kind="PV" namespace={null} name={volumeName} onNavigate={onNavigateObject} />
        ) : (
          <span className="dim">—</span>
        ),
    },
  ];

  return (
    <div className="card">
      <div className="card-head" style={{ marginBottom: 12 }}>
        <h3 className="section-title">Provisioned Claims &amp; Volumes</h3>
        <span className="dim note">
          {pvcs.length} claim{pvcs.length === 1 ? "" : "s"}
          {pvcs.length > 0 ? ` · ${boundCount} bound` : ""}
        </span>
      </div>
      <Table<KubeRelatedPvc>
        size="small"
        rowKey={(row) => `${row.namespace}/${row.name}`}
        pagination={false}
        dataSource={pvcs}
        columns={columns}
        scroll={{ x: "max-content" }}
        locale={{
          emptyText: <Empty description="No PersistentVolumeClaims reference this StorageClass" />,
        }}
      />
    </div>
  );
}
