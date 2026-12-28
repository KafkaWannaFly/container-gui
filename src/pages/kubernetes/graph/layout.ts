import { GRAPH_ZOOM_MAX, GRAPH_ZOOM_MIN } from "../../../stores/kubernetesStore";
import type { KubeEdge, KubeNode } from "../../../types/kubernetes";
import {
  BAND_GAP,
  BAND_TOP,
  type Block,
  type Box,
  FRAME_PAD,
  type GraphGroup,
  type GraphLayout,
  LANE_HEAD_GAP,
  LANE_HEADINGS,
  LANE_MIN_WIDTHS,
  LANE_OF,
  LANE_RATIOS,
  type Lane,
  NODE_GAP,
  ROW_HEIGHT,
  type RoutedEdge,
} from "./constants";

export function computeLanes(width: number): Lane[] {
  const gap = Math.max(32, Math.min(56, width * 0.047));
  // Leave a small right gutter so subpixel rounding never creates a
  // horizontal scrollbar just for one or two pixels.
  const target = width * 0.97;
  const usable = Math.max(0, target - 10 - 16 - gap * (LANE_RATIOS.length - 1));
  const totalRatio = LANE_RATIOS.reduce((sum, ratio) => sum + ratio, 0);
  const lanes: Lane[] = [];
  let x = 10;
  LANE_RATIOS.forEach((ratio, index) => {
    const minWidth = LANE_MIN_WIDTHS[index] ?? 0;
    const heading = LANE_HEADINGS[index];
    if (!heading) return;
    const laneWidth = Math.max(Math.floor((ratio / totalRatio) * usable), minWidth);
    lanes.push({ ...heading, x, width: laneWidth });
    x += laneWidth + gap;
  });
  return lanes;
}

export function clampZoom(value: number): number {
  return Math.min(GRAPH_ZOOM_MAX, Math.max(GRAPH_ZOOM_MIN, value));
}

