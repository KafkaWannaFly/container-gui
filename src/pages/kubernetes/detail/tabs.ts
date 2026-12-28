import { normalizeKubeKind } from "../model";

export interface KubeTabDef {
  key: string;
  label: string;
  scope: "shared" | "specific";
  icon: string;
}

export const SHARED_BEFORE_TABS: KubeTabDef[] = [
  { key: "overview", label: "Overview", scope: "shared", icon: "info" },
];

export const SHARED_AFTER_TABS: KubeTabDef[] = [
  { key: "relationships", label: "Relationships", scope: "shared", icon: "graph" },
  { key: "events", label: "Events", scope: "shared", icon: "bell" },
  { key: "yaml", label: "YAML", scope: "shared", icon: "code" },
];

export const SPECIFIC_TABS: Record<string, Omit<KubeTabDef, "scope">[]> = {
  Pod: [
    { key: "containers", label: "Containers", icon: "layers" },
    { key: "logs", label: "Logs", icon: "logs" },
    { key: "exec", label: "Exec", icon: "term" },
    { key: "env-volumes", label: "Env & Volumes", icon: "sliders" },
  ],
  Deployment: [
    { key: "pods", label: "Pods", icon: "layers" },
    { key: "rollout", label: "Rollout", icon: "history" },
    { key: "template", label: "Pod Template", icon: "sliders" },
    { key: "logs", label: "Logs", icon: "logs" },
  ],
  StatefulSet: [
    { key: "pods", label: "Pods", icon: "layers" },
    { key: "sts-storage", label: "Storage", icon: "sliders" },
    { key: "template", label: "Pod Template", icon: "sliders" },
    { key: "logs", label: "Logs", icon: "logs" },
  ],
  DaemonSet: [
    { key: "ds-nodes", label: "Node Coverage", icon: "layers" },
    { key: "template", label: "Pod Template", icon: "sliders" },
    { key: "logs", label: "Logs", icon: "logs" },
  ],
  ReplicaSet: [
    { key: "pods", label: "Pods", icon: "layers" },
    { key: "template", label: "Pod Template", icon: "sliders" },
    { key: "logs", label: "Logs", icon: "logs" },
  ],
  Job: [
    { key: "pods", label: "Pods", icon: "layers" },
    { key: "template", label: "Pod Template", icon: "sliders" },
    { key: "logs", label: "Logs", icon: "logs" },
  ],
  CronJob: [
    { key: "cj-history", label: "Job History", icon: "history" },
    { key: "template", label: "Job Template", icon: "sliders" },
  ],
  Ingress: [
    { key: "ing-rules", label: "Rules & Backends", icon: "link" },
    { key: "ing-tls", label: "TLS", icon: "shield" },
  ],
  Service: [
    { key: "svc-ports", label: "Ports", icon: "link" },
    { key: "svc-endpoints", label: "Endpoints", icon: "layers" },
  ],
  NetworkPolicy: [
    { key: "np-rules", label: "Rules", icon: "shield" },
    { key: "pods", label: "Affected Pods", icon: "layers" },
  ],
  ConfigMap: [
    { key: "cm-data", label: "Data", icon: "logs" },
    { key: "used-by", label: "Used By", icon: "link" },
  ],
  Secret: [
    { key: "sec-data", label: "Data", icon: "shield" },
    { key: "used-by", label: "Used By", icon: "link" },
  ],
  PVC: [
    { key: "pvc-binding", label: "Volume & Binding", icon: "sliders" },
    { key: "used-by", label: "Mounted By", icon: "link" },
  ],
  PV: [{ key: "pv-source", label: "Source & CSI", icon: "sliders" }],
  StorageClass: [{ key: "sc-claims", label: "Claims & Volumes", icon: "layers" }],
  HPA: [
    { key: "hpa-metrics", label: "Metrics & Targets", icon: "sliders" },
    { key: "hpa-behavior", label: "Scaling Behavior", icon: "history" },
  ],
  PDB: [{ key: "pods", label: "Protected Pods", icon: "layers" }],
  ResourceQuota: [{ key: "rq-quotas", label: "Quotas", icon: "sliders" }],
  LimitRange: [{ key: "lr-limits", label: "Limits", icon: "sliders" }],
  ServiceAccount: [
    { key: "sa-rbac", label: "Permissions (RBAC)", icon: "shield" },
    { key: "used-by", label: "Used By", icon: "link" },
  ],
  Role: [
    { key: "rbac-rules", label: "Rules", icon: "shield" },
    { key: "rbac-bindings", label: "Bindings", icon: "link" },
  ],
  ClusterRole: [
    { key: "rbac-rules", label: "Rules", icon: "shield" },
    { key: "rbac-bindings", label: "Bindings", icon: "link" },
  ],
  RoleBinding: [{ key: "rb-subjects", label: "Subjects & Rules", icon: "shield" }],
  ClusterRoleBinding: [{ key: "rb-subjects", label: "Subjects & Rules", icon: "shield" }],
  Namespace: [
    { key: "ns-resources", label: "Resources", icon: "layers" },
    { key: "ns-quotas", label: "Quotas & Limits", icon: "sliders" },
  ],
  Node: [
    { key: "node-capacity", label: "Capacity & Allocatable", icon: "sliders" },
    { key: "pods", label: "Pods", icon: "layers" },
  ],
};

export function isKnownKubeKind(kind: string): boolean {
  return Object.prototype.hasOwnProperty.call(SPECIFIC_TABS, normalizeKubeKind(kind));
}

export function tabsForKind(kind: string): {
  before: KubeTabDef[];
  specific: KubeTabDef[];
  after: KubeTabDef[];
  all: KubeTabDef[];
} {
  const shortKind = normalizeKubeKind(kind);
  const specific: KubeTabDef[] = (SPECIFIC_TABS[shortKind] ?? []).map((tab) => ({
    ...tab,
    scope: "specific",
  }));
  return {
    before: SHARED_BEFORE_TABS,
    specific,
    after: SHARED_AFTER_TABS,
    all: [...SHARED_BEFORE_TABS, ...specific, ...SHARED_AFTER_TABS],
  };
}

export function pluralKind(label: string): string {
  if (!label || label.endsWith(" (CRD)")) return label;
  if (/[^aeiou]y$/i.test(label)) return `${label.slice(0, -1)}ies`;
  if (/(?:s|x|z|ch|sh)$/i.test(label)) return `${label}es`;
  return `${label}s`;
}

/* ------------------------------------------------------------------ *
 * Formatting helpers (quantities, selectors, cron, tones)
 * ------------------------------------------------------------------ */

/** Build a copyable kubectl command pinned to the selected cluster context. */
