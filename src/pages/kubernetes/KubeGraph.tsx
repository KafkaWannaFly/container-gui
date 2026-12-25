import { useSize } from "ahooks";
import { Empty, Tooltip } from "antd";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  GRAPH_ZOOM_DEFAULT,
  GRAPH_ZOOM_MAX,
  GRAPH_ZOOM_MIN,
  useKubernetesStore,
} from "../../stores/kubernetesStore";
import type { KubeEdge, KubeEdgeFamily, KubeNode, KubeSnapshot } from "../../types/kubernetes";
import { KubeKindIcon } from "./KubeKindIcon";
import { edgesAround, kindColor, kindLabel, relativeAge, stateColor } from "./model";

type Lane = { label: string; tip: string; x: number; width: number };

const LANE_HEADINGS = [
  { label: "ENTRY", tip: "Where outside traffic comes in: Ingress" },
  { label: "ROUTING", tip: "A stable address that sends traffic to Pods: Service" },
  {
    label: "WORKLOAD",
    tip: "What runs, framed by what manages it: Deployment, StatefulSet, DaemonSet, ReplicaSet and Job around their Pods, plus CronJob and HorizontalPodAutoscaler",
  },
  {
    label: "DEPENDENCY",
    tip: "What Pods use or are restricted by: ConfigMap, Secret, PersistentVolumeClaim, ServiceAccount, NetworkPolicy",
  },
];
/**
 * Relative lane widths; normalized to the panel. The per-lane minimums total
 * 644px, so below roughly a 790px panel width the graph scrolls horizontally
 * instead of squeezing labels to unreadable slivers.
 */
const LANE_RATIOS = [0.17, 0.18, 0.34, 0.22];
const LANE_MIN_WIDTHS = [132, 136, 224, 152];

function computeLanes(width: number): Lane[] {
  const gap = Math.max(32, Math.min(56, width * 0.047));
  // Leave a small right gutter so subpixel rounding never creates a
  // horizontal scrollbar just for one or two pixels.
  const target = width * 0.97;
  const usable = Math.max(0, target - 10 - 16 - gap * (LANE_RATIOS.length - 1));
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
  ReplicaSet: 2,
  CronJob: 2,
  Job: 2,
  HPA: 2,
  Pod: 2,
  ConfigMap: 3,
  Secret: 3,
  PVC: 3,
  ServiceAccount: 3,
  NetworkPolicy: 3,
};

