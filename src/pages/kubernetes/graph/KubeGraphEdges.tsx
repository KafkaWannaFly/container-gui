import { Tooltip } from "antd";
import type { KubeEdgeFamily, KubeNode } from "../../../types/kubernetes";
import { FAMILY_COLOR, FAMILY_LABEL, FAMILY_LEGEND, type RoutedEdge } from "./constants";

export function KubeEdgeLegend() {
  return (
    <span className="k8s-legend" aria-label="Relation legend">
      {FAMILY_LEGEND.map((item) => (
        <Tooltip key={item.family} title={item.title}>
          <span className="k8s-legend-item">
            <span className={`k8s-swatch ${item.family}`} />
            {item.label}
          </span>
        </Tooltip>
      ))}
    </span>
  );
}

export function KubeGraphEdgeLayer({
  width,
  height,
  edges,
  lit,
  active,
  nodeById,
}: {
  width: number;
  height: number;
  edges: RoutedEdge[];
  lit: Set<string>;
  active: string | null;
  nodeById: Map<string, KubeNode>;
}) {
  return (
    <svg width={width} height={height} aria-label="Kubernetes relationship graph">
      <defs>
        {(Object.keys(FAMILY_COLOR) as KubeEdgeFamily[]).map((family) => (
          <marker
            key={family}
            id={`k8s-arrow-${family}`}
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
      {edges.map(({ edge, path }) => {
        const isHighlighted = lit.has(edge.from) || lit.has(edge.to);
        const faded = active != null && !isHighlighted;
        const className = ["k8s-edge", edge.family, isHighlighted ? "hov" : "", faded ? "fade" : ""]
          .filter(Boolean)
          .join(" ");
        const from = nodeById.get(edge.from);
        const to = nodeById.get(edge.to);
        return (
          <Tooltip
            key={`${edge.from}:${edge.to}:${edge.family}`}
            title={
              from && to ? (
                <div className="k8s-tip k8s-edge-tip">
                  <span className="mono">
                    {from.kind}/{from.name}
                  </span>
                  <span className={`fam ${edge.family}`}>{FAMILY_LABEL[edge.family]}</span>
                  <span className="mono">
                    {to.kind}/{to.name}
                  </span>
                  {edge.mechanism ? <span className="why">{edge.mechanism}</span> : null}
                </div>
              ) : null
            }
            mouseEnterDelay={0.1}
            arrow={false}
          >
            <g className="k8s-edge-group">
              <path className={className} d={path} markerEnd={`url(#k8s-arrow-${edge.family})`} />
              <path className="k8s-edge-hit" d={path} />
            </g>
          </Tooltip>
        );
      })}
    </svg>
  );
}
