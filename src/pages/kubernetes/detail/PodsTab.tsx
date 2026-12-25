import { Button, Empty, Table } from "antd";
import type { ColumnsType } from "antd/es/table";
import { useMemo } from "react";
import { FileTextOutlined, SearchOutlined } from "../../../components/icons";
import { Mono, Pill, SearchInput, StateDot, useSearch } from "../../../components/ui";
import type { KubeRelatedPod } from "../../../types/kubernetes";
import { KubeKindIcon } from "../KubeKindIcon";
import { kindColor, relativeAge, stateColor } from "../model";
import type { KubeDetailTabProps } from "./types";

const TITLE_BY_KIND: Record<string, string> = {
  Deployment: "Owned Pods",
  StatefulSet: "Ordered StatefulSet Pods",
  ReplicaSet: "Managed Pods",
  Job: "Job Execution Pods",
  NetworkPolicy: "Pods Matched by podSelector",
  PDB: "Pods Protected by Disruption Budget",
  Node: "Pods Scheduled on This Node",
};

const NOTE_TITLE_BY_KIND: Record<string, string> = {
  StatefulSet: "Storage / DNS",
  NetworkPolicy: "Matched Selector",
  Job: "Duration / Exit",
};

export function PodsTab({ detail, onNavigateObject }: KubeDetailTabProps) {
  const search = useSearch();
  const pods = detail.related.pods;

  const summary = useMemo(() => {
    let running = 0;
    let pending = 0;
    let succeeded = 0;
    let unhealthy = 0;
    let restarts = 0;
    for (const p of pods) {
      restarts += p.restarts;
      if (p.state === "Running") running += 1;
      else if (p.state === "Pending" || p.state === "Waiting") pending += 1;
      else if (p.state === "Succeeded" || p.state === "Complete") succeeded += 1;
      else unhealthy += 1;
    }
    return { running, pending, succeeded, unhealthy, restarts };
  }, [pods]);

  const filtered = useMemo(
    () =>
      pods.filter((p) =>
        search.matchAny(p.name, p.namespace, p.state, p.node ?? "", p.ip ?? "", p.index ?? "", p.note ?? ""),
      ),
    [pods, search],
  );

  const showIndex = detail.kind === "StatefulSet" || pods.some((p) => Boolean(p.index));
  const showNote = pods.some((p) => Boolean(p.note));
  const multiNamespace = detail.kind === "Node" || new Set(pods.map((p) => p.namespace)).size > 1;

  const columns = useMemo<ColumnsType<KubeRelatedPod>>(() => {
    const cols: ColumnsType<KubeRelatedPod> = [];

    if (showIndex) {
      cols.push({
        title: detail.kind === "StatefulSet" ? "Ord" : "Index",
        dataIndex: "index",
        width: 78,
        render: (v: string | null) => (v ? <Pill tone="teal">{v}</Pill> : <span className="dim">—</span>),
      });
    }

    cols.push(
      {
        title: "Pod",
        dataIndex: "name",
        render: (name: string, pod) => (
          <button
            type="button"
            className="row-link"
            onClick={() => onNavigateObject("Pod", pod.namespace, pod.name)}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              background: "none",
              border: 0,
              padding: 0,
              font: "inherit",
              cursor: "pointer",
              textAlign: "left",
            }}
          >
            <KubeKindIcon kind="Pod" size={13} color={kindColor("Pod")} />
            <span className="mono">
              {multiNamespace ? (
                <>
                  <span className="dim">{search.highlight(pod.namespace)} / </span>
                  {search.highlight(name)}
                </>
              ) : (
                search.highlight(name)
              )}
            </span>
          </button>
        ),
      },
      {
        title: "State",
        dataIndex: "state",
        width: 150,
        render: (state: string) => (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
            <StateDot state={state} color={stateColor(state)} label={state} size={7} />
            <span>{search.highlight(state)}</span>
          </span>
        ),
      },
      {
        title: "Ready",
        key: "ready",
        width: 76,
        render: (_, pod) => {
          const warn = pod.state === "Running" && pod.ready < pod.total;
          return (
            <span className="mono" style={warn ? { color: "var(--amber)" } : undefined}>
              {pod.ready}/{pod.total}
            </span>
          );
        },
      },
      {
        title: "Restarts",
        dataIndex: "restarts",
        width: 90,
        render: (restarts: number) =>
          restarts > 0 ? (
            <span className="mono" style={{ color: "var(--coral)" }}>
              ↻ {restarts}
            </span>
          ) : (
            <span className="mono dim">0</span>
          ),
      },
      {
        title: "Node · IP",
        key: "nodeIp",
        render: (_, pod) => (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            {pod.node ? (
              <button
                type="button"
                className="row-link"
                onClick={() => onNavigateObject("Node", null, pod.node!)}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  background: "none",
                  border: 0,
                  padding: 0,
                  font: "inherit",
                  cursor: "pointer",
                }}
              >
                <KubeKindIcon kind="Node" size={12} color={kindColor("Node")} />
                <span className="mono">{search.highlight(pod.node)}</span>
              </button>
            ) : (
              <span className="mono dim">unscheduled</span>
            )}
            {pod.ip ? (
              <>
                <span className="dim">·</span>
                <span className="mono dim">{search.highlight(pod.ip)}</span>
              </>
            ) : null}
          </span>
        ),
      },
    );

    if (showNote) {
      cols.push({
        title: NOTE_TITLE_BY_KIND[detail.kind] ?? "Note",
        dataIndex: "note",
        render: (note: string | null) =>
          note ? (
            detail.kind === "NetworkPolicy" ? (
              <Pill tone="teal">{search.highlight(note)}</Pill>
            ) : (
              <span className="mono muted">{search.highlight(note)}</span>
            )
          ) : (
            <span className="dim">—</span>
          ),
      });
    }

    cols.push(
      {
        title: "Age",
        dataIndex: "createdAt",
        width: 82,
        render: (createdAt: string | null) => <span className="mono dim">{relativeAge(createdAt)}</span>,
      },
      {
        title: "",
        key: "actions",
        width: 90,
        align: "right",
        render: (_, pod) => (
          <Button
            type="text"
            size="small"
            icon={<FileTextOutlined />}
            onClick={() => onNavigateObject("Pod", pod.namespace, pod.name, { tab: "logs" })}
          >
            Logs
          </Button>
        ),
      },
    );

    return cols;
  }, [detail.kind, multiNamespace, onNavigateObject, search, showIndex, showNote]);

  return (
    <div className="card">
      <div className="toolbar" style={{ marginBottom: 12 }}>
        <h3 className="section-title" style={{ margin: 0 }}>
          {TITLE_BY_KIND[detail.kind] ?? "Pods"}
        </h3>
        <Pill tone="neutral">
          <Mono>{pods.length}</Mono>
        </Pill>
        {summary.running > 0 ? <Pill tone="green">{summary.running} running</Pill> : null}
        {summary.succeeded > 0 ? <Pill tone="teal">{summary.succeeded} succeeded</Pill> : null}
        {summary.pending > 0 ? <Pill tone="amber">{summary.pending} pending</Pill> : null}
        {summary.unhealthy > 0 ? <Pill tone="coral">{summary.unhealthy} unhealthy</Pill> : null}
        {summary.restarts > 0 ? <Pill tone="coral">↻ {summary.restarts} restarts</Pill> : null}
        <span className="spacer" />
        <SearchInput
          {...search.inputProps}
          size="small"
          placeholder="Filter pods, node, IP…"
          prefix={<SearchOutlined style={{ color: "var(--ash)" }} />}
          style={{ width: 260 }}
        />
      </div>

      {filtered.length ? (
        <Table<KubeRelatedPod>
          size="small"
          rowKey={(pod) => `${pod.namespace}/${pod.name}`}
          pagination={filtered.length > 50 ? { pageSize: 50, size: "small", showSizeChanger: false } : false}
          dataSource={filtered}
          scroll={{ x: "max-content" }}
          columns={columns}
        />
      ) : (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={
            pods.length
              ? "No Pods match the current filter."
              : `No Pods currently exist for this ${detail.kind}.`
          }
        />
      )}
    </div>
  );
}

export default PodsTab;
