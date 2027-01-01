import { Button, Empty, Tooltip } from "antd";
import { type ComponentProps, useMemo, useState } from "react";
import { AppErrorBoundary } from "../../components/boundaries";
import { GRAPH_ZOOM_DEFAULT } from "../../stores/kubernetesStore";
import type { KubeNode, KubeSnapshot } from "../../types/kubernetes";
import { KubeEdgeLegend, KubeGraphEdgeLayer } from "./graph/KubeGraphEdges";
import { KubeGraphNodeLayer } from "./graph/KubeGraphNodes";
import { computeLanes, computeLitNodes, groupNodes, layoutGroups } from "./graph/layout";
import { useGraphViewport } from "./graph/useGraphViewport";

export { KubeEdgeLegend };

function KubeGraphInner({
  snapshot,
  namespaces,
  grouped,
  hiddenKinds,
  selectedId,
  onSelect,
  onOpen,
  onClear,
}: {
  snapshot: KubeSnapshot;
  namespaces: string[];
  grouped: boolean;
  hiddenKinds: Set<string>;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onOpen: (node: KubeNode) => void;
  onClear: () => void;
}) {
  const [hovered, setHovered] = useState<string | null>(null);

  const visibleNodes = useMemo(() => {
    const scope = new Set(namespaces);
    return snapshot.nodes.filter((node) => scope.has(node.namespace) && !hiddenKinds.has(node.kind));
  }, [snapshot.nodes, namespaces, hiddenKinds]);

  const hasGraph = visibleNodes.length > 0;
  const { scrollRef, stageRef, viewportWidth, zoom, applyZoom, panning, startPan, handleClick } =
    useGraphViewport({ hasGraph, selectedId, onClear });

  const lanes = useMemo(() => computeLanes(viewportWidth ?? 820), [viewportWidth]);

  const groups = useMemo(
    () => groupNodes(visibleNodes, namespaces, grouped),
    [visibleNodes, namespaces, grouped],
  );

  const model = useMemo(
    () => layoutGroups(groups, snapshot.edges, lanes, grouped),
    [groups, snapshot.edges, lanes, grouped],
  );

  const nodeById = useMemo(() => new Map(snapshot.nodes.map((node) => [node.id, node])), [snapshot.nodes]);
  const framed = new Set(model.frameOf.values());
  // Hover previews another node's arrows; otherwise the selected node keeps its own lit.
  const active = hovered ?? (selectedId != null && model.position.has(selectedId) ? selectedId : null);
  const lit = computeLitNodes(active, model.frameOf);

  if (visibleNodes.length === 0) {
    return (
      <div className="k8s-graph-empty">
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No objects to show" />
      </div>
    );
  }

  return (
    <>
      {zoom !== GRAPH_ZOOM_DEFAULT ? (
        <Button
          type="text"
          className="k8s-zoom-reset"
          onClick={() => applyZoom(GRAPH_ZOOM_DEFAULT)}
          title="Reset graph zoom to 100%"
        >
          Reset zoom · {Math.round(zoom * 100)}%
        </Button>
      ) : null}
      <div
        className={panning ? "k8s-graph-scroll panning" : "k8s-graph-scroll"}
        ref={scrollRef}
        onPointerDown={startPan}
        onClickCapture={handleClick}
      >
        <div
          ref={stageRef}
          className="k8s-graph-stage"
          style={{ width: model.width * zoom, height: model.height * zoom }}
        >
          <div
            className="k8s-graph"
            style={{ width: model.width, height: model.height, transform: `scale(${zoom})` }}
          >
            {[...framed].map((id) => {
              const box = model.position.get(id);
              if (!box) return null;
              return (
                <div
                  key={id}
                  className="k8s-frame"
                  style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
                />
              );
            })}

            <KubeGraphEdgeLayer
              width={model.width}
              height={model.height}
              edges={model.edges}
              lit={lit}
              active={active}
              nodeById={nodeById}
            />

            {lanes.map((lane) => (
              <Tooltip key={lane.label} title={lane.tip}>
                <span className="k8s-lane" style={{ left: lane.x, width: lane.width }}>
                  {lane.label}
                </span>
              </Tooltip>
            ))}

            {model.bands.map((band) => (
              <span key={band.namespace} className="k8s-band" style={{ top: band.y + 2 }}>
                {band.namespace}
              </span>
            ))}

            <KubeGraphNodeLayer
              visibleNodes={visibleNodes}
              position={model.position}
              framed={framed}
              selectedId={selectedId}
              hovered={hovered}
              snapshot={snapshot}
              hiddenKinds={hiddenKinds}
              onHoverChange={setHovered}
              onSelect={onSelect}
              onOpen={onOpen}
            />
          </div>
        </div>
      </div>
    </>
  );
}

export default function KubeGraph(props: ComponentProps<typeof KubeGraphInner>) {
  return (
    <AppErrorBoundary variant="widget" scope="widget:KubeGraph" title="Cluster graph failed to render">
      <KubeGraphInner {...props} />
    </AppErrorBoundary>
  );
}
