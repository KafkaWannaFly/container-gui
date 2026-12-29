import { Empty, Table, Tooltip } from "antd";
import { useMemo, useState } from "react";
import { Section, useSections } from "../../../components/Section";
import { Mono, Pill } from "../../../components/ui";
import type { KubeEdge, KubeEdgeFamily, KubeNode } from "../../../types/kubernetes";
import { KubeEdgeLegend } from "../KubeGraph";
import { KubeKindIcon } from "../KubeKindIcon";
import { CLUSTER_SCOPE, isClusterScopedKind, kindColor, kindLabel, normalizeKubeKind } from "../model";
import type { KubeDetailTabProps } from "./types";

const REL_SECTIONS = ["incoming", "outgoing"] as const;
/** Maximum neighbors drawn per column in the mini-graph; tables stay complete. */
const MAX_GRAPH_ROW_PER_COLUMN = 40;

const FAMILY_COLOR: Record<KubeEdgeFamily, string> = {
  own: "var(--ash)",
  target: "var(--teal)",
  use: "var(--lav)",
};

const FAMILY_OUTGOING: Record<KubeEdgeFamily, string> = {
  own: "owns",
  target: "targets",
  use: "uses",
};

const FAMILY_INCOMING: Record<KubeEdgeFamily, string> = {
  own: "owned by",
  target: "targeted by",
  use: "used by",
};

const FAMILY_TONE: Record<KubeEdgeFamily, string> = {
  own: "neutral",
  target: "teal",
  use: "lav",
};

interface PeerInfo {
  id: string;
  kind: string;
  namespace: string;
  name: string;
}

interface RelationRow {
  key: string;
  edge: KubeEdge;
  peer: PeerInfo;
}

const NODE_W = 232;
const NODE_H = 48;
const GAP_Y = 14;
const COL_GAP = 96;
const PAD_X = 16;

function parsePeerFromId(id: string): PeerInfo {
  const parts = id.split("/");
  const [rawKind, rawSecond] = parts;
  if (parts.length >= 3 && rawKind !== undefined && rawSecond !== undefined) {
    return {
      id,
      kind: normalizeKubeKind(rawKind),
      namespace: rawSecond === CLUSTER_SCOPE || rawSecond === "cluster" ? "" : rawSecond,
      name: parts.slice(2).join("/"),
    };
  }
  if (parts.length === 2 && rawKind !== undefined && rawSecond !== undefined) {
    return { id, kind: normalizeKubeKind(rawKind), namespace: "", name: rawSecond };
  }
  return { id, kind: "Pod", namespace: "", name: id };
}

function peerFromNode(node: KubeNode): PeerInfo {
  const kind = normalizeKubeKind(node.kind);
  const namespace =
    !node.namespace || node.namespace === CLUSTER_SCOPE || isClusterScopedKind(kind) ? "" : node.namespace;
  return { id: node.id, kind, namespace, name: node.name };
}

