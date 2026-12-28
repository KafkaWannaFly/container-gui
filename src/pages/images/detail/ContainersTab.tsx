import { Empty, Table } from "antd";
import { formatDistanceToNow } from "date-fns";
import { Link } from "react-router-dom";
import { InfoCircleOutlined } from "../../../components/icons";
import { Pill, StateTag } from "../../../components/ui";
import { type ContainerSummary, portLabel, shortId } from "../../../types/docker";

export default function ContainersTab({ containers }: { containers: ContainerSummary[] }) {
  return (
    <div className="tab-stack">
      <div className="card">
        <div className="toolbar" style={{ marginBottom: 12 }}>
          <span className="dim note">
            <InfoCircleOutlined /> Containers created from any tag of this image.
          </span>
        </div>
        <Table<ContainerSummary>
          size="small"
          rowKey="id"
          pagination={false}
          dataSource={containers}
          scroll={{ x: "max-content" }}
          locale={{ emptyText: <Empty description="No containers use this image" /> }}
          columns={[
            {
              title: "Name",
              render: (_, c) => (
                <div style={{ display: "flex", flexDirection: "column", gap: 2, whiteSpace: "nowrap" }}>
                  <span>
                    <Link to={`/containers/${c.id}`} className="row-link">
                      {c.names[0] ?? shortId(c.id)}
                    </Link>
                    {c.composeProject ? (
                      <span style={{ marginLeft: 8 }}>
                        <Pill tone="teal">
                          {c.composeService ? `${c.composeProject}/${c.composeService}` : c.composeProject}
                        </Pill>
                      </span>
                    ) : null}
                  </span>
                  <span className="mono dim" style={{ fontSize: 11 }}>
                    {c.image}
                  </span>
                </div>
              ),
            },
            { title: "State", width: 130, render: (_, c) => <StateTag state={c.state} /> },
            {
              title: "Status",
              width: 210,
              render: (_, c) => (
                <span className="mono dim" style={{ whiteSpace: "nowrap" }}>
                  {c.status}
                </span>
              ),
            },
            {
              title: "Ports",
              width: 200,
              render: (_, c) =>
                c.ports.length ? (
                  <div style={{ display: "flex", flexDirection: "column", whiteSpace: "nowrap" }}>
                    {c.ports.map((p) => (
                      <span key={portLabel(p)} className="mono dim">
                        {portLabel(p)}
                      </span>
                    ))}
                  </div>
                ) : (
                  <span className="mono dim">—</span>
                ),
            },
            {
              title: "Created",
              width: 130,
              render: (_, c) => (
                <span className="dim">
                  {formatDistanceToNow(new Date(c.created * 1000), { addSuffix: true })}
                </span>
              ),
            },
          ]}
        />
      </div>
    </div>
  );
}
