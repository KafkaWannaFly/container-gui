import { Alert, Descriptions, Empty, Table } from "antd";
import type { ColumnsType } from "antd/es/table";
import { useMemo, useState } from "react";
import { Section } from "../../../components/Section";
import { Mono, Pill } from "../../../components/ui";
import type { KubeBackendHealth } from "../../../types/kubernetes";
import { KubeObjectLink as ObjectLink } from "./KubeObjectLink";
import {
  hostMatchesTls,
  type ParsedBackend,
  parseIngressBackend,
  renderEndpointsPill,
} from "./NetworkingShared";
import { asArray, asRecord, asString, type KubeDetailTabProps } from "./types";

/* ------------------------------------------------------------------ *
 * IngressRulesTab
 * ------------------------------------------------------------------ */

interface IngressPathRow {
  key: string;
  path: string;
  pathType: string;
  backend: ParsedBackend;
}

interface IngressHostGroup {
  id: string;
  host: string;
  tls: boolean;
  paths: IngressPathRow[];
}

export function IngressRulesTab({ detail, onNavigateObject }: KubeDetailTabProps) {
  const [closed, setClosed] = useState<string[]>([]);
  const toggle = (id: string) =>
    setClosed((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));

  const healthMap = useMemo(() => {
    const map = new Map<string, KubeBackendHealth>();
    for (const item of detail.related.backendHealth) {
      map.set(item.serviceName, item);
    }
    return map;
  }, [detail.related.backendHealth]);

  const { hosts, defaultBackend, missingServices } = useMemo(() => {
    const spec = asRecord(detail.object.spec);
    const tlsHosts = new Set<string>();
    let hasWildcardFallback = false;
    for (const rawTls of asArray(spec.tls)) {
      const tlsRec = asRecord(rawTls);
      const list = asArray(tlsRec.hosts)
        .map((h) => asString(h))
        .filter(Boolean);
      if (list.length === 0 && asString(tlsRec.secretName)) {
        hasWildcardFallback = true;
      }
      for (const h of list) tlsHosts.add(h);
    }

    const parsedHosts: IngressHostGroup[] = asArray(spec.rules).map((rawRule, ri) => {
      const rule = asRecord(rawRule);
      const host = asString(rule.host);
      const http = asRecord(rule.http);
      const paths: IngressPathRow[] = asArray(http.paths).map((rawPath, pi) => {
        const p = asRecord(rawPath);
        return {
          key: `${ri}:${pi}:${asString(p.path, "/")}`,
          path: asString(p.path, "/"),
          pathType: asString(p.pathType, "ImplementationSpecific"),
          backend: parseIngressBackend(p.backend),
        };
      });
      return {
        id: `ing-host-${ri}`,
        host: host || "*",
        tls: hostMatchesTls(host, tlsHosts, hasWildcardFallback),
        paths,
      };
    });

    const rawDef = asRecord(spec.defaultBackend);
    const defBackend = Object.keys(rawDef).length > 0 ? parseIngressBackend(rawDef) : null;
    const validDefault = defBackend && (defBackend.serviceName || defBackend.resourceRef) ? defBackend : null;

    const missing = new Set<string>();
    for (const h of parsedHosts) {
      for (const p of h.paths) {
        if (p.backend.serviceName) {
          const health = healthMap.get(p.backend.serviceName);
          if (health && !health.exists) missing.add(p.backend.serviceName);
        }
      }
    }
    if (validDefault?.serviceName) {
      const health = healthMap.get(validDefault.serviceName);
      if (health && !health.exists) missing.add(validDefault.serviceName);
    }

    return {
      hosts: parsedHosts,
      defaultBackend: validDefault,
      missingServices: [...missing],
    };
  }, [detail.object.spec, healthMap]);

  const pathColumns: ColumnsType<IngressPathRow> = [
    {
      title: "Path",
      dataIndex: "path",
      width: 170,
      render: (value: string) => (
        <span className="mono" style={{ color: "var(--paper)" }}>
          {value}
        </span>
      ),
    },
    {
      title: "PathType",
      dataIndex: "pathType",
      width: 150,
      render: (value: string) => <Pill tone="neutral">{value}</Pill>,
    },
    {
      title: "Backend Service",
      key: "backend",
      render: (_, row) => {
        if (row.backend.resourceRef) {
          return (
            <ObjectLink
              kind={row.backend.resourceRef.kind}
              namespace={detail.namespace}
              name={row.backend.resourceRef.name}
              label={`${row.backend.resourceRef.kind}/${row.backend.resourceRef.name}`}
              onNavigate={onNavigateObject}
            />
          );
        }
        if (!row.backend.serviceName) return <span className="dim">—</span>;
        const health = healthMap.get(row.backend.serviceName);
        if (health && !health.exists) {
          return (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <span className="mono" style={{ color: "var(--coral)" }}>
                {row.backend.serviceName}
              </span>
              <Pill tone="coral">Missing</Pill>
            </span>
          );
        }
        return (
          <ObjectLink
            kind="Service"
            namespace={detail.namespace}
            name={row.backend.serviceName}
            onNavigate={onNavigateObject}
          />
        );
      },
    },
    {
      title: "Port",
      key: "port",
      width: 100,
      render: (_, row) =>
        row.backend.port ? <Mono>{row.backend.port}</Mono> : <span className="dim">—</span>,
    },
    {
      title: "Endpoints",
      key: "endpoints",
      width: 140,
      render: (_, row) => {
        if (!row.backend.serviceName) return <span className="dim">—</span>;
        return renderEndpointsPill(healthMap.get(row.backend.serviceName));
      },
    },
  ];

  if (hosts.length === 0 && !defaultBackend) {
    return (
      <div className="card">
        <Empty description="No routing rules or default backend configured on this Ingress" />
      </div>
    );
  }

  const defaultHealth = defaultBackend?.serviceName ? healthMap.get(defaultBackend.serviceName) : undefined;

  return (
    <div className="tab-stack">
      {missingServices.length > 0 ? (
        <Alert
          type="error"
          showIcon
          title={`${missingServices.length} backend Service${missingServices.length === 1 ? "" : "s"} not found`}
          description={
            <span>
              Referenced Service{missingServices.length === 1 ? "" : "s"}{" "}
              <Mono>{missingServices.join(", ")}</Mono> {missingServices.length === 1 ? "does" : "do"} not
              exist in namespace <Mono>{detail.namespace ?? "default"}</Mono>. Requests routed to missing
              backends return 503.
            </span>
          }
        />
      ) : null}

      {hosts.map((group) => (
        <Section
          key={group.id}
          id={group.id}
          title={`Host: ${group.host}`}
          closed={closed}
          onToggle={toggle}
          extra={
            <>
              <Pill tone={group.tls ? "teal" : "neutral"}>{group.tls ? "HTTPS · TLS" : "HTTP"}</Pill>
              <span className="dim note">
                {group.paths.length} path{group.paths.length === 1 ? "" : "s"}
              </span>
            </>
          }
        >
          <Table<IngressPathRow>
            size="small"
            rowKey="key"
            pagination={false}
            dataSource={group.paths}
            columns={pathColumns}
            scroll={{ x: "max-content" }}
            locale={{ emptyText: <Empty description="No HTTP paths declared for this host" /> }}
          />
        </Section>
      ))}

      {defaultBackend ? (
        <Section
          id="ing-default-backend"
          title="Default Backend (Fallback)"
          closed={closed}
          onToggle={toggle}
        >
          <Descriptions
            column={1}
            size="small"
            bordered
            items={[
              {
                key: "service",
                label: "Service",
                children: defaultBackend.resourceRef ? (
                  <ObjectLink
                    kind={defaultBackend.resourceRef.kind}
                    namespace={detail.namespace}
                    name={defaultBackend.resourceRef.name}
                    label={`${defaultBackend.resourceRef.kind}/${defaultBackend.resourceRef.name}`}
                    onNavigate={onNavigateObject}
                  />
                ) : defaultHealth && !defaultHealth.exists ? (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <span className="mono" style={{ color: "var(--coral)" }}>
                      {defaultBackend.serviceName}
                    </span>
                    <Pill tone="coral">Missing</Pill>
                  </span>
                ) : (
                  <ObjectLink
                    kind="Service"
                    namespace={detail.namespace}
                    name={defaultBackend.serviceName}
                    onNavigate={onNavigateObject}
                  />
                ),
              },
              {
                key: "port",
                label: "Port",
                children: defaultBackend.port ? (
                  <Mono>{defaultBackend.port}</Mono>
                ) : (
                  <span className="dim">—</span>
                ),
              },
              ...(defaultBackend.serviceName
                ? [
                    {
                      key: "health",
                      label: "Endpoint Health",
                      children: renderEndpointsPill(defaultHealth),
                    },
                  ]
                : []),
            ]}
          />
        </Section>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * IngressTlsTab
 * ------------------------------------------------------------------ */

interface IngressTlsEntry {
  key: string;
  secretName: string;
  hosts: string[];
}

export function IngressTlsTab({ detail, onNavigateObject }: KubeDetailTabProps) {
  const entries = useMemo<IngressTlsEntry[]>(() => {
    const spec = asRecord(detail.object.spec);
    return asArray(spec.tls).map((raw, i) => {
      const rec = asRecord(raw);
      return {
        key: `tls-${i}`,
        secretName: asString(rec.secretName),
        hosts: asArray(rec.hosts)
          .map((h) => asString(h))
          .filter(Boolean),
      };
    });
  }, [detail.object.spec]);

  if (entries.length === 0) {
    return (
      <div className="card">
        <Alert
          type="info"
          showIcon
          title="No TLS certificates configured — HTTP only"
          description="This Ingress only serves plain HTTP traffic. Add a spec.tls entry referencing a kubernetes.io/tls Secret to enable HTTPS termination."
        />
      </div>
    );
  }

  return (
    <div className="tab-stack">
      {entries.map((entry, idx) => (
        <div key={entry.key} className="card">
          <div className="card-head" style={{ marginBottom: 12 }}>
            <h3 className="section-title">TLS Binding #{idx + 1}</h3>
            {entry.secretName ? (
              <Pill tone="teal">HTTPS · TLS</Pill>
            ) : (
              <Pill tone="amber">Default controller cert</Pill>
            )}
            <span className="spacer" />
            {entry.secretName ? (
              <ObjectLink
                kind="Secret"
                namespace={detail.namespace}
                name={entry.secretName}
                label={`Secret / ${entry.secretName}`}
                onNavigate={onNavigateObject}
              />
            ) : null}
          </div>
          <div
            style={{
              border: "1px solid color-mix(in srgb, var(--teal) 35%, transparent)",
              borderRadius: 8,
              background: "color-mix(in srgb, var(--teal) 5%, transparent)",
              padding: 12,
            }}
          >
            <Descriptions
              column={1}
              size="small"
              bordered
              items={[
                {
                  key: "secret",
                  label: "Certificate Secret",
                  children: entry.secretName ? (
                    <ObjectLink
                      kind="Secret"
                      namespace={detail.namespace}
                      name={entry.secretName}
                      onNavigate={onNavigateObject}
                    />
                  ) : (
                    <span className="dim">None specified (uses Ingress controller default)</span>
                  ),
                },
                {
                  key: "hosts",
                  label: "Matched Hosts",
                  children:
                    entry.hosts.length > 0 ? (
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        {entry.hosts.map((host) => (
                          <Pill key={host} tone="neutral">
                            <Mono>{host}</Mono>
                          </Pill>
                        ))}
                      </div>
                    ) : (
                      <span className="dim">All hosts (wildcard default)</span>
                    ),
                },
              ]}
            />
          </div>
        </div>
      ))}
    </div>
  );
}