function navNamespace(peer: PeerInfo): string | null {
  if (!peer.namespace || peer.namespace === CLUSTER_SCOPE || isClusterScopedKind(peer.kind)) {
    return null;
  }
  return peer.namespace;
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

export default function RelationshipsTab({ detail, onNavigateObject }: KubeDetailTabProps) {
  const { section } = useSections("k8s-detail.relationships", REL_SECTIONS);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);

  const { centerPeer, incoming, outgoing } = useMemo(() => {
    const byId = new Map<string, PeerInfo>();
    for (const node of detail.related.graphNodes) {
      byId.set(node.id, peerFromNode(node));
    }
    const center: PeerInfo = byId.get(detail.id) ?? {
      id: detail.id,
      kind: normalizeKubeKind(detail.kind),
      namespace: detail.namespace ?? "",
      name: detail.name,
    };
    byId.set(detail.id, center);

    const resolve = (id: string): PeerInfo => byId.get(id) ?? parsePeerFromId(id);

    const inRows: RelationRow[] = [];
    const outRows: RelationRow[] = [];
    const seen = new Set<string>();

    for (const edge of detail.related.graphEdges) {
      const dedupKey = `${edge.from}->${edge.to}:${edge.family}:${edge.mechanism}`;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);
      if (edge.to === detail.id && edge.from !== detail.id) {
        inRows.push({ key: `in:${dedupKey}`, edge, peer: resolve(edge.from) });
      } else if (edge.from === detail.id && edge.to !== detail.id) {
        outRows.push({ key: `out:${dedupKey}`, edge, peer: resolve(edge.to) });
      }
    }

    return { centerPeer: center, incoming: inRows, outgoing: outRows };
  }, [detail]);

  const graphIncoming = useMemo(() => incoming.slice(0, MAX_GRAPH_ROW_PER_COLUMN), [incoming]);
  const graphOutgoing = useMemo(() => outgoing.slice(0, MAX_GRAPH_ROW_PER_COLUMN), [outgoing]);

  const layout = useMemo(() => {
    const rows = Math.max(graphIncoming.length, graphOutgoing.length, 1);
    const stageH = Math.max(150, rows * (NODE_H + GAP_Y) + 28);
    const xLeft = PAD_X;
    const xMid = xLeft + NODE_W + COL_GAP;
    const xRight = xMid + NODE_W + COL_GAP;
    const stageW = xRight + NODE_W + PAD_X;
    const midY = Math.round((stageH - NODE_H) / 2);

    const placeCol = (list: RelationRow[], x: number) => {
      if (list.length === 0) return [];
      const totalH = list.length * NODE_H + (list.length - 1) * GAP_Y;
      const startY = Math.round((stageH - totalH) / 2);
      return list.map((item, idx) => ({
        ...item,
        x,
        y: startY + idx * (NODE_H + GAP_Y),
      }));
    };

    const leftNodes = placeCol(graphIncoming, xLeft);
    const rightNodes = placeCol(graphOutgoing, xRight);
    const dx = COL_GAP * 0.55;

    const paths = [
      ...leftNodes.map((n) => {
        const x1 = n.x + NODE_W;
        const y1 = n.y + NODE_H / 2;
        const x2 = xMid;
        const y2 = midY + NODE_H / 2;
        return {
          key: n.key,
          edge: n.edge,
          from: n.peer,
          to: centerPeer,
          d: `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`,
        };
      }),
      ...rightNodes.map((n) => {
        const x1 = xMid + NODE_W;
        const y1 = midY + NODE_H / 2;
        const x2 = n.x;
        const y2 = n.y + NODE_H / 2;
        return {
          key: n.key,
          edge: n.edge,
          from: centerPeer,
          to: n.peer,
          d: `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`,
        };
      }),
    ];

    return { stageW, stageH, xMid, midY, leftNodes, rightNodes, paths };
  }, [centerPeer, graphIncoming, graphOutgoing]);

  const hasEdges = incoming.length > 0 || outgoing.length > 0;
  const graphTruncated =
    incoming.length > MAX_GRAPH_ROW_PER_COLUMN || outgoing.length > MAX_GRAPH_ROW_PER_COLUMN;

  const renderTable = (rows: RelationRow[], dir: "incoming" | "outgoing") => {
    if (rows.length === 0) {
      return <span className="dim">No {dir} relationships recorded for this object.</span>;
    }
    const labels = dir === "incoming" ? FAMILY_INCOMING : FAMILY_OUTGOING;
    return (
      <Table<RelationRow>
        size="small"
        pagination={false}
        rowKey="key"
        dataSource={rows}
        scroll={{ x: "max-content" }}
        columns={[
          {
            title: "Relation",
            key: "relation",
            width: 130,
            render: (_, row) => <Pill tone={FAMILY_TONE[row.edge.family]}>{labels[row.edge.family]}</Pill>,
          },
          {
            title: "Object",
            key: "object",
            render: (_, row) => (
              <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="row-link"
                  style={OBJ_LINK_STYLE}
                  onClick={() => onNavigateObject(row.peer.kind, navNamespace(row.peer), row.peer.name)}
                >
                  <KubeKindIcon kind={row.peer.kind} size={14} color={kindColor(row.peer.kind)} />
                  <Mono>{row.peer.name}</Mono>
                </button>
                {row.peer.namespace && row.peer.namespace !== detail.namespace ? (
                  <span className="mono dim" style={{ fontSize: 11.5 }}>
                    ({row.peer.namespace})
                  </span>
                ) : null}
              </span>
            ),
          },
          {
            title: "Kind",
            key: "kind",
            width: 170,
            render: (_, row) => <span className="muted">{kindLabel(row.peer.kind)}</span>,
          },
          {
            title: "Mechanism",
            key: "mechanism",
            render: (_, row) => <span className="mono dim">{row.edge.mechanism || "—"}</span>,
          },
        ]}
      />
    );
  };

  return (
    <div className="tab-stack">
      <div className="card">
        <div className="card-head" style={{ marginBottom: 12, flexWrap: "wrap" }}>
          <h3 className="section-title">Local Neighborhood</h3>
          <span className="dim note">
            {incoming.length} incoming · {outgoing.length} outgoing
            {hasEdges ? " · click any node to navigate" : ""}
            {graphTruncated ? ` · graph shows first ${MAX_GRAPH_ROW_PER_COLUMN} per side` : ""}
          </span>
          <span style={{ flex: 1 }} />
          <KubeEdgeLegend />
        </div>

        <div
          className="k8s-graph"
          style={{
            border: "1px solid var(--graphite)",
            borderRadius: 8,
            backgroundColor: "var(--void)",
            overflow: "auto",
            padding: 16,
            minHeight: 190,
          }}
        >
          {hasEdges ? (
            <div
              style={{
                position: "relative",
                margin: "0 auto",
                width: layout.stageW,
                height: layout.stageH,
              }}
            >
              <svg
                width={layout.stageW}
                height={layout.stageH}
                style={{ position: "absolute", inset: 0 }}
                aria-label="Local Kubernetes relationship graph"
              >
                <defs>
                  {(Object.keys(FAMILY_COLOR) as KubeEdgeFamily[]).map((family) => (
                    <marker
                      key={family}
                      id={`rel-arrow-${family}`}
                      viewBox="0 0 8 8"
                      refX="7"
                      refY="4"
                      markerWidth="5"
                      markerHeight="5"
                      orient="auto"
                    >
                      <path d="M0,0 L8,4 L0,8 z" fill={FAMILY_COLOR[family]} />
                    </marker>
                  ))}
                </defs>
                {layout.paths.map((item) => {
                  const isHighlighted = hoveredKey === item.key;
                  const faded = hoveredKey != null && !isHighlighted;
                  const cls = ["k8s-edge", item.edge.family, isHighlighted ? "hov" : "", faded ? "fade" : ""]
                    .filter(Boolean)
                    .join(" ");
                  return (
                    <Tooltip
                      key={item.key}
                      mouseEnterDelay={0.1}
                      arrow={false}
                      title={
                        <div className="k8s-tip k8s-edge-tip">
                          <span className="mono">
                            {item.from.kind}/{item.from.name}
                          </span>
                          <span className={`fam ${item.edge.family}`}>
                            {FAMILY_OUTGOING[item.edge.family]}
                          </span>
                          <span className="mono">
                            {item.to.kind}/{item.to.name}
                          </span>
                          {item.edge.mechanism ? <span className="why">{item.edge.mechanism}</span> : null}
                        </div>
                      }
                    >
                      <g
                        onMouseEnter={() => setHoveredKey(item.key)}
                        onMouseLeave={() => setHoveredKey(null)}
                      >
                        <path className={cls} d={item.d} markerEnd={`url(#rel-arrow-${item.edge.family})`} />
                        <path className="k8s-edge-hit" d={item.d} />
                      </g>
                    </Tooltip>
                  );
                })}
              </svg>

              {layout.leftNodes.map((n) => (
                <Tooltip
                  key={n.key}
                  mouseEnterDelay={0.2}
                  title={`${kindLabel(n.peer.kind)} / ${n.peer.name}${n.edge.mechanism ? ` · ${n.edge.mechanism}` : ""}`}
                >
                  <button
                    type="button"
                    className={`k8s-gnode${hoveredKey === n.key ? " hov" : ""}`}
                    style={{ left: n.x, top: n.y, width: NODE_W, height: NODE_H }}
                    onMouseEnter={() => setHoveredKey(n.key)}
                    onMouseLeave={() => setHoveredKey(null)}
                    onClick={() => onNavigateObject(n.peer.kind, navNamespace(n.peer), n.peer.name)}
                  >
                    <KubeKindIcon kind={n.peer.kind} size={15} color={kindColor(n.peer.kind)} />
                    <span className="nm mono truncate">{n.peer.name}</span>
                    <span className="sub truncate">
                      {n.edge.mechanism
                        ? `${FAMILY_OUTGOING[n.edge.family]}: ${n.edge.mechanism}`
                        : kindLabel(n.peer.kind)}
                    </span>
                  </button>
                </Tooltip>
              ))}

              <div
                className="k8s-gnode sel static"
                style={{
                  left: layout.xMid,
                  top: layout.midY,
                  width: NODE_W,
                  height: NODE_H,
                  cursor: "default",
                }}
              >
                <KubeKindIcon kind={centerPeer.kind} size={15} color={kindColor(centerPeer.kind)} />
                <span className="nm mono truncate">{centerPeer.name}</span>
                <span className="sub truncate">
                  {kindLabel(centerPeer.kind)}
                  {centerPeer.namespace ? ` · ${centerPeer.namespace}` : " · cluster"}
                </span>
              </div>

              {layout.rightNodes.map((n) => (
                <Tooltip
                  key={n.key}
                  mouseEnterDelay={0.2}
                  title={`${kindLabel(n.peer.kind)} / ${n.peer.name}${n.edge.mechanism ? ` · ${n.edge.mechanism}` : ""}`}
                >
                  <button
                    type="button"
                    className={`k8s-gnode${hoveredKey === n.key ? " hov" : ""}`}
                    style={{ left: n.x, top: n.y, width: NODE_W, height: NODE_H }}
                    onMouseEnter={() => setHoveredKey(n.key)}
                    onMouseLeave={() => setHoveredKey(null)}
                    onClick={() => onNavigateObject(n.peer.kind, navNamespace(n.peer), n.peer.name)}
                  >
                    <KubeKindIcon kind={n.peer.kind} size={15} color={kindColor(n.peer.kind)} />
                    <span className="nm mono truncate">{n.peer.name}</span>
                    <span className="sub truncate">
                      {n.edge.mechanism
                        ? `${FAMILY_OUTGOING[n.edge.family]}: ${n.edge.mechanism}`
                        : kindLabel(n.peer.kind)}
                    </span>
                  </button>
                </Tooltip>
              ))}
            </div>
          ) : (
            <div style={{ padding: "36px 16px" }}>
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="Isolated object — no incoming or outgoing relationships found."
              />
            </div>
          )}
        </div>
      </div>

      <Section
        id="incoming"
        title="Incoming References"
        {...section}
        extra={<span className="dim note">{incoming.length}</span>}
      >
        {renderTable(incoming, "incoming")}
      </Section>

      <Section
        id="outgoing"
        title="Outgoing References"
        {...section}
        extra={<span className="dim note">{outgoing.length}</span>}
      >
        {renderTable(outgoing, "outgoing")}
      </Section>
    </div>
  );
}