function mean(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function rowHeight(kind: string): number {
  return ROW_HEIGHT[kind] ?? 58;
}

export function laneOf(kind: string): number {
  return LANE_OF[kind] ?? 3;
}

export function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

/**
 * A relation every Pod of a frame shares is drawn once, to the frame. Anything
 * only some Pods have keeps its own line. Ownership is the frame itself.
 */
export function bundleEdges(
  edges: KubeEdge[],
  frames: Map<string, string[]>,
  frameOf: Map<string, string>,
): KubeEdge[] {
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
export function edgesByNamespace(nodes: KubeNode[], edges: KubeEdge[]): Map<string, KubeEdge[]> {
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

const appendToMap = <T>(map: Map<string, T[]>, key: string, value: T) => {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
};

const byNodeName = (a: KubeNode, b: KubeNode) => a.name.localeCompare(b.name);

export function routeEdgePath(source: Box, target: Box): string {
  if (Math.abs(source.x + source.w / 2 - (target.x + target.w / 2)) < 1) {
    const midX = source.x + source.w / 2;
    const down = target.y > source.y;
    const y1 = down ? source.y + source.h : source.y;
    const y2 = down ? target.y : target.y + target.h;
    const direction = down ? 1 : -1;
    return `M${midX},${y1} C${midX},${y1 + direction * 22} ${midX},${y2 - direction * 22} ${midX},${y2}`;
  }
  // NetworkPolicies point back to the left, so leave from the facing sides.
  const forward = source.x < target.x;
  const x1 = forward ? source.x + source.w : source.x;
  const y1 = source.y + source.h / 2;
  const x2 = forward ? target.x : target.x + target.w;
  const y2 = target.y + target.h / 2;
  const dx = Math.max(36, Math.abs(x2 - x1) * 0.55) * (forward ? 1 : -1);
  return `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`;
}

function placeWorkloadLane(
  nodes: KubeNode[],
  scalers: Map<string, KubeNode[]>,
  frames: Map<string, string[]>,
  frameOf: Map<string, string>,
  laneBox: { x: number; width: number },
  top: number,
  position: Map<string, Box>,
) {
  // Workload lane first: it anchors every other lane. Each workload is followed
  // by its HPA, then come the Pods nothing manages.
  const column = nodes.filter((node) => laneOf(node.kind) === 2);
  const scaledBy = (id: string) => [...new Set(scalers.get(id) ?? [])].toSorted(byNodeName);
  const workloads = column.filter((node) => node.kind !== "Pod" && node.kind !== "HPA").toSorted(byNodeName);
  const units = [
    ...workloads.flatMap((node) => [node, ...scaledBy(node.id)]),
    ...column.filter((node) => node.kind === "Pod" && !frameOf.has(node.id)).toSorted(byNodeName),
  ];
  const placed = new Set(units);
  units.push(...column.filter((node) => node.kind === "HPA" && !placed.has(node)).toSorted(byNodeName));

  const { x, width: laneWidth } = laneBox;
  let y = top + 30;
  for (const node of units) {
    const members = (frames.get(node.id) ?? []).toSorted((a, b) => a.localeCompare(b));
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
}

function placeAlignedLane(
  laneBox: Lane | undefined,
  laneNodes: KubeNode[],
  want: Map<string, number | null>,
  top: number,
  position: Map<string, Box>,
) {
  if (!laneBox) return;
  const items = [...laneNodes].toSorted((a, b) => {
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
      x: laneBox.x,
      y,
      w: laneBox.width,
      h: height,
    });
    cursor = y + height;
  }
}

/** Lays out one namespace. `allEdges` must only hold edges between `nodes`. */
export function layout(nodes: KubeNode[], allEdges: KubeEdge[], lanes: Lane[], top = 0): Block {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const neighbors = new Map<string, string[]>();
  const scalers = new Map<string, KubeNode[]>();
  const frames = new Map<string, string[]>();
  const frameOf = new Map<string, string>();
  for (const edge of allEdges) {
    appendToMap(neighbors, edge.from, edge.to);
    appendToMap(neighbors, edge.to, edge.from);
    const source = byId.get(edge.from);
    if (source?.kind === "HPA") appendToMap(scalers, edge.to, source);
    if (edge.family === "own" && byId.has(edge.from) && byId.get(edge.to)?.kind === "Pod") {
      frames.set(edge.from, [...(frames.get(edge.from) ?? []), edge.to]);
      frameOf.set(edge.to, edge.from);
    }
  }

  const position = new Map<string, Box>();
  const want = new Map<string, number | null>();

  placeWorkloadLane(nodes, scalers, frames, frameOf, lanes[2] ?? { x: 10, width: 224 }, top, position);

  const center = (id: string): number | null => {
    const box = position.get(id);
    return box ? box.y + box.h / 2 : null;
  };
  const meanCenter = (id: string): number | null => {
    const centers = (neighbors.get(id) ?? []).map(center).filter((value): value is number => value != null);
    return centers.length ? mean(centers) : null;
  };

  // Routing, entry and dependencies centre on whatever they point at.
  for (const lane of [1, 0, 3]) {
    const laneNodes = nodes.filter((node) => laneOf(node.kind) === lane);
    for (const node of laneNodes) {
      const target = meanCenter(node.id);
      want.set(node.id, target == null ? null : target - rowHeight(node.kind) / 2);
    }
    placeAlignedLane(lanes[lane], laneNodes, want, top, position);
  }

  let width = 16;
  let height = top + 16;
  for (const box of position.values()) {
    width = Math.max(width, box.x + box.w + 16);
    height = Math.max(height, box.y + box.h + 16);
  }

  const routed: RoutedEdge[] = bundleEdges(allEdges, frames, frameOf).flatMap((edge) => {
    const source = position.get(edge.from);
    const target = position.get(edge.to);
    if (!source || !target) return [];
    return [{ edge, path: routeEdgePath(source, target) }];
  });

  return { position, edges: routed, frameOf, width, height };
}

/** Split visible nodes into one group per namespace, alphabetical. */
export function groupNodes(nodes: KubeNode[], namespaces: string[], grouped: boolean): GraphGroup[] {
  if (!grouped) return [{ namespace: namespaces[0] ?? "", nodes }];
  const groups = new Map<string, KubeNode[]>();
  for (const node of nodes) {
    const list = groups.get(node.namespace) ?? [];
    list.push(node);
    groups.set(node.namespace, list);
  }
  return [...groups.entries()]
    .toSorted(([a], [b]) => a.localeCompare(b))
    .map(([key, list]) => ({ namespace: key, nodes: list }));
}

/**
 * All namespaces are drawn as stacked bands, each laid out independently so
 * their lanes never interleave. Edges never cross a namespace boundary, so
 * routing stays inside the band that owns both endpoints.
 */
export function layoutGroups(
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
  const edges: RoutedEdge[] = [];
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

/** A Pod lights its frame's bundled lines; a workload lights its Pods' own lines. */
export function computeLitNodes(active: string | null, frameOf: Map<string, string>): Set<string> {
  const lit = new Set<string>();
  if (active != null) {
    lit.add(active);
    const frame = frameOf.get(active);
    if (frame) lit.add(frame);
    for (const [pod, owner] of frameOf) if (owner === active) lit.add(pod);
  }
  return lit;
}
