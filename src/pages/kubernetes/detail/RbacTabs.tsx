import { Empty, Table } from "antd";
import type { ColumnsType } from "antd/es/table";
import { useMemo, useState } from "react";
import { Section, useSections } from "../../../components/Section";
import { Mono, Pill } from "../../../components/ui";
import type { KubeRbacRule, KubeRbacSubject, KubeRelatedRoleBinding } from "../../../types/kubernetes";
import { KubeObjectLink as ObjectLink } from "./KubeObjectLink";
import { asArray, asRecord, asString, type KubeDetailTabProps } from "./types";

/* ------------------------------------------------------------------ *
 * Shared RBAC Policy Rules Table
 * ------------------------------------------------------------------ */

function verbTone(verb: string): string {
  const v = verb.toLowerCase();
  if (v === "delete" || v === "deletecollection" || v === "*") return "coral";
  if (
    v === "create" ||
    v === "update" ||
    v === "patch" ||
    v === "impersonate" ||
    v === "escalate" ||
    v === "bind"
  ) {
    return "amber";
  }
  return "teal";
}

function RbacRulesTable({ rules }: { rules: KubeRbacRule[] }) {
  const columns: ColumnsType<KubeRbacRule> = [
    {
      title: "API Group",
      dataIndex: "apiGroups",
      width: 170,
      render: (groups: string[]) => (
        <span className="mono muted">
          {groups.length > 0 ? groups.map((g) => (g === "" ? '"" (core)' : g)).join(", ") : "—"}
        </span>
      ),
    },
    {
      title: "Resources",
      dataIndex: "resources",
      render: (resources: string[]) =>
        resources.length > 0 ? (
          <span className="mono" style={{ color: "var(--paper)" }}>
            {resources.join(", ")}
          </span>
        ) : (
          <span className="dim">—</span>
        ),
    },
    {
      title: "Names",
      dataIndex: "resourceNames",
      width: 140,
      render: (names: string[]) =>
        names.length > 0 ? (
          <span className="mono dim">{names.join(", ")}</span>
        ) : (
          <span className="dim">—</span>
        ),
    },
    {
      title: "Verbs",
      dataIndex: "verbs",
      render: (verbs: string[]) =>
        verbs.length > 0 ? (
          <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
            {verbs.map((verb) => (
              <Pill key={verb} tone={verbTone(verb)}>
                {verb}
              </Pill>
            ))}
          </div>
        ) : (
          <span className="dim">—</span>
        ),
    },
  ];

  return (
    <Table<KubeRbacRule>
      size="small"
      rowKey={(row, idx) =>
        `${row.apiGroups.join(",")}:${row.resources.join(",")}:${row.verbs.join(",")}:${idx ?? 0}`
      }
      pagination={false}
      dataSource={rules}
      columns={columns}
      scroll={{ x: "max-content" }}
      locale={{ emptyText: <Empty description="No RBAC policy rules defined" /> }}
    />
  );
}

/* ------------------------------------------------------------------ *
 * ServiceAccountRbacTab (ServiceAccount)
 * ------------------------------------------------------------------ */

