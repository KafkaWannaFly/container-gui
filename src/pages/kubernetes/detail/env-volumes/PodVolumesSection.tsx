import { Empty, Table } from "antd";
import { Section, type useSections } from "../../../../components/Section";
import { Pill } from "../../../../components/ui";
import { KubeObjectLink as ObjectRefLink } from "../KubeObjectLink";
import type { KubeDetailTabProps } from "../types";
import type { VolumeRow } from "./helpers";

type SectionProps = ReturnType<typeof useSections>["section"];

export function PodVolumesSection({
  volumeRows,
  namespace,
  section,
  onNavigateObject,
}: {
  volumeRows: VolumeRow[];
  namespace: string | null;
  section: SectionProps;
  onNavigateObject: KubeDetailTabProps["onNavigateObject"];
}) {
  return (
    <Section
      id="pod-volumes"
      title="Pod Volumes"
      extra={<span className="note dim">{volumeRows.length}</span>}
      {...section}
    >
      {volumeRows.length ? (
        <Table<VolumeRow>
          size="small"
          rowKey="key"
          pagination={false}
          dataSource={volumeRows}
          scroll={{ x: "max-content" }}
          columns={[
            {
              title: "Name",
              dataIndex: "name",
              width: 200,
              render: (v: string) => (
                <span className="mono" style={{ color: "var(--paper)" }}>
                  {v}
                </span>
              ),
            },
            {
              title: "Type",
              dataIndex: "type",
              width: 124,
              render: (v: string, row) => <Pill tone={row.tone}>{v}</Pill>,
            },
            {
              title: "Source Details",
              key: "source",
              render: (_, row) => (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  {row.refs.map((ref, idx) => (
                    <ObjectRefLink
                      key={`${ref.kind}:${ref.name}:${idx}`}
                      kind={ref.kind}
                      name={ref.name}
                      onClick={() => onNavigateObject(ref.kind, namespace, ref.name)}
                    />
                  ))}
                  {row.detailText ? (
                    <span className="mono muted">{row.detailText}</span>
                  ) : row.refs.length === 0 ? (
                    <span className="dim">—</span>
                  ) : null}
                </span>
              ),
            },
            {
              title: "Mounted By",
              dataIndex: "mountedBy",
              render: (mounts: string[]) =>
                mounts.length ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                    {mounts.map((m) => (
                      <span key={m} className="mono dim">
                        {m}
                      </span>
                    ))}
                  </div>
                ) : (
                  <span className="dim">Not mounted</span>
                ),
            },
          ]}
        />
      ) : (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No Pod volumes declared." />
      )}
    </Section>
  );
}
