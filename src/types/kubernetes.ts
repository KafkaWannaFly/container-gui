import { z } from "zod";

/* ------------------------------------------------------------------ *
 * Kubernetes cluster discovery and lifecycle
 * ------------------------------------------------------------------ */

export const KubeClusterSchema = z.object({
  id: z.string(),
  name: z.string(),
  endpoint: z.string(),
  source: z.enum(["windows", "wsl"]),
  distro: z.string().nullable(),
  provider: z.string(),
  profile: z.string().nullable(),
});
export type KubeCluster = z.infer<typeof KubeClusterSchema>;

export const KubeStatusSchema = z.object({
  endpoint: z.string(),
  state: z.enum(["connected", "unreachable"]),
  version: z.string().nullable(),
  message: z.string().nullable(),
});
export type KubeStatus = z.infer<typeof KubeStatusSchema>;

export type KubeProbeRequest = {
  endpoint: string;
  /** kubeconfig context for discovered clusters; null probes the bare endpoint. */
  context?: string | null;
  distro?: string | null;
};

export type KubeLifecycleAction = "start" | "stop";

export type KubeLifecycleRequest = {
  action: KubeLifecycleAction;
  profile: string;
  distro?: string | null;
};

export const KubeLifecycleEventSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("line"), stream: z.string(), text: z.string() }),
  z.object({ kind: z.literal("end"), error: z.string().nullable() }),
]);
export type KubeLifecycleEvent = z.infer<typeof KubeLifecycleEventSchema>;

/* ------------------------------------------------------------------ *
 * Kubernetes workspace snapshot
 * ------------------------------------------------------------------ */

export const KubeEdgeFamilySchema = z.enum(["own", "target", "use"]);
export type KubeEdgeFamily = z.infer<typeof KubeEdgeFamilySchema>;

export const KubeDetailSchema = z.object({
  label: z.string(),
  value: z.string(),
  mono: z.boolean(),
});
export type KubeDetail = z.infer<typeof KubeDetailSchema>;

export const KubeContainerSchema = z.object({
  name: z.string(),
  image: z.string(),
  ready: z.boolean(),
  restarts: z.number().int(),
  lastRestartAt: z.string().nullable(),
  state: z.string(),
});
export type KubeContainer = z.infer<typeof KubeContainerSchema>;

export const KubeNodeSchema = z.object({
  /** `<kind>/<namespace>/<name>` */
  id: z.string(),
  namespace: z.string(),
  kind: z.string(),
  name: z.string(),
  createdAt: z.string().nullable(),
  state: z.string().nullable(),
  ready: z.number().int().nullable(),
  desired: z.number().int().nullable(),
  restarts: z.number().int().nullable(),
  node: z.string().nullable(),
  subtitle: z.string().nullable(),
  details: z.array(KubeDetailSchema),
  containers: z.array(KubeContainerSchema),
});
export type KubeNode = z.infer<typeof KubeNodeSchema>;

export const KubeEdgeSchema = z.object({
  from: z.string(),
  to: z.string(),
  family: KubeEdgeFamilySchema,
  mechanism: z.string(),
});
export type KubeEdge = z.infer<typeof KubeEdgeSchema>;

export const KubeSnapshotSchema = z.object({
  namespaces: z.array(z.string()),
  nodes: z.array(KubeNodeSchema),
  edges: z.array(KubeEdgeSchema),
  warnings: z.array(z.string()),
});
export type KubeSnapshot = z.infer<typeof KubeSnapshotSchema>;

export const KubeChangedResourceSchema = z.object({
  kind: z.string(),
  namespace: z.string(),
});
export const KubeChangedSchema = z.object({
  resources: z.array(KubeChangedResourceSchema),
});
export type KubeChanged = z.infer<typeof KubeChangedSchema>;

export type KubeSnapshotRequest = {
  endpoint: string;
  /** kubeconfig context for discovered clusters; null for a bare endpoint. */
  context?: string | null;
  distro?: string | null;
  /** Read only these namespaces; null reads every namespace. */
  namespaces?: string[] | null;
};

/* ------------------------------------------------------------------ *
 * Kubernetes object detail, mutations, logs & exec
 * ------------------------------------------------------------------ */

