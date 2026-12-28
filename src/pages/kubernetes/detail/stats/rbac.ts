import { relativeAge } from "../../model";
import { asArray, asBool, asRecord, asString } from "../types";
import type { HeaderStat, StatsBuilder, StatsContext } from "./types";

function buildServiceAccountStats({ detail, obj }: StatsContext): HeaderStat[] {
  const automount = asBool(obj.automountServiceAccountToken);
  const pullSecrets = asArray(obj.imagePullSecrets)
    .map((s) => asString(asRecord(s).name))
    .filter(Boolean);
  const bindings = detail.related.roleBindings;
  const consumers = detail.related.consumers;
  return [
    {
      k: "Token Automount",
      v: automount === false ? "false" : "true",
      small: automount == null ? "default behavior" : "explicitly set",
      tip: "Whether Pods using this ServiceAccount automatically mount an API token.",
    },
    {
      k: "ImagePullSecrets",
      v: String(pullSecrets.length),
      small: pullSecrets.slice(0, 2).join(", ") || "none",
      tip: "Registry credential Secrets inherited by Pods.",
    },
    {
      k: "Bound Roles",
      v: String(bindings.length),
      small: bindings[0]?.roleName || "none",
      tip: "RoleBindings and ClusterRoleBindings referencing this ServiceAccount.",
    },
    {
      k: "Used By",
      v: String(consumers.length),
      small: consumers.length ? "workload(s) / pod(s)" : "unused",
      tip: "Workloads and Pods running as this ServiceAccount.",
    },
  ];
}

function buildRoleStats({ detail, kind, obj }: StatsContext): HeaderStat[] {
  const rules = asArray(obj.rules).map(asRecord);
  const apiGroups = new Set<string>();
  const writeVerbs = new Set<string>();
  for (const rule of rules) {
    for (const group of asArray(rule.apiGroups)) apiGroups.add(asString(group) || "core");
    for (const verb of asArray(rule.verbs)) {
      const v = asString(verb);
      if (["*", "create", "update", "patch", "delete", "deletecollection"].includes(v)) {
        writeVerbs.add(v);
      }
    }
  }
  const writes = [...writeVerbs];
  const destructive = writes.some((v) => v === "*" || v === "delete" || v === "deletecollection");
  return [
    {
      k: "Scope",
      v: kind === "ClusterRole" ? "Cluster" : "Namespace",
      small: detail.namespace ?? "cluster-wide",
      tip: "RBAC scope of this Role.",
    },
    {
      k: "Policy Rules",
      v: String(rules.length),
      small: `${apiGroups.size} API group${apiGroups.size === 1 ? "" : "s"}`,
      tip: "Number of RBAC policy rules declared.",
    },
    {
      k: "Write Access",
      v: writes.length ? writes.slice(0, 3).join(", ") : "Read-only",
      small: writes.length > 3 ? `+${writes.length - 3} more verbs` : undefined,
      color: destructive ? "var(--coral)" : writes.length ? "var(--amber)" : "var(--green)",
      tip: "Mutating or destructive verbs granted by this Role.",
    },
    {
      k: "Bindings",
      v: String(detail.related.roleBindings.length),
      small: "referencing this role",
      tip: "Bindings granting this Role to subjects.",
    },
  ];
}

function buildRoleBindingStats({ detail, kind, obj, meta, createdAt }: StatsContext): HeaderStat[] {
  const roleRef = asRecord(obj.roleRef);
  const subjects = asArray(obj.subjects).map(asRecord);
  const kinds = [...new Set(subjects.map((s) => asString(s.kind)))].filter(Boolean);
  return [
    {
      k: "Scope",
      v: kind === "ClusterRoleBinding" ? "Cluster" : "Namespace",
      small: detail.namespace ?? "cluster-wide",
      tip: "Scope where granted permissions apply.",
    },
    {
      k: "Role Ref",
      v: asString(roleRef.name, "—"),
      small: asString(roleRef.kind, "Role"),
      tip: "Role or ClusterRole referenced by this binding.",
    },
    {
      k: "Subjects",
      v: String(subjects.length),
      small: kinds.join(", ") || "none",
      tip: "Users, Groups, or ServiceAccounts bound to the role.",
    },
    {
      k: "Age",
      v: relativeAge(createdAt),
      small: `rv ${asString(meta.resourceVersion, "—")}`,
      tip: "Elapsed time since creation.",
    },
  ];
}

export const RBAC_STATS_BUILDERS: Record<string, StatsBuilder> = {
  ServiceAccount: buildServiceAccountStats,
  Role: buildRoleStats,
  ClusterRole: buildRoleStats,
  RoleBinding: buildRoleBindingStats,
  ClusterRoleBinding: buildRoleBindingStats,
};
