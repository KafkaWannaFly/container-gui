import type { KubeEdge, KubeEdgeFamily, KubeNode } from "../../../types/kubernetes";

export type Lane = { label: string; tip: string; x: number; width: number };
export type Box = { x: number; y: number; w: number; h: number };
export type RoutedEdge = { edge: KubeEdge; path: string };
export type GraphGroup = { namespace: string; nodes: KubeNode[] };
export type Block = {
  position: Map<string, Box>;
  edges: RoutedEdge[];
  /** Pod id to the workload framing it. */
  frameOf: Map<string, string>;
  width: number;
  height: number;
};
export type GraphLayout = Block & { bands: { namespace: string; y: number }[] };

export const LANE_HEADINGS = [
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
export const LANE_RATIOS = [0.17, 0.18, 0.34, 0.22];
export const LANE_MIN_WIDTHS = [132, 136, 224, 152];

export const LANE_OF: Record<string, number> = {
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

export const ROW_HEIGHT: Record<string, number> = {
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

export const FAMILY_COLOR: Record<KubeEdgeFamily, string> = {
  own: "var(--ash)",
  target: "var(--teal)",
  use: "var(--lav)",
};

export const FAMILY_LABEL: Record<KubeEdgeFamily, string> = {
  own: "owns",
  target: "targets",
  use: "uses",
};

/** The same relations read from the object the arrow points at. */
export const FAMILY_LABEL_INCOMING: Record<KubeEdgeFamily, string> = {
  own: "owned by",
  target: "targeted by",
  use: "used by",
};

export const FAMILY_LEGEND: { family: KubeEdgeFamily; label: string; title: string }[] = [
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

export const ZOOM_PERSIST_DELAY_MS = 300;
/** How many pixels the pointer must travel before a press becomes a pan. */
export const PAN_THRESHOLD = 4;
/** Vertical space between neighbouring objects in a lane. */
export const NODE_GAP = 18;
/** Space inside a workload frame, around and between its Pods. */
export const FRAME_PAD = 8;
/** Extra room between the lane labels and the first objects. */
export const LANE_HEAD_GAP = 10;
/** Breathing room above the first band, under the lane labels. */
export const BAND_TOP = 26 + LANE_HEAD_GAP;
export const BAND_GAP = 26;