export type KubeObjectRequest = {
  endpoint: string;
  context?: string | null;
  distro?: string | null;
  kind: string;
  apiVersion?: string | null;
  namespace?: string | null;
  name: string;
};

export const KubeEventSchema = z.object({
  type: z.string(),
  reason: z.string(),
  message: z.string(),
  source: z.string(),
  count: z.number().int(),
  firstSeen: z.string().nullable(),
  lastSeen: z.string().nullable(),
  involvedKind: z.string(),
  involvedName: z.string(),
});
export type KubeEvent = z.infer<typeof KubeEventSchema>;

export const KubeRelatedPodSchema = z.object({
  namespace: z.string(),
  name: z.string(),
  state: z.string(),
  ready: z.number().int(),
  total: z.number().int(),
  restarts: z.number().int(),
  node: z.string().nullable(),
  ip: z.string().nullable(),
  createdAt: z.string().nullable(),
  index: z.string().nullable(),
  note: z.string().nullable(),
  containers: z.array(KubeContainerSchema).default([]),
});
export type KubeRelatedPod = z.infer<typeof KubeRelatedPodSchema>;

export const KubeRelatedReplicaSetSchema = z.object({
  name: z.string(),
  revision: z.number().int(),
  current: z.boolean(),
  ready: z.number().int(),
  desired: z.number().int(),
  images: z.array(z.string()),
  createdAt: z.string().nullable(),
  changeCause: z.string().nullable(),
});
export type KubeRelatedReplicaSet = z.infer<typeof KubeRelatedReplicaSetSchema>;

export const KubeRelatedJobSchema = z.object({
  name: z.string(),
  status: z.string(),
  succeeded: z.number().int(),
  desired: z.number().int(),
  failed: z.number().int(),
  active: z.number().int(),
  startedAt: z.string().nullable(),
  completedAt: z.string().nullable(),
});
export type KubeRelatedJob = z.infer<typeof KubeRelatedJobSchema>;

export const KubeRelatedEndpointSchema = z.object({
  address: z.string(),
  ports: z.array(z.string()),
  ready: z.boolean(),
  serving: z.boolean().nullable(),
  terminating: z.boolean().nullable(),
  targetKind: z.string().nullable(),
  targetNamespace: z.string().nullable(),
  targetName: z.string().nullable(),
  node: z.string().nullable(),
  zone: z.string().nullable(),
  slice: z.string(),
});
export type KubeRelatedEndpoint = z.infer<typeof KubeRelatedEndpointSchema>;

export const KubeRelatedPvcSchema = z.object({
  namespace: z.string(),
  name: z.string(),
  phase: z.string(),
  capacity: z.string(),
  requested: z.string(),
  accessModes: z.array(z.string()),
  storageClass: z.string().nullable(),
  volumeName: z.string().nullable(),
});
export type KubeRelatedPvc = z.infer<typeof KubeRelatedPvcSchema>;

export const KubeRelatedNodeSchema = z.object({
  name: z.string(),
  ready: z.boolean(),
  roles: z.array(z.string()),
  osArch: z.string(),
  podName: z.string().nullable(),
  podState: z.string().nullable(),
  podReady: z.string().nullable(),
  note: z.string().nullable(),
});
export type KubeRelatedNode = z.infer<typeof KubeRelatedNodeSchema>;

export const KubeRbacRuleSchema = z.object({
  apiGroups: z.array(z.string()),
  resources: z.array(z.string()),
  resourceNames: z.array(z.string()),
  verbs: z.array(z.string()),
});
export type KubeRbacRule = z.infer<typeof KubeRbacRuleSchema>;

export const KubeRbacSubjectSchema = z.object({
  kind: z.string(),
  name: z.string(),
  namespace: z.string().nullable(),
});
export type KubeRbacSubject = z.infer<typeof KubeRbacSubjectSchema>;

export const KubeRelatedRoleBindingSchema = z.object({
  kind: z.string(),
  namespace: z.string().nullable(),
  name: z.string(),
  roleKind: z.string(),
  roleName: z.string(),
  subjects: z.array(KubeRbacSubjectSchema),
  rules: z.array(KubeRbacRuleSchema),
});
export type KubeRelatedRoleBinding = z.infer<typeof KubeRelatedRoleBindingSchema>;

