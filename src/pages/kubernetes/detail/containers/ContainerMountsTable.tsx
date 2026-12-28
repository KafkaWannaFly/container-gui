import { Table } from "antd";
import { Mono, Pill } from "../../../../components/ui";
import { KubeObjectLink } from "../KubeObjectLink";
import type { KubeDetailTabProps } from "../types";
import type { MountRow } from "./helpers";

export function ContainerMountsTable({
  mounts,
  namespace,
  onNavigateObject,
}: {
  mounts: MountRow[];
  namespace: string | null;
  onNavigateObject: KubeDetailTabProps["onNavigateObject"];
}) {
  if (!mounts.length) return null;
  return (
    <div>
      <div className="section-title" style={{ marginBottom: 8, fontSize: 11.5 }}>
        Volume Mounts
      </div>
      <Table<MountRow>
        size="small"
        rowKey="key"
        pagination={false}
        dataSource={mounts}
        scroll={{ x: "max-content" }}
        columns={[
          {
            title: "Volume",
            dataIndex: "volume",
            width: 180,
            render: (v: string) => <Mono>{v}</Mono>,
          },
          {
            title: "Mount Path",
            dataIndex: "mountPath",
            render: (v: string) => (
              <span className="mono" style={{ color: "var(--paper)" }}>
                {v}
              </span>
            ),
          },
          {
            title: "SubPath",
            dataIndex: "subPath",
            width: 150,
            render: (v: string) => (v ? <Mono>{v}</Mono> : <span className="dim">—</span>),
          },
          {
            title: "Mode",
            dataIndex: "mode",
            width: 72,
            render: (v: "ro" | "rw") => <Pill tone={v === "ro" ? "neutral" : "green"}>{v}</Pill>,
          },
          {
            title: "Source",
            key: "source",
            render: (_, row) =>
              row.sourceKind && row.sourceName ? (
                <KubeObjectLink
                  kind={row.sourceKind}
                  namespace={namespace}
                  name={row.sourceName}
                  label={`${row.sourceKind} / ${row.sourceName}`}
                  onNavigate={onNavigateObject}
                />
              ) : (
                <span className="muted">{row.sourceSummary}</span>
              ),
          },
        ]}
      />
    </div>
  );
}
