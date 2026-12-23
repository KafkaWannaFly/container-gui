import { useSize } from "ahooks";
import { Empty, Tooltip } from "antd";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { KubeEdge, KubeEdgeFamily, KubeNode, KubeSnapshot } from "../../types/kubernetes";
import { KubeKindIcon } from "./KubeKindIcon";
import { ALL_NAMESPACES, edgesAround, kindColor, kindLabel, relativeAge, stateColor } from "./model";

type Lane = { label: string; tip: string; x: number; width: number };

const LANE_HEADINGS = [
  { label: "ENTRY", tip: "Where outside traffic comes in: Ingress" },
  { label: "ROUTING", tip: "A stable address that sends traffic to Pods: Service" },
  {
    label: "CONTROL",
    tip: "What creates and scales Pods: Deployment, StatefulSet, DaemonSet, Job, HorizontalPodAutoscaler",
  },
  { label: "RUNTIME", tip: "What is actually running: Pod" },
  {
    label: "DEPENDENCY",
    tip: "What Pods use or are restricted by: ConfigMap, Secret, PersistentVolumeClaim, ServiceAccount, NetworkPolicy",
  },
];
/** Relative lane widths; normalized to the panel so the graph fits without a scrollbar. */
const LANE_RATIOS = [0.14, 0.15, 0.21, 0.23, 0.18];
const LANE_MIN_WIDTHS = [80, 80, 112, 128, 100];

function computeLanes(width: number): Lane[] {
  const gap = Math.max(32, Math.min(56, width * 0.047));
  // Leave a small right gutter so subpixel rounding never creates a
  // horizontal scrollbar just for one or two pixels.
  const target = width * 0.97;
  const usable = Math.max(0, target - 10 - 16 - gap * 4);
  const totalRatio = LANE_RATIOS.reduce((sum, ratio) => sum + ratio, 0);
  const lanes: Lane[] = [];
  let x = 10;
  LANE_RATIOS.forEach((ratio, index) => {
    const laneWidth = Math.max(Math.floor((ratio / totalRatio) * usable), LANE_MIN_WIDTHS[index]);
    lanes.push({ ...LANE_HEADINGS[index], x, width: laneWidth });
    x += laneWidth + gap;
  });
  return lanes;
}

const LANE_OF: Record<string, number> = {
  Ingress: 0,
  Service: 1,
  Deployment: 2,
  StatefulSet: 2,
  DaemonSet: 2,
  Job: 2,
  HPA: 2,
  Pod: 3,
  ConfigMap: 4,
  Secret: 4,
  PVC: 4,
  ServiceAccount: 4,
  NetworkPolicy: 4,
};

const ROW_HEIGHT: Record<string, number> = {
  Ingress: 46,
  Service: 44,
  Deployment: 52,
  StatefulSet: 52,
  DaemonSet: 52,
  Job: 52,
  HPA: 46,
  Pod: 46,
  ConfigMap: 38,
  Secret: 38,
  PVC: 38,
  ServiceAccount: 38,
  NetworkPolicy: 46,
};

const FAMILY_COLOR: Record<KubeEdgeFamily, string> = {
  own: "var(--ash)",
  target: "var(--teal)",
  use: "var(--lav)",
};

const FAMILY_LABEL: Record<KubeEdgeFamily, string> = {
  own: "owns",
  target: "targets",
  use: "uses",
};

/** The same relations read from the object the arrow points at. */
const FAMILY_LABEL_INCOMING: Record<KubeEdgeFamily, string> = {
  own: "owned by",
  target: "targeted by",
  use: "used by",
};

const MIN_ZOOM = 0.4;
const MAX_ZOOM = 2.5;
/** How many pixels the pointer must travel before a press becomes a pan. */
const PAN_THRESHOLD = 4;
/** Vertical space between neighbouring objects in a lane. */
const NODE_GAP = 16;

function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
}

type Box = { x: number; y: number; w: number; h: number };

