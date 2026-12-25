import { Empty, Table } from "antd";
import { useMemo } from "react";
import { SearchOutlined } from "../../../components/icons";
import { Mono, Pill, SearchInput, StateDot, useSearch } from "../../../components/ui";
import type { KubeRelatedNode } from "../../../types/kubernetes";
import { stateColor } from "../model";
import { KubeObjectLink as ObjectLink } from "./KubeObjectLink";
import { stateTone } from "./model";
import { type KubeDetailTabProps } from "./types";

/* ============================================================================
 * 4. NodeCoverageTab (DaemonSet)
 * ========================================================================== */

export function NodeCoverageTab({ detail, onNavigateObject }: KubeDetailTabProps) {
  const search = useSearch();
  const nodes = detail.related.nodes;
  const scheduledCount = nodes.filter((n) => Boolean(n.podName)).length;

  const filtered = useMemo(
    () =>
      nodes.filter((n) =>
        search.matchAny(n.name, n.roles.join(","), n.osArch, n.podName ?? "", n.podState ?? "", n.note ?? ""),
      ),
    [nodes, search],
  );

  return (
    <div className="card">
      <div className="toolbar" style={{ marginBottom: 12 }}>
        <h3 className="section-title" style={{ margin: 0 }}>
          Cluster Node Coverage
        </h3>
        <Pill tone={scheduledCount === nodes.length && nodes.length > 0 ? "green" : "amber"}>
          {scheduledCount}/{nodes.length} covered
        </Pill>
        <span className="spacer" />
        <SearchInput
          {...search.inputProps}
          size="small"
          placeholder="Filter nodes or pods…"
          prefix={<SearchOutlined style={{ color: "var(--ash)" }} />}
          style={{ width: 250 }}
        />
      </div>

      {filtered.length ? (
        <Table<KubeRelatedNode>
          size="small"
          rowKey="name"
          pagination={false}
          dataSource={filtered}
          scroll={{ x: "max-content" }}
          columns={[
            {
              title: "Node",
              dataIndex: "name",
              render: (name: string, row) => (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                  <StateDot
                    state={row.ready ? "Ready" : "NotReady"}
                    color={stateColor(row.ready ? "Ready" : "NotReady")}
                    label={row.ready ? "Node Ready" : "Node NotReady"}
                    size={7}
                  />
                  <ObjectLink
                    kind="Node"
                    name={name}
                    label={search.highlight(name)}
                    onClick={() => onNavigateObject("Node", null, name)}
                  />
                </span>
              ),
            },
            {
              title: "Roles · OS/Arch",
              key: "roles",
              render: (_, row) => (
                <span className="mono dim">
                  {row.roles.length ? row.roles.join(", ") : "worker"} · {row.osArch || "—"}
                </span>
              ),
            },
            {
              title: "Daemon Pod",
              dataIndex: "podName",
              render: (podName: string | null) =>
                podName ? (
                  <ObjectLink
                    kind="Pod"
                    name={podName}
                    label={search.highlight(podName)}
                    onClick={() => onNavigateObject("Pod", detail.namespace, podName)}
                  />
                ) : (
                  <span className="dim">None scheduled</span>
                ),
            },
            {
              title: "State",
              dataIndex: "podState",
              width: 140,
              render: (podState: string | null) =>
                podState ? (
                  <Pill tone={stateTone(podState)}>{podState}</Pill>
                ) : (
                  <Pill tone="neutral">Unscheduled</Pill>
                ),
            },
            {
              title: "Ready",
              dataIndex: "podReady",
              width: 84,
              render: (podReady: string | null) =>
                podReady ? <Mono>{podReady}</Mono> : <span className="dim">—</span>,
            },
            {
              title: "Scheduling Note",
              dataIndex: "note",
              render: (note: string | null) =>
                note ? (
                  <span className="muted">{search.highlight(note)}</span>
                ) : (
                  <span className="dim">—</span>
                ),
            },
          ]}
        />
      ) : (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={nodes.length ? "No nodes match the current filter." : "No cluster nodes reported."}
        />
      )}
    </div>
  );
}
