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
