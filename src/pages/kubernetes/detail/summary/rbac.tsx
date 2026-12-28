import { Mono, Pill } from "../../../../components/ui";
import { KubeObjectLink as ObjectRefLink } from "../KubeObjectLink";
import { asArray, asBool, asRecord, asString } from "../types";
import type { SummaryBuilder, SummaryContext } from "./types";

function buildServiceAccountSummary({ detail, obj, ns, onNavigate, push }: SummaryContext): void {
  const automount = asBool(obj.automountServiceAccountToken);
  const pullSecrets = asArray(obj.imagePullSecrets)
    .map((s) => asString(asRecord(s).name))
    .filter(Boolean);
  const bindings = detail.related.roleBindings;
  push(
    "automount",
    "Automount Token",
    <Pill tone={automount === false ? "neutral" : "teal"}>
      {automount === false ? "false" : automount === true ? "true" : "true (default)"}
    </Pill>,
  );
  push(
    "pullSecrets",
    "Image Pull Secrets",
    pullSecrets.length ? (
      <span style={{ display: "inline-flex", gap: 10, flexWrap: "wrap" }}>
        {pullSecrets.map((name) => (
          <ObjectRefLink key={name} kind="Secret" namespace={ns} name={name} onNavigate={onNavigate} />
        ))}
      </span>
    ) : (
      <span className="dim">None</span>
    ),
  );
  push(
    "rbac",
    "RBAC Bindings",
    bindings.length ? (
      <span style={{ display: "inline-flex", gap: 12, flexWrap: "wrap" }}>
        {bindings.map((b) => (
          <ObjectRefLink
            key={`${b.kind}/${b.namespace ?? ""}/${b.name}`}
            kind={b.kind}
            namespace={b.namespace}
            name={b.name}
            label={`${b.name} → ${b.roleKind}/${b.roleName}`}
            onNavigate={onNavigate}
          />
        ))}
      </span>
    ) : (
      <span className="dim">No RoleBindings or ClusterRoleBindings</span>
    ),
  );
}

function buildRoleSummary({ detail, kind, obj, ns, dash, onNavigate, push }: SummaryContext): void {
  const rules = asArray(obj.rules).map(asRecord);
  const apiGroups = [
    ...new Set(rules.flatMap((r) => asArray(r.apiGroups).map((g) => asString(g) || '"" (core)'))),
  ];
  const bindings = detail.related.roleBindings;
  push(
    "scope",
    "Scope",
    kind === "ClusterRole" ? (
      <Pill tone="neutral">Cluster-scoped</Pill>
    ) : ns ? (
      <ObjectRefLink kind="Namespace" namespace={null} name={ns} onNavigate={onNavigate} />
    ) : (
      dash
    ),
  );
  push("groups", "API Groups", apiGroups.length ? <Mono>{apiGroups.join(", ")}</Mono> : dash);
  push(
    "bindings",
    "Bound Bindings",
    bindings.length ? (
      <span style={{ display: "inline-flex", gap: 10, flexWrap: "wrap" }}>
        {bindings.map((b) => (
          <ObjectRefLink
            key={`${b.kind}/${b.namespace ?? ""}/${b.name}`}
            kind={b.kind}
            namespace={b.namespace}
            name={b.name}
            onNavigate={onNavigate}
          />
        ))}
      </span>
    ) : (
      <span className="dim">Not bound by any RoleBinding</span>
    ),
  );
}

function buildRoleBindingSummary({ kind, obj, ns, dash, onNavigate, push }: SummaryContext): void {
  const roleRef = asRecord(obj.roleRef);
  const roleKind = asString(roleRef.kind, "Role");
  const roleName = asString(roleRef.name);
  const subjects = asArray(obj.subjects).map(asRecord);
  push(
    "roleRef",
    "Role Reference",
    roleName ? (
      <ObjectRefLink
        kind={roleKind}
        namespace={roleKind === "ClusterRole" ? null : ns}
        name={roleName}
        label={`${roleKind} / ${roleName}`}
        onNavigate={onNavigate}
      />
    ) : (
      dash
    ),
  );
  push(
    "scope",
    "Scope",
    kind === "ClusterRoleBinding" ? (
      <Pill tone="neutral">Cluster-scoped</Pill>
    ) : ns ? (
      <ObjectRefLink kind="Namespace" namespace={null} name={ns} onNavigate={onNavigate} />
    ) : (
      dash
    ),
  );
  push(
    "subjects",
    "Subjects",
    subjects.length ? (
      <span style={{ display: "inline-flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        {subjects.map((s, idx) => {
          const sKind = asString(s.kind);
          const sName = asString(s.name);
          const sNs = asString(s.namespace) || ns;
          if (sKind === "ServiceAccount" && sName) {
            return (
              <ObjectRefLink
                key={`${sKind}-${sName}-${idx}`}
                kind="ServiceAccount"
                namespace={sNs}
                name={sName}
                label={`ServiceAccount / ${sName}`}
                onNavigate={onNavigate}
              />
            );
          }
          return (
            <Pill key={`${sKind}-${sName}-${idx}`} tone="lav">
              {sKind}: {sName}
            </Pill>
          );
        })}
      </span>
    ) : (
      <span className="dim">No subjects</span>
    ),
  );
}

export const RBAC_SUMMARY_BUILDERS: Record<string, SummaryBuilder> = {
  ServiceAccount: buildServiceAccountSummary,
  Role: buildRoleSummary,
  ClusterRole: buildRoleSummary,
  RoleBinding: buildRoleBindingSummary,
  ClusterRoleBinding: buildRoleBindingSummary,
};
