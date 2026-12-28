import { normalizeKubeKind, relativeAge } from "../../model";
import { extractNodeRoles, formatBinaryBytes, parseKubeQuantity, toneColor } from "../formatting";
import { asBool, asRecord, asString, asStringRecord } from "../types";
import type { HeaderStat, StatsBuilder, StatsContext } from "./types";

function buildNamespaceStats({ detail, state }: StatsContext): HeaderStat[] {
  const inv = detail.related.namespaceInventory;
  const countOf = (kinds: string[]) =>
    inv.filter((item) => kinds.includes(normalizeKubeKind(item.kind))).reduce((s, i) => s + i.count, 0);
  const workloads = countOf(["Deployment", "StatefulSet", "DaemonSet", "ReplicaSet", "Job", "CronJob"]);
  const pods = countOf(["Pod"]) || detail.related.pods.length;
  const services = countOf(["Service"]);
  const ingresses = countOf(["Ingress"]);
  return [
    {
      k: "Phase",
      v: state.label,
      small: state.label === "Active" ? "healthy" : "terminating",
      color: toneColor(state.tone),
      tip: "Current Namespace lifecycle phase.",
    },
    {
      k: "Workloads",
      v: String(workloads),
      small: "controllers & jobs",
      tip: "Total workload controllers in this namespace.",
    },
    {
      k: "Pods",
      v: String(pods),
      small: `${inv.reduce((s, i) => s + i.count, 0)} total objects`,
      tip: "Pods currently running or pending in this namespace.",
    },
    {
      k: "Services",
      v: String(services),
      small: ingresses ? `${ingresses} Ingress${ingresses === 1 ? "" : "es"}` : "no Ingresses",
      tip: "Services and Ingresses in this namespace.",
    },
    {
      k: "Quotas",
      v: `${detail.related.quotas.length} quota · ${detail.related.limitRanges.length} limit`,
      small: "namespace governance",
      tip: "ResourceQuota and LimitRange policies active in this namespace.",
    },
  ];
}

function buildNodeStats({ detail, spec, status, labels, state }: StatsContext): HeaderStat[] {
  const roles = extractNodeRoles(labels);
  const alloc = asStringRecord(status.allocatable);
  const cap = asStringRecord(status.capacity);
  const info = asRecord(status.nodeInfo);
  const allocMemBytes = parseKubeQuantity(alloc.memory ?? "");
  const capMemBytes = parseKubeQuantity(cap.memory ?? "");
  const unschedulable = asBool(spec.unschedulable) === true;
  return [
    {
      k: "Status",
      v: state.label,
      small: unschedulable ? "cordoned" : "schedulable",
      color: toneColor(state.tone),
      tip: "Kubelet readiness and scheduling availability.",
    },
    {
      k: "Roles",
      v: roles.join(", ") || "worker",
      small: asString(info.architecture, "amd64"),
      tip: "Node roles from node-role.kubernetes.io/* labels.",
    },
    {
      k: "CPU Alloc",
      v: alloc.cpu ? `${alloc.cpu} cpus` : "—",
      small: cap.cpu ? `cap ${cap.cpu}` : undefined,
      tip: "Allocatable CPU versus total node capacity.",
    },
    {
      k: "Mem Alloc",
      v: allocMemBytes != null ? formatBinaryBytes(allocMemBytes) : alloc.memory || "—",
      small: capMemBytes != null ? `cap ${formatBinaryBytes(capMemBytes)}` : undefined,
      tip: "Allocatable memory versus total node capacity.",
    },
    {
      k: "Pods",
      v: `${detail.related.pods.length} / ${alloc.pods || cap.pods || "—"}`,
      small: "scheduled / capacity",
      tip: "Scheduled Pods versus maximum Pod capacity on this node.",
    },
    {
      k: "Kubelet",
      v: asString(info.kubeletVersion, "—"),
      small: `${asString(info.operatingSystem, "linux")}/${asString(info.architecture, "amd64")}`,
      tip: "Kubelet version and node OS/architecture.",
    },
  ];
}

export function buildDefaultStats({ detail, meta, createdAt, state }: StatsContext): HeaderStat[] {
  return [
    {
      k: "Kind",
      v: detail.kind,
      small: detail.apiVersion,
      tip: "Custom Resource kind and API version.",
    },
    {
      k: "State",
      v: state.label,
      color: toneColor(state.tone),
      tip: "Derived from status.conditions or status.phase.",
    },
    {
      k: "Scope",
      v: detail.namespace ?? "Cluster",
      small: detail.namespace ? "namespaced" : "cluster-scoped",
      tip: "Resource scope.",
    },
    {
      k: "Age",
      v: relativeAge(createdAt),
      small: `rv ${asString(meta.resourceVersion, "—")}`,
      tip: "Elapsed time since creation.",
    },
  ];
}

export const CLUSTER_STATS_BUILDERS: Record<string, StatsBuilder> = {
  Namespace: buildNamespaceStats,
  Node: buildNodeStats,
};
