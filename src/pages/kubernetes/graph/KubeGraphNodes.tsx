import { Button, Tooltip } from "antd";
import { useMemo } from "react";
import type { KubeNode, KubeSnapshot } from "../../../types/kubernetes";
import { KubeKindIcon } from "../KubeKindIcon";
import { edgesAround, kindColor, kindLabel, relativeAge, stateColor } from "../model";
import { type Box, FAMILY_LABEL, FAMILY_LABEL_INCOMING, FRAME_PAD } from "./constants";
import { rowHeight, truncate } from "./layout";

function NodeTip({
  node,
  snapshot,
  hiddenKinds,
}: {
  node: KubeNode;
  snapshot: KubeSnapshot;
  hiddenKinds: Set<string>;
}) {
  const byId = useMemo(() => new Map(snapshot.nodes.map((item) => [item.id, item])), [snapshot.nodes]);
  const relations = edgesAround(node.id, snapshot.edges)
    .filter((edge) => {
      const other = byId.get(edge.from === node.id ? edge.to : edge.from);
      return other != null && !hiddenKinds.has(other.kind);
    })
    .slice(0, 5);
  return (
    <div className="k8s-tip">
      <div className="k8s-tip-head">
        <span className="sw" style={{ background: kindColor(node.kind) }} />
        {kindLabel(node.kind)} · {node.namespace}
      </div>
      <div className="k8s-tip-name mono">{node.name}</div>
      <div className="k8s-tip-grid">
        {node.details.map((detail) => (
          <span key={detail.label} className="k8s-tip-row">
            <span className="k">{detail.label}</span>
            <span className={detail.mono ? "v mono truncate" : "v truncate"}>{detail.value}</span>
          </span>
        ))}
        <span className="k8s-tip-row">
          <span className="k">Age</span>
          <span className="v truncate">{relativeAge(node.createdAt)}</span>
        </span>
      </div>
      {relations.length ? (
        <div className="k8s-tip-rel">
          {relations.map((edge) => {
            const outgoing = edge.from === node.id;
            const other = byId.get(outgoing ? edge.to : edge.from);
            if (!other) return null;
            return (
              <span key={`${edge.from}:${edge.to}:${edge.family}`} className="rel">
                <span className={`fam ${edge.family}`}>
                  {(outgoing ? FAMILY_LABEL : FAMILY_LABEL_INCOMING)[edge.family]}
                </span>
                <span className="who mono truncate">
                  {other.kind}/{other.name}
                </span>
                <span className="why">{edge.mechanism}</span>
              </span>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

export function KubeGraphNodeLayer({
  visibleNodes,
  position,
  framed,
  selectedId,
  hovered,
  snapshot,
  hiddenKinds,
  onHoverChange,
  onSelect,
  onOpen,
}: {
  visibleNodes: KubeNode[];
  position: Map<string, Box>;
  framed: Set<string>;
  selectedId: string | null;
  hovered: string | null;
  snapshot: KubeSnapshot;
  hiddenKinds: Set<string>;
  onHoverChange: (id: string | null) => void;
  onSelect: (id: string) => void;
  onOpen: (node: KubeNode) => void;
}) {
  return (
    <>
      {visibleNodes.map((node) => {
        const box = position.get(node.id);
        if (!box) return null;
        const isSelected = selectedId === node.id;
        const selectedClass = isSelected ? " sel" : "";
        const hoverClass = hovered === node.id ? " hov" : "";
        const isFrame = framed.has(node.id);
        const headClass = isFrame ? " head" : "";
        return (
          <Tooltip
            key={node.id}
            title={<NodeTip node={node} snapshot={snapshot} hiddenKinds={hiddenKinds} />}
            placement="top"
            mouseEnterDelay={0.25}
            arrow={false}
            onOpenChange={(open) => onHoverChange(open ? node.id : null)}
          >
            <div
              className={`k8s-gnode${headClass}${selectedClass}${hoverClass}${node.kind === "Pod" ? " has-st" : ""}`}
              style={
                isFrame
                  ? {
                      left: box.x + FRAME_PAD,
                      top: box.y + FRAME_PAD,
                      width: box.w - FRAME_PAD * 2,
                      height: rowHeight(node.kind),
                    }
                  : { left: box.x, top: box.y, width: box.w, height: box.h }
              }
            >
              <Button
                type="text"
                className="k8s-gnode-hit"
                aria-label={`Select ${node.kind} ${node.name}`}
                onClick={() => onSelect(node.id)}
              />
              <KubeKindIcon kind={node.kind} size={16} color={kindColor(node.kind)} />
              <Button
                type="text"
                className="nm mono truncate"
                aria-label={`Open ${node.kind}/${node.name} details`}
                onClick={() => onOpen(node)}
              >
                {truncate(node.name, 28)}
              </Button>
              <span className="sub truncate">{truncate(node.subtitle ?? kindLabel(node.kind), 34)}</span>
              {node.kind === "Pod" ? (
                <span
                  className="st"
                  style={{ background: stateColor(node.state) }}
                  aria-label={node.state ?? "Unknown"}
                />
              ) : null}
            </div>
          </Tooltip>
        );
      })}
    </>
  );
}