const ROW_HEIGHT: Record<string, number> = {
  Ingress: 58,
  Service: 56,
  Deployment: 62,
  StatefulSet: 62,
  DaemonSet: 62,
  ReplicaSet: 62,
  CronJob: 58,
  Job: 62,
  HPA: 58,
  Pod: 58,
  ConfigMap: 52,
  Secret: 52,
  PVC: 52,
  ServiceAccount: 52,
  NetworkPolicy: 58,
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

const FAMILY_LEGEND: { family: KubeEdgeFamily; label: string; title: string }[] = [
  {
    family: "own",
    label: "owns",
    title: "Owns — creates and manages another object through ownerReferences.",
  },
  {
    family: "target",
    label: "targets",
    title:
      "Targets — points at another object to route to, allow, protect or scale it: label selectors or named refs.",
  },
  {
    family: "use",
    label: "uses",
    title:
      "Uses — reads, mounts or authenticates with another object at runtime: ConfigMap, Secret, ServiceAccount, PVC.",
  },
];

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

const ZOOM_PERSIST_DELAY_MS = 300;
/** How many pixels the pointer must travel before a press becomes a pan. */
const PAN_THRESHOLD = 4;
/** Vertical space between neighbouring objects in a lane. */
const NODE_GAP = 18;
/** Space inside a workload frame, around and between its Pods. */
const FRAME_PAD = 8;

function clampZoom(value: number): number {
  return Math.min(GRAPH_ZOOM_MAX, Math.max(GRAPH_ZOOM_MIN, value));
}

type Box = { x: number; y: number; w: number; h: number };

function mean(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function rowHeight(kind: string): number {
  return ROW_HEIGHT[kind] ?? 58;
}

function laneOf(kind: string): number {
  return LANE_OF[kind] ?? 3;
}

function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

/**
 * A relation every Pod of a frame shares is drawn once, to the frame. Anything
 * only some Pods have keeps its own line. Ownership is the frame itself.
 */
function bundleEdges(edges: KubeEdge[], frames: Map<string, string[]>, frameOf: Map<string, string>) {
  const keyOf = (edge: KubeEdge) => {
    const from = frameOf.get(edge.from);
    const to = frameOf.get(edge.to);
    return `${edge.family}:${from ?? edge.from}:${to ?? edge.to}`;
  };
  const counts = new Map<string, number>();
  for (const edge of edges) counts.set(keyOf(edge), (counts.get(keyOf(edge)) ?? 0) + 1);
  const drawn = new Map<string, KubeEdge>();
  for (const edge of edges) {
    if (edge.family === "own" && frameOf.get(edge.to) === edge.from) continue;
    const frame = frameOf.get(edge.from) ?? frameOf.get(edge.to);
    const shared = frame != null && counts.get(keyOf(edge)) === frames.get(frame)?.length;
    const next = shared
      ? { ...edge, from: frameOf.get(edge.from) ?? edge.from, to: frameOf.get(edge.to) ?? edge.to }
      : edge;
    drawn.set(`${next.from}:${next.to}:${next.family}`, next);
  }
  return [...drawn.values()];
}

/** Edges whose both ends are among `nodes`, bucketed by the namespace that holds them. */
function edgesByNamespace(nodes: KubeNode[], edges: KubeEdge[]): Map<string, KubeEdge[]> {
  const namespaceOf = new Map(nodes.map((node) => [node.id, node.namespace]));
  const buckets = new Map<string, KubeEdge[]>();
  for (const edge of edges) {
    const namespace = namespaceOf.get(edge.from);
    if (namespace == null || namespaceOf.get(edge.to) !== namespace) continue;
    const list = buckets.get(namespace) ?? [];
    list.push(edge);
    buckets.set(namespace, list);
  }
  return buckets;
}

/** Lays out one namespace. `allEdges` must only hold edges between `nodes`. */
function layout(nodes: KubeNode[], allEdges: KubeEdge[], lanes: Lane[], top = 0): Block {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const neighbors = new Map<string, string[]>();
  const scalers = new Map<string, KubeNode[]>();
  const append = <T,>(map: Map<string, T[]>, key: string, value: T) => {
    const list = map.get(key);
    if (list) list.push(value);
    else map.set(key, [value]);
  };
  for (const edge of allEdges) {
    append(neighbors, edge.from, edge.to);
    append(neighbors, edge.to, edge.from);
    const source = byId.get(edge.from);
    if (source?.kind === "HPA") append(scalers, edge.to, source);
  }
  const position = new Map<string, Box>();
  const want = new Map<string, number | null>();

  const center = (id: string): number | null => {
    const box = position.get(id);
    return box ? box.y + box.h / 2 : null;
  };
  const meanCenter = (id: string): number | null => {
    const centers = (neighbors.get(id) ?? []).map(center).filter((value): value is number => value != null);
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

  const frames = new Map<string, string[]>();
  const frameOf = new Map<string, string>();
  for (const edge of allEdges) {
    if (edge.family !== "own" || !byId.has(edge.from) || byId.get(edge.to)?.kind !== "Pod") continue;
    frames.set(edge.from, [...(frames.get(edge.from) ?? []), edge.to]);
    frameOf.set(edge.to, edge.from);
  }

  // Workload lane first: it anchors every other lane. Each workload is followed
  // by its HPA, then come the Pods nothing manages.
  const byName = (a: KubeNode, b: KubeNode) => a.name.localeCompare(b.name);
  const column = nodes.filter((node) => laneOf(node.kind) === 2);
  const scaledBy = (id: string) => [...new Set(scalers.get(id) ?? [])].sort(byName);
  const workloads = column.filter((node) => node.kind !== "Pod" && node.kind !== "HPA").sort(byName);
  const units = [
    ...workloads.flatMap((node) => [node, ...scaledBy(node.id)]),
    ...column.filter((node) => node.kind === "Pod" && !frameOf.has(node.id)).sort(byName),
  ];
  const placed = new Set(units);
  units.push(...column.filter((node) => node.kind === "HPA" && !placed.has(node)).sort(byName));

  const { x, width: laneWidth } = lanes[2];
  let y = top + 30;
  for (const node of units) {
    const members = (frames.get(node.id) ?? []).sort((a, b) => a.localeCompare(b));
    let height = rowHeight(node.kind);
    if (members.length) {
      height += FRAME_PAD * 2;
      for (const id of members) {
        position.set(id, {
          x: x + FRAME_PAD,
          y: y + height,
          w: laneWidth - FRAME_PAD * 2,
          h: rowHeight("Pod"),
        });
        height += rowHeight("Pod") + FRAME_PAD;
      }
    }
    position.set(node.id, { x, y, w: laneWidth, h: height });
    y += height + NODE_GAP;
  }

  // Routing, entry and dependencies centre on whatever they point at.
  for (const lane of [1, 0, 3]) {
    const laneNodes = nodes.filter((node) => laneOf(node.kind) === lane);
    for (const node of laneNodes) setWant(node, meanCenter(node.id));
    placeLane(lane, laneNodes);
  }

  let width = 16;
  let height = top + 16;
  for (const box of position.values()) {
    width = Math.max(width, box.x + box.w + 16);
    height = Math.max(height, box.y + box.h + 16);
  }

  const routed = bundleEdges(allEdges, frames, frameOf).flatMap((edge) => {
    const source = position.get(edge.from);
    const target = position.get(edge.to);
    if (!source || !target) return [];
    let path: string;
    if (Math.abs(source.x + source.w / 2 - (target.x + target.w / 2)) < 1) {
      const x = source.x + source.w / 2;
      const down = target.y > source.y;
      const y1 = down ? source.y + source.h : source.y;
      const y2 = down ? target.y : target.y + target.h;
      const direction = down ? 1 : -1;
      path = `M${x},${y1} C${x},${y1 + direction * 22} ${x},${y2 - direction * 22} ${x},${y2}`;
    } else {
      // NetworkPolicies point back to the left, so leave from the facing sides.
      const forward = source.x < target.x;
      const x1 = forward ? source.x + source.w : source.x;
      const y1 = source.y + source.h / 2;
      const x2 = forward ? target.x : target.x + target.w;
      const y2 = target.y + target.h / 2;
      const dx = Math.max(36, Math.abs(x2 - x1) * 0.55) * (forward ? 1 : -1);
      path = `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`;
    }
    return [{ edge, path }];
  });

  return { position, edges: routed, frameOf, width, height };
}

type GraphGroup = { namespace: string; nodes: KubeNode[] };
type Block = {
  position: Map<string, Box>;
  edges: { edge: KubeEdge; path: string }[];
  /** Pod id to the workload framing it. */
  frameOf: Map<string, string>;
  width: number;
  height: number;
};
type GraphLayout = Block & { bands: { namespace: string; y: number }[] };

/** Extra room between the lane labels and the first objects. */
const LANE_HEAD_GAP = 10;
/** Breathing room above the first band, under the lane labels. */
const BAND_TOP = 26 + LANE_HEAD_GAP;
const BAND_GAP = 26;

/** Split visible nodes into one group per namespace, alphabetical. */
function groupNodes(nodes: KubeNode[], namespaces: string[], grouped: boolean): GraphGroup[] {
  if (!grouped) return [{ namespace: namespaces[0] ?? "", nodes }];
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
  // Bucket once so each band only walks its own edges.
  const buckets = edgesByNamespace(
    groups.flatMap((group) => group.nodes),
    allEdges,
  );
  if (!banded) {
    const group = groups[0];
    const single = layout(
      group?.nodes ?? [],
      buckets.get(group?.namespace ?? "") ?? [],
      lanes,
      LANE_HEAD_GAP,
    );
    return { ...single, bands: [] };
  }
  const position = new Map<string, Box>();
  const edges: { edge: KubeEdge; path: string }[] = [];
  const frameOf = new Map<string, string>();
  const bands: { namespace: string; y: number }[] = [];
  let width = 16;
  let height = BAND_TOP;
  let cursor = BAND_TOP;
  for (const group of groups) {
    bands.push({ namespace: group.namespace, y: cursor });
    const block = layout(group.nodes, buckets.get(group.namespace) ?? [], lanes, cursor);
    for (const [id, box] of block.position) position.set(id, box);
    edges.push(...block.edges);
    for (const [pod, frame] of block.frameOf) frameOf.set(pod, frame);
    width = Math.max(width, block.width);
    height = Math.max(height, block.height);
    cursor = block.height + BAND_GAP;
  }
  return { position, edges, frameOf, width, height, bands };
}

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
  const storedZoom = useKubernetesStore((state) => state.graphZoom);
  const setStoredZoom = useKubernetesStore((state) => state.setGraphZoom);
  const [zoom, setZoom] = useState(storedZoom);
  const [panning, setPanning] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const zoomRef = useRef(storedZoom);
  const zoomCommitRef = useRef<number | null>(null);

  const applyZoom = useCallback(
    (next: number) => {
      if (next === zoomRef.current) return;
      zoomRef.current = next;
      setZoom(next);
      if (zoomCommitRef.current != null) window.clearTimeout(zoomCommitRef.current);
      zoomCommitRef.current = window.setTimeout(() => {
        zoomCommitRef.current = null;
        setStoredZoom(next);
      }, ZOOM_PERSIST_DELAY_MS);
    },
    [setStoredZoom],
  );

  useEffect(
    () => () => {
      if (zoomCommitRef.current != null) {
        window.clearTimeout(zoomCommitRef.current);
        setStoredZoom(zoomRef.current);
      }
    },
    [setStoredZoom],
  );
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

  const visibleNodes = useMemo(() => {
    const scope = new Set(namespaces);
    return snapshot.nodes.filter((node) => scope.has(node.namespace) && !hiddenKinds.has(node.kind));
  }, [snapshot.nodes, namespaces, hiddenKinds]);

  const groups = useMemo(
    () => groupNodes(visibleNodes, namespaces, grouped),
    [visibleNodes, namespaces, grouped],
  );

  const model = useMemo(
    () => layoutGroups(groups, snapshot.edges, lanes, grouped),
    [groups, snapshot.edges, lanes, grouped],
  );

  const nodeById = useMemo(() => new Map(snapshot.nodes.map((node) => [node.id, node])), [snapshot.nodes]);
  const hasGraph = visibleNodes.length > 0;
  const framed = new Set(model.frameOf.values());
  // Hover previews another node's arrows; otherwise the selected node keeps its own lit.
  const active = hovered ?? (selectedId != null && model.position.has(selectedId) ? selectedId : null);
  // A Pod lights its frame's bundled lines; a workload lights its Pods' own lines.
  const lit = new Set<string>();
  if (active != null) {
    lit.add(active);
    const frame = model.frameOf.get(active);
    if (frame) lit.add(frame);
    for (const [pod, owner] of model.frameOf) if (owner === active) lit.add(pod);
  }

  useEffect(() => {
    if (!selectedId) return;
    scrollRef.current
      ?.querySelector(".k8s-gnode.sel")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [selectedId]);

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
        applyZoom(next);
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
  }, [applyZoom, hasGraph]);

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
    <>
      {zoom !== GRAPH_ZOOM_DEFAULT ? (
        <button
          type="button"
          className="k8s-zoom-reset"
          onClick={() => applyZoom(GRAPH_ZOOM_DEFAULT)}
          title="Reset graph zoom to 100%"
        >
          Reset zoom · {Math.round(zoom * 100)}%
        </button>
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
              const isFrame = framed.has(node.id);
              const headClass = isFrame ? " head" : "";
              return (
                <Tooltip
                  key={node.id}
                  title={<NodeTip node={node} snapshot={snapshot} hiddenKinds={hiddenKinds} />}
                  placement="top"
                  mouseEnterDelay={0.25}
                  arrow={false}
                  onOpenChange={(open) => setHovered(open ? node.id : null)}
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
                    <button
                      type="button"
                      className="k8s-gnode-hit"
                      aria-label={`Select ${node.kind} ${node.name}`}
                      onClick={() => onSelect(node.id)}
                    />
                    <KubeKindIcon kind={node.kind} size={16} color={kindColor(node.kind)} />
                    <button
                      type="button"
                      className="nm mono"
                      aria-label={`Open ${node.kind}/${node.name} details`}
                      onClick={() => onOpen(node)}
                    >
                      {truncate(node.name, 28)}
                    </button>
                    <span className="sub">{truncate(node.subtitle ?? kindLabel(node.kind), 34)}</span>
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
          </div>
        </div>
      </div>
    </>
  );
}