function mean(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function rowHeight(kind: string): number {
  return ROW_HEIGHT[kind] ?? 46;
}

function laneOf(kind: string): number {
  return LANE_OF[kind] ?? 4;
}

function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function layout(
  nodes: KubeNode[],
  allEdges: KubeEdge[],
  lanes: Lane[],
  top = 0,
): { position: Map<string, Box>; edges: { edge: KubeEdge; path: string }[]; width: number; height: number } {
  const ids = new Set(nodes.map((node) => node.id));
  const position = new Map<string, Box>();
  const want = new Map<string, number | null>();

  const center = (id: string): number | null => {
    const box = position.get(id);
    return box ? box.y + box.h / 2 : null;
  };
  const neighbors = (id: string): string[] =>
    allEdges
      .filter((edge) => edge.from === id || edge.to === id)
      .map((edge) => (edge.from === id ? edge.to : edge.from))
      .filter((other) => ids.has(other));
  const meanCenter = (id: string): number | null => {
    const centers = neighbors(id)
      .map(center)
      .filter((value): value is number => value != null);
    return centers.length ? mean(centers) : null;
  };
  const setWant = (node: KubeNode, value: number | null) => {
    want.set(node.id, value == null ? null : value - rowHeight(node.kind) / 2);
  };
  const placeLane = (lane: number, laneNodes: KubeNode[]) => {
    const items = [...laneNodes].sort((a, b) => {
      const da = want.get(a.id);
      const db = want.get(b.id);
      if (da == null && db == null) return a.name.localeCompare(b.name);
      if (da == null) return 1;
      if (db == null) return -1;
      return da - db;
    });
    let cursor = -Infinity;
    for (const node of items) {
      const height = rowHeight(node.kind);
      const desired = want.get(node.id);
      const y = Math.max(desired ?? top + 30, cursor + NODE_GAP, top + 24);
      position.set(node.id, {
        x: lanes[lane].x,
        y,
        w: lanes[lane].width,
        h: height,
      });
      cursor = y + height;
    }
  };

  // Runtime lane first: Pods anchor every other lane.
  const ownerOf = new Map<string, string>();
  for (const edge of allEdges) {
    if (edge.family === "own") ownerOf.set(edge.to, edge.from);
  }
  const pods = nodes
    .filter((node) => node.kind === "Pod")
    .sort((a, b) => {
      const oa = ownerOf.get(a.id) ?? "~";
      const ob = ownerOf.get(b.id) ?? "~";
      return oa.localeCompare(ob) || a.name.localeCompare(b.name);
    });
  let y = top + 30;
  let previousOwner: string | null = null;
  for (const pod of pods) {
    const owner = ownerOf.get(pod.id) ?? null;
    if (previousOwner !== null && owner !== previousOwner) y += 14;
    position.set(pod.id, {
      x: lanes[3].x,
      y,
      w: lanes[3].width,
      h: rowHeight("Pod"),
    });
    y += rowHeight("Pod") + NODE_GAP;
    previousOwner = owner;
  }

  // Control lane: workloads sit on their Pods; HPA sits just below its target.
  const control = nodes.filter((node) => laneOf(node.kind) === 2);
  const owners = control.filter((node) => node.kind !== "HPA");
  const controllers = control.filter((node) => node.kind === "HPA");
  for (const node of owners) setWant(node, meanCenter(node.id));
  // Place owners provisionally so an HPA can anchor below its target; the
  // lane pass below then resolves overlaps without losing that anchor.
  for (const node of owners) {
    const desired = want.get(node.id);
    position.set(node.id, {
      x: lanes[2].x,
      y: desired ?? top + 30,
      w: lanes[2].width,
      h: rowHeight(node.kind),
    });
  }
  for (const node of controllers) {
    const center = meanCenter(node.id);
    setWant(node, center == null ? null : center + 46);
  }
  placeLane(2, control);

  // Routing, entry and dependencies centre on whatever they point at.
  const services = nodes.filter((node) => laneOf(node.kind) === 1);
  for (const node of services) setWant(node, meanCenter(node.id));
  placeLane(1, services);

  const entries = nodes.filter((node) => laneOf(node.kind) === 0);
  for (const node of entries) setWant(node, meanCenter(node.id));
  placeLane(0, entries);

  const dependencies = nodes.filter((node) => laneOf(node.kind) === 4);
  for (const node of dependencies) setWant(node, meanCenter(node.id));
  placeLane(4, dependencies);

  let width = 16;
  let height = top + 16;
  for (const box of position.values()) {
    width = Math.max(width, box.x + box.w + 16);
    height = Math.max(height, box.y + box.h + 16);
  }

  // Lines that skip the control lane cross it between cards, so they never look
  // like they connect to a workload.
  const crossing = lanes[2];
  const blocks = [...position.values()].filter((box) => box.x === crossing.x).sort((a, b) => a.y - b.y);
  const gapNear = (y: number) => {
    let best = y;
    let distance = Infinity;
    let from = top + 24;
    for (const box of [...blocks, { y: Infinity, h: 0 }]) {
      const inset = Math.min(5, (box.y - from) / 2);
      if (inset >= 0) {
        const candidate = Math.min(Math.max(y, from + inset), box.y - inset);
        if (Math.abs(candidate - y) < distance) {
          best = candidate;
          distance = Math.abs(candidate - y);
        }
      }
      from = Math.max(from, box.y + box.h);
    }
    return best;
  };

  const routed = allEdges.flatMap((edge) => {
    const source = position.get(edge.from);
    const target = position.get(edge.to);
    if (!source || !target) return [];
    let path: string;
    if (Math.abs(source.x - target.x) < 1) {
      const x = source.x + source.w / 2;
      const down = target.y > source.y;
      const y1 = down ? source.y + source.h : source.y;
      const y2 = down ? target.y : target.y + target.h;
      const direction = down ? 1 : -1;
      path = `M${x},${y1} C${x},${y1 + direction * 22} ${x},${y2 - direction * 22} ${x},${y2}`;
    } else if (blocks.length && source.x < crossing.x && target.x > crossing.x) {
      const x1 = source.x + source.w;
      const y1 = source.y + source.h / 2;
      const x2 = target.x;
      const y2 = target.y + target.h / 2;
      const left = crossing.x;
      const right = crossing.x + crossing.width;
      const y = gapNear((y1 + y2) / 2);
      const into = (left - x1) * 0.55;
      const out = (x2 - right) * 0.55;
      path = `M${x1},${y1} C${x1 + into},${y1} ${left - into},${y} ${left},${y} H${right} C${right + out},${y} ${x2 - out},${y2} ${x2},${y2}`;
    } else {
      const x1 = source.x + source.w;
      const y1 = source.y + source.h / 2;
      const x2 = target.x;
      const y2 = target.y + target.h / 2;
      const dx = Math.max(36, (x2 - x1) * 0.55);
      path = `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`;
    }
    return [{ edge, path }];
  });

  // Keep the lane rules readable while routing needs the same coordinates.
  return { position, edges: routed, width, height };
}

type GraphGroup = { namespace: string; nodes: KubeNode[] };
type GraphLayout = {
  position: Map<string, Box>;
  edges: { edge: KubeEdge; path: string }[];
  width: number;
  height: number;
  bands: { namespace: string; y: number }[];
};

/** Extra room between the lane labels and the first objects. */
const LANE_HEAD_GAP = 10;
/** Breathing room above the first band, under the lane labels. */
const BAND_TOP = 26 + LANE_HEAD_GAP;
const BAND_GAP = 26;

/** Split visible nodes into one group per namespace, alphabetical. */
function groupNodes(nodes: KubeNode[], namespace: string): GraphGroup[] {
  if (namespace !== ALL_NAMESPACES) return [{ namespace, nodes }];
  const groups = new Map<string, KubeNode[]>();
  for (const node of nodes) {
    const list = groups.get(node.namespace) ?? [];
    list.push(node);
    groups.set(node.namespace, list);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, list]) => ({ namespace: key, nodes: list }));
}

