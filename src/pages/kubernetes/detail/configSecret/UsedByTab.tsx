import { Empty, Table } from "antd";
import type { ColumnsType } from "antd/es/table";
import { Pill } from "../../../../components/ui";
import type { KubeConsumer } from "../../../../types/kubernetes";
import { kindLabel } from "../../model";
import { KubeObjectLink as ObjectLink } from "../KubeObjectLink";
import type { KubeDetailTabProps } from "../types";

export function UsedByTab({ detail, onNavigateObject }: KubeDetailTabProps) {
  const consumers = detail.related.consumers;
  const isPvc = detail.kind === "PVC" || detail.kind === "PersistentVolumeClaim";

  const columns: ColumnsType<KubeConsumer> = [
    {
      title: "Consumer",
      key: "consumer",
      render: (_, row) => (
        <ObjectLink
          kind={row.kind}
          namespace={row.namespace}
          name={row.name}
          label={`${row.kind}/${row.name}`}
          onNavigate={onNavigateObject}
        />
      ),
    },
    {
      title: "Mechanism",
      dataIndex: "mechanism",
      width: 170,
      render: (value: string) => <Pill tone="lav">{value}</Pill>,
    },
    {
      title: "Container / Scope",
      dataIndex: "container",
      width: 175,
      render: (value: string | null) =>
        value ? <span className="mono muted">{value}</span> : <span className="dim">—</span>,
    },
    {
      title: "Details",
      dataIndex: "detail",
      render: (value: string) =>
        value ? <span className="muted">{value}</span> : <span className="dim">—</span>,
    },
  ];

  return (
    <div className="card">
      <div className="card-head" style={{ marginBottom: 12 }}>
        <h3 className="section-title">
          {isPvc ? "Pods Mounting This Claim" : "Consumers Referencing This Object"}
        </h3>
        <span className="dim note">
          {consumers.length} reference{consumers.length === 1 ? "" : "s"}
        </span>
      </div>
      <Table<KubeConsumer>
        size="small"
        rowKey={(row, idx) =>
          `${row.kind}/${row.namespace}/${row.name}:${row.mechanism}:${row.container ?? ""}:${idx ?? 0}`
        }
        pagination={false}
        dataSource={consumers}
        columns={columns}
        scroll={{ x: "max-content" }}
        locale={{
          emptyText: (
            <Empty
              description={`No workloads, Pods, or Ingresses reference this ${kindLabel(detail.kind)}.`}
            />
          ),
        }}
      />
    </div>
  );
}
