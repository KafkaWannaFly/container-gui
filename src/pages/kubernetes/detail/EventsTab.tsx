import { Empty, Switch, Table, type TableColumnsType, Tooltip } from "antd";
import { useMemo, useState } from "react";
import { SearchOutlined } from "../../../components/icons";
import { Mono, Pill, SearchInput, useSearch } from "../../../components/ui";
import { localTime } from "../../../lib/format";
import type { KubeEvent } from "../../../types/kubernetes";
import { KubeKindIcon } from "../KubeKindIcon";
import { isClusterScopedKind, kindColor, normalizeKubeKind, relativeAge } from "../model";
import type { KubeDetailTabProps } from "./types";

type EventLevel = "all" | "normal" | "warning";

interface EventRow extends KubeEvent {
  key: string;
  isChild: boolean;
}

const OBJ_LINK_STYLE = {
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  background: "none",
  border: 0,
  padding: 0,
  cursor: "pointer",
  font: "inherit",
  textAlign: "left" as const,
};

function eventTimestamp(ev: KubeEvent): number {
  const raw = ev.lastSeen ?? ev.firstSeen;
  if (!raw) return 0;
  const ms = new Date(raw).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

export default function EventsTab({ detail, onNavigateObject }: KubeDetailTabProps) {
  const search = useSearch();
  const [level, setLevel] = useState<EventLevel>("all");
  const [includeChildren, setIncludeChildren] = useState(true);

  const hasChildren = detail.childEvents.length > 0;
  const showInvolved = hasChildren && includeChildren;

  const allEvents = useMemo<EventRow[]>(() => {
    const own: EventRow[] = detail.events.map((ev, idx) => ({
      ...ev,
      key: `own:${ev.reason}:${ev.involvedKind}:${ev.involvedName}:${ev.lastSeen ?? ""}:${idx}`,
      isChild: false,
    }));
    const children: EventRow[] = showInvolved
      ? detail.childEvents.map((ev, idx) => ({
          ...ev,
          key: `child:${ev.reason}:${ev.involvedKind}:${ev.involvedName}:${ev.lastSeen ?? ""}:${idx}`,
          isChild: true,
        }))
      : [];
    return [...own, ...children].toSorted((a, b) => eventTimestamp(b) - eventTimestamp(a));
  }, [detail.events, detail.childEvents, showInvolved]);

  const { normalCount, warningCount, filtered } = useMemo(() => {
    let normal = 0;
    let warning = 0;
    for (const ev of allEvents) {
      if (ev.type.toLowerCase() === "warning") warning += 1;
      else normal += 1;
    }
    const rows = allEvents.filter((ev) => {
      const evLevel = ev.type.toLowerCase() === "warning" ? "warning" : "normal";
      if (level !== "all" && evLevel !== level) return false;
      return search.matchAny(ev.reason, ev.message, ev.source, ev.involvedKind, ev.involvedName);
    });
    return { normalCount: normal, warningCount: warning, filtered: rows };
  }, [allEvents, level, search]);

  const columns: TableColumnsType<EventRow> = [
    {
      title: "Type",
      dataIndex: "type",
      width: 96,
      render: (type: string) => (
        <Pill tone={type.toLowerCase() === "warning" ? "amber" : "neutral"}>{type}</Pill>
      ),
    },
    {
      title: "Reason",
      dataIndex: "reason",
      width: 175,
      render: (reason: string, row) => (
        <span
          className="mono"
          style={{ color: row.type.toLowerCase() === "warning" ? "var(--amber)" : "var(--paper)" }}
        >
          {search.highlight(reason)}
        </span>
      ),
    },
    {
      title: "Message",
      dataIndex: "message",
      render: (msg: string) => <span style={{ overflowWrap: "anywhere" }}>{search.highlight(msg)}</span>,
    },
    ...(showInvolved
      ? [
          {
            title: "Involved",
            key: "involved",
            width: 220,
            render: (_: unknown, row: EventRow) => {
              const shortKind = normalizeKubeKind(row.involvedKind);
              const isSelf = shortKind === normalizeKubeKind(detail.kind) && row.involvedName === detail.name;
              if (isSelf || !row.involvedName) {
                return (
                  <span className="mono dim">
                    {row.involvedKind}/{row.involvedName}
                  </span>
                );
              }
              return (
                <button
                  type="button"
                  className="row-link"
                  style={OBJ_LINK_STYLE}
                  onClick={() =>
                    onNavigateObject(
                      shortKind,
                      isClusterScopedKind(shortKind) ? null : detail.namespace,
                      row.involvedName,
                    )
                  }
                >
                  <KubeKindIcon kind={shortKind} size={13} color={kindColor(shortKind)} />
                  <Mono>{search.highlight(row.involvedName)}</Mono>
                </button>
              );
            },
          },
        ]
      : []),
    {
      title: "Source",
      dataIndex: "source",
      width: 175,
      render: (source: string) => <span className="mono dim">{source ? search.highlight(source) : "—"}</span>,
    },
    {
      title: "Count",
      dataIndex: "count",
      width: 68,
      align: "right",
      render: (count: number) => <span className="mono dim">×{count}</span>,
    },
    {
      title: "Last Seen",
      dataIndex: "lastSeen",
      width: 100,
      render: (lastSeen: string | null, row) => {
        const ts = lastSeen ?? row.firstSeen;
        if (!ts) return <span className="dim">—</span>;
        return (
          <Tooltip title={localTime(ts)}>
            <span className="mono dim">{relativeAge(ts)} ago</span>
          </Tooltip>
        );
      },
    },
  ];

  const isFiltered = level !== "all" || search.active;

  return (
    <div className="card">
      <div className="toolbar" style={{ marginBottom: 12 }}>
        <div className="lg-chips">
          <button
            type="button"
            className={`lg-chip${level === "all" ? " on" : ""}`}
            aria-pressed={level === "all"}
            onClick={() => setLevel("all")}
          >
            All ({allEvents.length})
          </button>
          <button
            type="button"
            className={`lg-chip${level === "normal" ? " on" : ""}${normalCount === 0 ? " zero" : ""}`}
            aria-pressed={level === "normal"}
            onClick={() => setLevel("normal")}
          >
            Normal ({normalCount})
          </button>
          <button
            type="button"
            className={`lg-chip warn${level === "warning" ? " on" : ""}${warningCount === 0 ? " zero" : ""}`}
            aria-pressed={level === "warning"}
            onClick={() => setLevel("warning")}
          >
            Warning ({warningCount})
          </button>
        </div>

        {hasChildren ? (
          <span className="switch-label">
            <Switch size="small" checked={includeChildren} onChange={setIncludeChildren} />
            <span className="muted">Include owned Pods&apos; events</span>
          </span>
        ) : null}

        <span className="spacer" />

        <SearchInput
          {...search.inputProps}
          placeholder="Filter events…"
          prefix={<SearchOutlined style={{ color: "var(--ash)" }} />}
          style={{ width: 260 }}
        />
      </div>

      <Table<EventRow>
        size="small"
        pagination={false}
        rowKey="key"
        dataSource={filtered}
        columns={columns}
        scroll={{ x: "max-content" }}
        locale={{
          emptyText: (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={
                isFiltered
                  ? "No Kubernetes events match the current filter."
                  : "No Kubernetes events recorded recently."
              }
            />
          ),
        }}
      />
    </div>
  );
}