/**
 * All namespaces are drawn as stacked bands, each laid out independently so
 * their lanes never interleave. Edges never cross a namespace boundary, so
 * routing stays inside the band that owns both endpoints.
 */
function layoutGroups(
  groups: GraphGroup[],
  allEdges: KubeEdge[],
  lanes: Lane[],
  banded: boolean,
): GraphLayout {
  if (!banded) {
    const single = layout(groups[0]?.nodes ?? [], allEdges, lanes, LANE_HEAD_GAP);
    return { ...single, bands: [] };
  }
  const position = new Map<string, Box>();
  const edges: { edge: KubeEdge; path: string }[] = [];
  const bands: { namespace: string; y: number }[] = [];
  let width = 16;
  let height = BAND_TOP;
  let cursor = BAND_TOP;
  for (const group of groups) {
    bands.push({ namespace: group.namespace, y: cursor });
    const block = layout(group.nodes, allEdges, lanes, cursor);
    for (const [id, box] of block.position) position.set(id, box);
    edges.push(...block.edges);
    width = Math.max(width, block.width);
    height = Math.max(height, block.height);
    cursor = block.height + BAND_GAP;
  }
  return { position, edges, width, height, bands };
}

function NodeTip({
  node,
  snapshot,
  hiddenKinds,
  hiddenFamilies,
}: {
  node: KubeNode;
  snapshot: KubeSnapshot;
  hiddenKinds: Set<string>;
  hiddenFamilies: Set<KubeEdgeFamily>;
}) {
  const byId = useMemo(() => new Map(snapshot.nodes.map((item) => [item.id, item])), [snapshot.nodes]);
  const relations = edgesAround(node.id, snapshot.edges)
    .filter((edge) => {
      if (hiddenFamilies.has(edge.family)) return false;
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
            <span className={detail.mono ? "v mono" : "v"}>{detail.value}</span>
          </span>
        ))}
        <span className="k8s-tip-row">
          <span className="k">Age</span>
          <span className="v">{relativeAge(node.createdAt)}</span>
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
                <span className="who mono">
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

