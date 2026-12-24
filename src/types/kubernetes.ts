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

/** `kubernetes://changed` carries no payload. */
export const KubeChangedSchema = z.unknown();

export type KubeSnapshotRequest = {
  endpoint: string;
  /** kubeconfig context for discovered clusters; null for a bare endpoint. */
  context?: string | null;
  distro?: string | null;
  /** Read only these namespaces; null reads every namespace. */
  namespaces?: string[] | null;
};