export const KubeConsumerSchema = z.object({
  kind: z.string(),
  namespace: z.string(),
  name: z.string(),
  mechanism: z.string(),
  container: z.string().nullable(),
  detail: z.string(),
});
export type KubeConsumer = z.infer<typeof KubeConsumerSchema>;

export const KubeBackendHealthSchema = z.object({
  serviceName: z.string(),
  exists: z.boolean(),
  readyEndpoints: z.number().int(),
  totalEndpoints: z.number().int(),
});
export type KubeBackendHealth = z.infer<typeof KubeBackendHealthSchema>;

export const KubeNamespaceKindCountSchema = z.object({
  kind: z.string(),
  count: z.number().int(),
  sampleNames: z.array(z.string()),
});
export type KubeNamespaceKindCount = z.infer<typeof KubeNamespaceKindCountSchema>;

export const KubeObjectRelatedSchema = z.object({
  pods: z.array(KubeRelatedPodSchema),
  replicaSets: z.array(KubeRelatedReplicaSetSchema),
  jobs: z.array(KubeRelatedJobSchema),
  endpoints: z.array(KubeRelatedEndpointSchema),
  pvcs: z.array(KubeRelatedPvcSchema),
  boundPv: z.record(z.string(), z.unknown()).nullable(),
  nodes: z.array(KubeRelatedNodeSchema),
  roleBindings: z.array(KubeRelatedRoleBindingSchema),
  consumers: z.array(KubeConsumerSchema),
  backendHealth: z.array(KubeBackendHealthSchema),
  quotas: z.array(z.record(z.string(), z.unknown())),
  limitRanges: z.array(z.record(z.string(), z.unknown())),
  namespaceInventory: z.array(KubeNamespaceKindCountSchema),
  graphNodes: z.array(KubeNodeSchema),
  graphEdges: z.array(KubeEdgeSchema),
  warnings: z.array(z.string()),
});
export type KubeObjectRelated = z.infer<typeof KubeObjectRelatedSchema>;

export const KubeObjectDetailSchema = z.object({
  id: z.string(),
  kind: z.string(),
  apiVersion: z.string(),
  namespace: z.string().nullable(),
  name: z.string(),
  object: z.record(z.string(), z.unknown()),
  events: z.array(KubeEventSchema),
  childEvents: z.array(KubeEventSchema),
  related: KubeObjectRelatedSchema,
});
export type KubeObjectDetail = z.infer<typeof KubeObjectDetailSchema>;

export type KubeObjectAction =
  | { kind: "scale"; replicas: number }
  | { kind: "restart" }
  | { kind: "rollback"; revision: number }
  | { kind: "trigger" }
  | { kind: "suspend"; suspend: boolean }
  | { kind: "rerun" }
  | { kind: "cordon"; unschedulable: boolean }
  | { kind: "delete" };

export type KubeObjectActionRequest = KubeObjectRequest & {
  action: KubeObjectAction;
};

export type KubeApplyRequest = KubeObjectRequest & {
  object: Record<string, unknown>;
};

export type KubePodLogTarget = {
  pod: string;
  container: string;
};

export type KubeLogsRequest = {
  endpoint: string;
  context?: string | null;
  distro?: string | null;
  namespace: string;
  targets: KubePodLogTarget[];
  follow?: boolean;
  previous?: boolean;
  tailLines?: number | null;
};

export const KubeLogLineSchema = z.object({
  pod: z.string(),
  container: z.string(),
  timestamp: z.string().nullable(),
  text: z.string(),
});
export const KubeLogEventSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("lines"), lines: z.array(KubeLogLineSchema) }),
  z.object({ kind: z.literal("error"), error: z.string() }),
  z.object({ kind: z.literal("end"), error: z.string().nullable() }),
]);
export type KubeLogEvent = z.infer<typeof KubeLogEventSchema>;

export type KubeExecStartRequest = {
  endpoint: string;
  context?: string | null;
  distro?: string | null;
  namespace: string;
  pod: string;
  container: string;
  command: string[];
  cols: number;
  rows: number;
};