export default function KubeGraph({
  snapshot,
  namespace,
  hiddenKinds,
  hiddenFamilies,
  selectedId,
  onSelect,
  onClear,
}: {
  snapshot: KubeSnapshot;
  namespace: string;
  hiddenKinds: Set<string>;
  hiddenFamilies: Set<KubeEdgeFamily>;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onClear: () => void;
}) {
  const [hovered, setHovered] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [panning, setPanning] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const zoomRef = useRef(1);
  // Pointer anchor kept across the zoom re-render so the point under the
  // cursor stays put. Content coordinates are unscaled graph units.
  const anchorRef = useRef<{ clientX: number; clientY: number; x: number; y: number } | null>(null);
  const panRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    left: number;
    top: number;
    active: boolean;
  } | null>(null);
  const suppressClickRef = useRef(false);
  const size = useSize(() => scrollRef.current);
  const lanes = useMemo(() => computeLanes(size?.width ?? 820), [size?.width]);

  const visibleNodes = useMemo(
    () =>
      snapshot.nodes.filter(
        (node) =>
          (namespace === ALL_NAMESPACES || node.namespace === namespace) && !hiddenKinds.has(node.kind),
      ),
    [snapshot.nodes, namespace, hiddenKinds],
  );

  const groups = useMemo(() => groupNodes(visibleNodes, namespace), [visibleNodes, namespace]);

  const model = useMemo(
    () => layoutGroups(groups, snapshot.edges, lanes, namespace === ALL_NAMESPACES),
    [groups, snapshot.edges, lanes, namespace],
  );

  const hasGraph = visibleNodes.length > 0;
  // Hover previews another node's arrows; otherwise the selected node keeps its own lit.
  const active = hovered ?? (selectedId != null && model.position.has(selectedId) ? selectedId : null);

  useEffect(() => {
    if (!selectedId) return;
    scrollRef.current
      ?.querySelector(".k8s-gnode.sel")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [selectedId]);

  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

  // Ctrl+wheel zooms around the pointer; Shift+wheel pans horizontally. Plain
  // wheel keeps the native vertical scroll, so the listener must be non-passive
  // only for the modifiers it actually handles. React registers wheel as
  // passive, hence the native listener.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      const unit = event.deltaMode === 1 ? 16 : 1;
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        const delta = event.deltaY * unit;
        const current = zoomRef.current;
        const next = clampZoom(current * Math.exp(-delta * 0.002));
        if (next === current) return;
        const stage = stageRef.current;
        const rect = stage?.getBoundingClientRect();
        anchorRef.current = rect
          ? {
              clientX: event.clientX,
              clientY: event.clientY,
              x: (event.clientX - rect.left) / current,
              y: (event.clientY - rect.top) / current,
            }
          : null;
        zoomRef.current = next;
        setZoom(next);
        return;
      }
      if (event.shiftKey && !event.altKey) {
        // Some platforms already swap deltas for Shift; use whichever axis has
        // the movement so a wheel notch always pans sideways exactly once.
        const delta = (event.deltaX || event.deltaY) * unit;
        if (delta !== 0) {
          event.preventDefault();
          el.scrollLeft += delta;
        }
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [hasGraph]);

  // The stage has its new size only after the zoom render: nudge the native
  // scroll so the anchored graph point lands back under the pointer.
  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    anchorRef.current = null;
    const el = scrollRef.current;
    const stage = stageRef.current;
    if (!anchor || !el || !stage) return;
    const rect = stage.getBoundingClientRect();
    el.scrollLeft += rect.left + anchor.x * zoom - anchor.clientX;
    el.scrollTop += rect.top + anchor.y * zoom - anchor.clientY;
  }, [zoom]);

  // Drag to pan. Tracking starts on press but only becomes a pan after the
  // pointer travels a few pixels, so plain clicks on nodes still select them.
  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      const pan = panRef.current;
      if (!pan || pan.pointerId !== event.pointerId) return;
      const el = scrollRef.current;
      if (!el) return;
      if ((event.buttons & 1) === 0) {
        // The button was released where we never saw the pointerup.
        panRef.current = null;
        setPanning(false);
        return;
      }
      const dx = event.clientX - pan.startX;
      const dy = event.clientY - pan.startY;
      if (!pan.active) {
        if (Math.abs(dx) < PAN_THRESHOLD && Math.abs(dy) < PAN_THRESHOLD) return;
        pan.active = true;
        setPanning(true);
      }
      event.preventDefault();
      el.scrollLeft = pan.left - dx;
      el.scrollTop = pan.top - dy;
    };
    const onUp = (event: PointerEvent) => {
      const pan = panRef.current;
      if (!pan || pan.pointerId !== event.pointerId) return;
      if (pan.active) {
        // The press ended as a drag, not a click: drop the click that follows
        // so the node it happened to end over is not selected.
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 0);
      }
      panRef.current = null;
      setPanning(false);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, []);

  const startPan = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey) return;
    const el = scrollRef.current;
    if (!el) return;
    panRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      left: el.scrollLeft,
      top: el.scrollTop,
      active: false,
    };
  };

  const handleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    // The click that ends a pan selects and clears nothing.
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const el = event.currentTarget;
    const target = event.target as Element;
    // Tooltips are portals, so their clicks arrive here without being inside the graph.
    if (!el.contains(target) || target.closest(".k8s-gnode")) return;
    const rect = el.getBoundingClientRect();
    const onScrollbar =
      event.clientX - rect.left >= el.clientWidth || event.clientY - rect.top >= el.clientHeight;
    if (!onScrollbar) onClear();
  };

  if (visibleNodes.length === 0) {
    return (
      <div className="k8s-graph-empty">
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No objects to show" />
      </div>
    );
  }

  return (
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
          <svg width={model.width} height={model.height} aria-label="Kubernetes relationship graph">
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
            {model.edges.map(({ edge, path }) => {
              if (hiddenFamilies.has(edge.family)) return null;
              const isHighlighted = active != null && (edge.from === active || edge.to === active);
              const faded = active != null && !isHighlighted;
              const className = ["k8s-edge", edge.family, isHighlighted ? "hov" : "", faded ? "fade" : ""]
                .filter(Boolean)
                .join(" ");
              return (
                <path
                  key={`${edge.from}:${edge.to}:${edge.family}`}
                  className={className}
                  d={path}
                  markerEnd={`url(#k8s-arrow-${edge.family})`}
                />
              );
            })}
          </svg>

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

          {visibleNodes.map((node) => {
            const box = model.position.get(node.id);
            if (!box) return null;
            const isSelected = selectedId === node.id;
            const selectedClass = isSelected ? " sel" : "";
            const hoverClass = hovered === node.id ? " hov" : "";
            return (
              <Tooltip
                key={node.id}
                title={
                  <NodeTip
                    node={node}
                    snapshot={snapshot}
                    hiddenKinds={hiddenKinds}
                    hiddenFamilies={hiddenFamilies}
                  />
                }
                placement="top"
                mouseEnterDelay={0.25}
                arrow={false}
                onOpenChange={(open) => setHovered(open ? node.id : null)}
              >
                <button
                  type="button"
                  className={`k8s-gnode${selectedClass}${hoverClass}`}
                  style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
                  onClick={() => onSelect(node.id)}
                >
                  <KubeKindIcon kind={node.kind} color={kindColor(node.kind)} />
                  <span className="nm mono">{truncate(node.name, node.kind === "Pod" ? 20 : 20)}</span>
                  <span className="sub">{truncate(node.subtitle ?? kindLabel(node.kind), 26)}</span>
                  {node.kind === "Pod" ? (
                    <span
                      className="st"
                      style={{ background: stateColor(node.state) }}
                      aria-label={node.state ?? "Unknown"}
                    />
                  ) : null}
                </button>
              </Tooltip>
            );
          })}
        </div>
      </div>
    </div>
  );
}
