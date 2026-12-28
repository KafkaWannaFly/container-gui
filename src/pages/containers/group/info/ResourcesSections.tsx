import { Table } from "antd";
import { Link } from "react-router-dom";
import { Mono, Pill } from "../../../../components/ui";
import { useSvcColor } from "../../../../hooks/useSvcColor";
import type { ComposeProject } from "../../../../types/docker";
import type { buildNetworkRows, buildVolumeRows } from "./model";

function SvcChips({ names }: { names: string[] }) {
  const svcColor = useSvcColor();
  return (
    <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
      {names.map((name) => (
        <span
          key={name}
          className="g-svc-chip"
          style={{ color: svcColor(name), borderColor: svcColor(name) }}
        >
          {name}
        </span>
      ))}
    </span>
  );
}

export function NetworksTable({ networkRows }: { networkRows: ReturnType<typeof buildNetworkRows> }) {
  return (
    <Table
      size="small"
      pagination={false}
      dataSource={networkRows}
      scroll={{ x: "max-content" }}
      columns={[
        {
          title: "Network",
          dataIndex: "name",
          render: (value: string, row) => (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap" }}>
              <span style={{ color: "var(--paper)" }}>{value}</span>
              {row.external ? <Pill tone="lav">external</Pill> : null}
            </span>
          ),
        },
        { title: "Attached", dataIndex: "services", render: (value: string[]) => <SvcChips names={value} /> },
      ]}
    />
  );
}

export function VolumesTable({
  volumes,
  config,
}: {
  volumes: ReturnType<typeof buildVolumeRows>;
  config: ComposeProject;
}) {
  return (
    <Table
      size="small"
      pagination={false}
      dataSource={volumes}
      scroll={{ x: "max-content" }}
      columns={[
        {
          title: "Source",
          dataIndex: "name",
          render: (value: string, row) => (
            <span style={{ display: "inline-flex", flexDirection: "column", gap: 2 }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <Pill tone={row.type === "bind" ? "lav" : "teal"}>{row.type}</Pill>
                {row.type === "volume" && config.config.volumes?.[value]?.name ? (
                  <Link
                    to={`/volumes/${encodeURIComponent(config.config.volumes[value].name)}`}
                    className="row-link mono"
                  >
                    {value}
                  </Link>
                ) : (
                  <Mono>{value}</Mono>
                )}
                {row.ro ? <Pill tone="neutral">ro</Pill> : null}
              </span>
              <span className="mono dim">{row.target}</span>
            </span>
          ),
        },
        { title: "Used by", dataIndex: "service", render: (value: string) => <SvcChips names={[value]} /> },
      ]}
    />
  );
}