export function ServiceAccountRbacTab({ detail, onNavigateObject }: KubeDetailTabProps) {
  const [closed, setClosed] = useState<string[]>([]);
  const toggle = (id: string) =>
    setClosed((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));

  const bindings = detail.related.roleBindings;

  if (bindings.length === 0) {
    return (
      <div className="card">
        <Empty description="No RoleBindings or ClusterRoleBindings target this ServiceAccount" />
      </div>
    );
  }

  return (
    <div className="tab-stack">
      {bindings.map((binding, idx) => {
        const id = `sa-rbac-${idx}`;
        const roleNs = binding.roleKind === "ClusterRole" ? null : (binding.namespace ?? detail.namespace);
        return (
          <Section
            key={`${binding.kind}/${binding.namespace ?? "_cluster"}/${binding.name}`}
            id={id}
            title={`Via ${binding.name} → ${binding.roleKind}/${binding.roleName}`}
            closed={closed}
            onToggle={toggle}
            extra={
              <>
                <span className="spacer" />
                <ObjectLink
                  kind={binding.kind}
                  namespace={binding.namespace}
                  name={binding.name}
                  onNavigate={onNavigateObject}
                />
                <span className="dim">→</span>
                <ObjectLink
                  kind={binding.roleKind}
                  namespace={roleNs}
                  name={binding.roleName}
                  label={`${binding.roleKind}/${binding.roleName}`}
                  onNavigate={onNavigateObject}
                />
              </>
            }
          >
            <RbacRulesTable rules={binding.rules} />
          </Section>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * RoleRulesTab (Role / ClusterRole)
 * ------------------------------------------------------------------ */

export function RoleRulesTab({ detail }: KubeDetailTabProps) {
  const rules = useMemo<KubeRbacRule[]>(() => {
    return asArray(detail.object.rules).map((raw) => {
      const rec = asRecord(raw);
      const apiGroups = asArray(rec.apiGroups).map((x) => asString(x));
      const resources = asArray(rec.resources)
        .map((x) => asString(x))
        .filter(Boolean);
      const nonResourceURLs = asArray(rec.nonResourceURLs)
        .map((x) => asString(x))
        .filter(Boolean);
      const resourceNames = asArray(rec.resourceNames)
        .map((x) => asString(x))
        .filter(Boolean);
      const verbs = asArray(rec.verbs)
        .map((x) => asString(x))
        .filter(Boolean);

      return {
        apiGroups: apiGroups.length > 0 ? apiGroups : nonResourceURLs.length > 0 ? ["nonResourceURL"] : [],
        resources: resources.length > 0 ? resources : nonResourceURLs,
        resourceNames,
        verbs,
      };
    });
  }, [detail.object.rules]);

  return (
    <div className="card">
      <div className="card-head" style={{ marginBottom: 12 }}>
        <h3 className="section-title">RBAC Policy Rules</h3>
        <span className="dim note">
          {rules.length} rule{rules.length === 1 ? "" : "s"}
        </span>
      </div>
      <RbacRulesTable rules={rules} />
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * RoleBindingsTab (Role / ClusterRole)
 * ------------------------------------------------------------------ */

export function RoleBindingsTab({ detail, onNavigateObject }: KubeDetailTabProps) {
  const bindings = detail.related.roleBindings;

  const columns: ColumnsType<KubeRelatedRoleBinding> = [
    {
      title: "Binding",
      key: "binding",
      render: (_, row) => (
        <ObjectLink
          kind={row.kind}
          namespace={row.namespace}
          name={row.name}
          label={row.namespace ? `${row.namespace}/${row.name}` : row.name}
          onNavigate={onNavigateObject}
        />
      ),
    },
    {
      title: "Scope",
      key: "scope",
      width: 140,
      render: (_, row) => (
        <Pill tone={row.kind === "ClusterRoleBinding" ? "violet" : "neutral"}>
          {row.kind === "ClusterRoleBinding" ? "Cluster" : (row.namespace ?? "Namespace")}
        </Pill>
      ),
    },
    {
      title: "Subjects Granted",
      dataIndex: "subjects",
      render: (subjects: KubeRbacSubject[], row) =>
        subjects.length > 0 ? (
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            {subjects.map((sub, si) =>
              sub.kind === "ServiceAccount" ? (
                <ObjectLink
                  key={`${sub.kind}:${sub.namespace ?? ""}:${sub.name}:${si}`}
                  kind="ServiceAccount"
                  namespace={sub.namespace ?? row.namespace ?? detail.namespace}
                  name={sub.name}
                  label={`${sub.kind}/${sub.name}`}
                  onNavigate={onNavigateObject}
                />
              ) : (
                <span
                  key={`${sub.kind}:${sub.name}:${si}`}
                  style={{ display: "inline-flex", alignItems: "center", gap: 5 }}
                >
                  <Pill tone="lav">{sub.kind}</Pill>
                  <Mono>{sub.name}</Mono>
                </span>
              ),
            )}
          </div>
        ) : (
          <span className="dim">No subjects</span>
        ),
    },
  ];

  return (
    <div className="card">
      <div className="card-head" style={{ marginBottom: 12 }}>
        <h3 className="section-title">Bindings Referencing This {detail.kind}</h3>
        <span className="dim note">
          {bindings.length} binding{bindings.length === 1 ? "" : "s"}
        </span>
      </div>
      <Table<KubeRelatedRoleBinding>
        size="small"
        rowKey={(row) => `${row.kind}/${row.namespace ?? "_cluster"}/${row.name}`}
        pagination={false}
        dataSource={bindings}
        columns={columns}
        scroll={{ x: "max-content" }}
        locale={{
          emptyText: (
            <Empty description={`No RoleBindings or ClusterRoleBindings reference this ${detail.kind}`} />
          ),
        }}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * RoleBindingSubjectsTab (RoleBinding / ClusterRoleBinding)
 * ------------------------------------------------------------------ */

const RB_SECTIONS = ["rb-subjects", "rb-rules"] as const;

export function RoleBindingSubjectsTab({ detail, onNavigateObject }: KubeDetailTabProps) {
  const { section } = useSections("k8s.rb.subjects", RB_SECTIONS);

  const { subjects, roleKind, roleName } = useMemo(() => {
    const rawSubjects = asArray(detail.object.subjects).map<KubeRbacSubject>((raw) => {
      const rec = asRecord(raw);
      return {
        kind: asString(rec.kind, "User"),
        name: asString(rec.name),
        namespace: rec.namespace ? asString(rec.namespace) : null,
      };
    });
    const roleRef = asRecord(detail.object.roleRef);
    return {
      subjects: rawSubjects,
      roleKind: asString(roleRef.kind, "Role"),
      roleName: asString(roleRef.name),
    };
  }, [detail.object.subjects, detail.object.roleRef]);

  const roleNs = roleKind === "ClusterRole" ? null : detail.namespace;
  const inheritedRules = detail.related.roleBindings[0]?.rules ?? [];

  const subjectColumns: ColumnsType<KubeRbacSubject> = [
    {
      title: "Kind",
      dataIndex: "kind",
      width: 150,
      render: (value: string) => <Pill tone="lav">{value}</Pill>,
    },
    {
      title: "Name",
      dataIndex: "name",
      render: (_, row) =>
        row.kind === "ServiceAccount" ? (
          <ObjectLink
            kind="ServiceAccount"
            namespace={row.namespace ?? detail.namespace}
            name={row.name}
            onNavigate={onNavigateObject}
          />
        ) : (
          <Mono>{row.name}</Mono>
        ),
    },
    {
      title: "Namespace",
      dataIndex: "namespace",
      width: 180,
      render: (value: string | null, row) => (
        <span className="mono dim">
          {value || (row.kind === "ServiceAccount" ? (detail.namespace ?? "—") : "cluster")}
        </span>
      ),
    },
  ];

  return (
    <div className="tab-stack">
      <Section
        id="rb-subjects"
        title="Bound Subjects"
        {...section}
        extra={
          <span className="dim note">
            {subjects.length} subject{subjects.length === 1 ? "" : "s"}
          </span>
        }
      >
        <Table<KubeRbacSubject>
          size="small"
          rowKey={(row, idx) => `${row.kind}:${row.namespace ?? ""}:${row.name}:${idx ?? 0}`}
          pagination={false}
          dataSource={subjects}
          columns={subjectColumns}
          scroll={{ x: "max-content" }}
          locale={{ emptyText: <Empty description="No subjects bound" /> }}
        />
      </Section>

      <Section
        id="rb-rules"
        title={roleName ? `Inherited Permissions (${roleKind}/${roleName})` : "Inherited Permissions"}
        {...section}
        extra={
          roleName ? (
            <>
              <span className="spacer" />
              <ObjectLink
                kind={roleKind}
                namespace={roleNs}
                name={roleName}
                label={`Inspect ${roleKind}/${roleName}`}
                onNavigate={onNavigateObject}
              />
            </>
          ) : null
        }
      >
        <RbacRulesTable rules={inheritedRules} />
      </Section>
    </div>
  );
}
