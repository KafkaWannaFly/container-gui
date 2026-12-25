import { Alert, Button, Descriptions, type DescriptionsProps, Empty, Table, Tooltip } from "antd";
import type { ColumnsType } from "antd/es/table";
import { useMemo, useState } from "react";
import { CopyOutlined } from "../../../components/icons";
import { Section, useSections } from "../../../components/Section";
import { Mono, Pill } from "../../../components/ui";
import type { KubeBackendHealth, KubeRelatedEndpoint } from "../../../types/kubernetes";
import { KubeKindIcon } from "../KubeKindIcon";
import { kindColor } from "../model";
import { asArray, asNumber, asRecord, asString, asStringRecord, type KubeDetailTabProps } from "./types";

/* ------------------------------------------------------------------ *
 * Shared local helpers
 * ------------------------------------------------------------------ */

function ObjectLink({
  kind,
  namespace,
  name,
  label,
  onNavigate,
}: {
  kind: string;
  namespace: string | null | undefined;
  name: string;
  label?: string;
  onNavigate: KubeDetailTabProps["onNavigateObject"];
}) {
  return (
    <button
      type="button"
      className="row-link"
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        background: "none",
        border: 0,
        padding: 0,
        font: "inherit",
        cursor: "pointer",
        textAlign: "left",
      }}
      onClick={() => onNavigate(kind, namespace, name)}
    >
      <KubeKindIcon kind={kind} size={13} color={kindColor(kind)} />
      <span className="mono">{label ?? name}</span>
    </button>
  );
}

function CopyableValue({
  text,
  label,
  onCopy,
}: {
  text: string;
  label: string;
  onCopy: (text: string, label: string) => void;
}) {
  return (
    <button
      type="button"
      className="copyable mono"
      style={{ maxWidth: "100%", textAlign: "left", wordBreak: "break-all" }}
      aria-label={`Copy ${label.toLowerCase()}`}
      onClick={() => onCopy(text, label)}
    >
      <span>{text}</span>
      <CopyOutlined />
    </button>
  );
}

interface ParsedBackend {
  serviceName: string;
  port: string;
  resourceRef: { kind: string; name: string } | null;
}

function parseIngressBackend(raw: unknown): ParsedBackend {
  const rec = asRecord(raw);
  const service = asRecord(rec.service);
  const serviceName = asString(service.name) || asString(rec.serviceName);
  const portRec = asRecord(service.port);
  const portNum = asNumber(portRec.number);
  const portName = asString(portRec.name);
  const legacyPort = rec.servicePort != null ? asString(rec.servicePort) : "";
  const port = portNum != null ? String(portNum) : portName || legacyPort;

  const resource = asRecord(rec.resource);
  const resKind = asString(resource.kind);
  const resName = asString(resource.name);
  const resourceRef = resKind && resName ? { kind: resKind, name: resName } : null;

  return { serviceName, port, resourceRef };
}

function hostMatchesTls(host: string, tlsHosts: Set<string>, hasWildcardFallback: boolean): boolean {
  if (hasWildcardFallback) return true;
  if (!host) return false;
  if (tlsHosts.has(host)) return true;
  const dot = host.indexOf(".");
  if (dot > 0) {
    const wildcard = `*${host.slice(dot)}`;
    if (tlsHosts.has(wildcard)) return true;
  }
  return false;
}

function suggestedLocalPort(servicePort: number): number {
  if (servicePort >= 1024) return servicePort;
  if (servicePort === 80) return 8080;
  if (servicePort === 443) return 8443;
  return servicePort + 8000;
}

function renderEndpointsPill(health: KubeBackendHealth | undefined) {
  if (!health) return <Pill tone="neutral">Unknown</Pill>;
  if (!health.exists) return <Pill tone="coral">Not found</Pill>;
  const tone = health.readyEndpoints > 0 ? "green" : "amber";
  return (
    <Pill tone={tone}>
      {health.readyEndpoints}/{health.totalEndpoints} ready
    </Pill>
  );
}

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

/* ------------------------------------------------------------------ *
 * ServicePortsTab
 * ------------------------------------------------------------------ */

interface ServicePortRow {
  key: string;
  name: string;
  protocol: string;
  port: number;
  targetPort: string;
  nodePort: number | null;
  appProtocol: string;
}

const SVC_PORT_SECTIONS = ["svc-ports", "svc-connectivity"] as const;

export function ServicePortsTab({ detail, onCopy }: KubeDetailTabProps) {
  const { section } = useSections("k8s.service.ports", SVC_PORT_SECTIONS);

  const { svcType, clusterIP, clusterIPs, externalName, lbIngress, ports } = useMemo(() => {
    const spec = asRecord(detail.object.spec);
    const status = asRecord(detail.object.status);
    const lb = asRecord(status.loadBalancer);
    const ingressHosts = asArray(lb.ingress)
      .map((raw) => {
        const rec = asRecord(raw);
        return asString(rec.ip) || asString(rec.hostname);
      })
      .filter(Boolean);
    const parsedPorts: ServicePortRow[] = asArray(spec.ports).map((raw, i) => {
      const p = asRecord(raw);
      const port = asNumber(p.port) ?? 0;
      const targetPort = p.targetPort != null ? asString(p.targetPort) : String(port);
      return {
        key: `${asString(p.name)}-${port}-${i}`,
        name: asString(p.name),
        protocol: asString(p.protocol, "TCP"),
        port,
        targetPort,
        nodePort: asNumber(p.nodePort),
        appProtocol: asString(p.appProtocol),
      };
    });
    return {
      svcType: asString(spec.type, "ClusterIP"),
      clusterIP: asString(spec.clusterIP),
      clusterIPs: asArray(spec.clusterIPs)
        .map((ip) => asString(ip))
        .filter(Boolean),
      externalName: asString(spec.externalName),
      lbIngress: ingressHosts,
      ports: parsedPorts,
    };
  }, [detail.object.spec, detail.object.status]);

  const ns = detail.namespace ?? "default";
  const fqdn = `${detail.name}.${ns}.svc.cluster.local`;
  const shortDns = `${detail.name}.${ns}.svc`;
  const portForwardFor = (port: number) =>
    `kubectl -n ${ns} port-forward svc/${detail.name} ${suggestedLocalPort(port)}:${port}`;
  const defaultPort = ports[0]?.port ?? 80;
  const quickPortForward = portForwardFor(defaultPort);

  const isHeadless = svcType === "ClusterIP" && clusterIP === "None";
  const typeTone = svcType === "ExternalName" ? "lav" : isHeadless ? "neutral" : "teal";

  const portColumns: ColumnsType<ServicePortRow> = [
    {
      title: "Name",
      dataIndex: "name",
      render: (value: string) =>
        value ? (
          <span className="mono" style={{ color: "var(--paper)" }}>
            {value}
          </span>
        ) : (
          <span className="dim">—</span>
        ),
    },
    {
      title: "Protocol",
      dataIndex: "protocol",
      width: 100,
      render: (value: string) => <Pill tone="neutral">{value}</Pill>,
    },
    {
      title: "Service Port",
      dataIndex: "port",
      width: 120,
      render: (value: number) => (
        <span className="mono" style={{ color: "var(--teal)" }}>
          {value}
        </span>
      ),
    },
    {
      title: "Target Port",
      dataIndex: "targetPort",
      width: 120,
      render: (value: string) => <Mono>{value || "—"}</Mono>,
    },
    {
      title: "NodePort",
      dataIndex: "nodePort",
      width: 110,
      render: (value: number | null) =>
        value != null ? <Mono>{value}</Mono> : <span className="dim">—</span>,
    },
    {
      title: "AppProtocol",
      dataIndex: "appProtocol",
      width: 120,
      render: (value: string) =>
        value ? <span className="mono dim">{value}</span> : <span className="dim">—</span>,
    },
    {
      title: "",
      key: "pf",
      width: 145,
      align: "right",
      render: (_, row) => {
        const cmd = portForwardFor(row.port);
        return (
          <Tooltip title={cmd}>
            <Button
              size="small"
              icon={<CopyOutlined />}
              onClick={() => onCopy(cmd, `port-forward (${row.port})`)}
            >
              Port Forward
            </Button>
          </Tooltip>
        );
      },
    },
  ];

  const connectivityItems: DescriptionsProps["items"] = [
    {
      key: "type",
      label: "Service Type",
      children: <Pill tone={typeTone}>{isHeadless ? "ClusterIP (Headless)" : svcType}</Pill>,
    },
    {
      key: "fqdn",
      label: "FQDN",
      children: <CopyableValue text={fqdn} label="Service FQDN" onCopy={onCopy} />,
    },
    {
      key: "short-dns",
      label: "Short DNS",
      children: (
        <span style={{ display: "inline-flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <CopyableValue text={detail.name} label="Same-namespace DNS" onCopy={onCopy} />
          <span className="dim">·</span>
          <CopyableValue text={shortDns} label="Namespace DNS" onCopy={onCopy} />
        </span>
      ),
    },
    ...(svcType === "ExternalName"
      ? [
          {
            key: "external-name",
            label: "ExternalName (CNAME)",
            children: externalName ? (
              <CopyableValue text={externalName} label="ExternalName" onCopy={onCopy} />
            ) : (
              <span className="dim">—</span>
            ),
          },
        ]
      : [
          {
            key: "cluster-ip",
            label: "ClusterIP",
            children:
              clusterIP && clusterIP !== "None" ? (
                <CopyableValue
                  text={clusterIPs.length > 1 ? clusterIPs.join(", ") : clusterIP}
                  label="ClusterIP"
                  onCopy={onCopy}
                />
              ) : (
                <span className="mono dim">{clusterIP || "None"}</span>
              ),
          },
          ...(lbIngress.length > 0
            ? [
                {
                  key: "lb-ingress",
                  label: "LoadBalancer Ingress",
                  children: (
                    <CopyableValue text={lbIngress.join(", ")} label="LoadBalancer ingress" onCopy={onCopy} />
                  ),
                },
              ]
            : []),
          {
            key: "port-forward",
            label: "kubectl port-forward",
            children: (
              <CopyableValue text={quickPortForward} label="kubectl port-forward command" onCopy={onCopy} />
            ),
          },
        ]),
  ];

  return (
    <div className="tab-stack">
      <Section
        id="svc-ports"
        title="Port Mappings"
        {...section}
        extra={
          <span className="dim note">
            {ports.length} port{ports.length === 1 ? "" : "s"}
          </span>
        }
      >
        {svcType === "ExternalName" && ports.length === 0 ? (
          <span className="dim">
            ExternalName Services do not map Service ports — clients connect directly to the CNAME target (
            <Mono>{externalName || "—"}</Mono>).
          </span>
        ) : (
          <Table<ServicePortRow>
            size="small"
            rowKey="key"
            pagination={false}
            dataSource={ports}
            columns={portColumns}
            scroll={{ x: "max-content" }}
            locale={{ emptyText: <Empty description="No ports defined on this Service" /> }}
          />
        )}
      </Section>

      <Section
        id="svc-connectivity"
        title="In-Cluster Connectivity"
        {...section}
        extra={
          <>
            <span className="spacer" />
            <Button
              type="text"
              size="small"
              icon={<CopyOutlined />}
              onClick={() => onCopy(fqdn, "Service FQDN")}
            >
              Copy FQDN
            </Button>
          </>
        }
      >
        <Descriptions column={1} size="small" bordered items={connectivityItems} />
      </Section>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * ServiceEndpointsTab
 * ------------------------------------------------------------------ */

export function ServiceEndpointsTab({ detail, onNavigateObject }: KubeDetailTabProps) {
  const spec = asRecord(detail.object.spec);
  const svcType = asString(spec.type, "ClusterIP");
  const externalName = asString(spec.externalName);
  const selector = asStringRecord(spec.selector);

  if (svcType === "ExternalName") {
    const fqdn = `${detail.name}.${detail.namespace ?? "default"}.svc.cluster.local`;
    return (
      <div className="card">
        <Alert
          type="info"
          showIcon
          title="ExternalName Service (No EndpointSlices)"
          description={
            <span>
              CoreDNS resolves <Mono>{fqdn}</Mono> as a CNAME record pointing to{" "}
              <Mono>{externalName || "external target"}</Mono>. ExternalName Services do not select Pods or
              maintain EndpointSlices.
            </span>
          }
        />
      </div>
    );
  }

  const endpoints = detail.related.endpoints;
  const readyCount = endpoints.filter((e) => e.ready).length;
  const selectorPairs = Object.entries(selector).map(([k, v]) => `${k}=${v}`);

  const columns: ColumnsType<KubeRelatedEndpoint> = [
    {
      title: "Address",
      dataIndex: "address",
      render: (value: string) => (
        <span className="mono" style={{ color: "var(--paper)" }}>
          {value}
        </span>
      ),
    },
    {
      title: "Ports",
      dataIndex: "ports",
      render: (ports: string[]) =>
        ports.length > 0 ? (
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
            {ports.map((p) => (
              <Pill key={p} tone="neutral">
                <Mono>{p}</Mono>
              </Pill>
            ))}
          </div>
        ) : (
          <span className="dim">—</span>
        ),
    },
    {
      title: "Status",
      key: "status",
      width: 120,
      render: (_, row) => {
        if (row.terminating) return <Pill tone="amber">Terminating</Pill>;
        if (row.ready) return <Pill tone="green">Ready</Pill>;
        return <Pill tone="coral">NotReady</Pill>;
      },
    },
    {
      title: "Target Pod",
      key: "target",
      render: (_, row) => {
        if (!row.targetName) return <span className="dim">—</span>;
        const targetKind = row.targetKind || "Pod";
        return (
          <ObjectLink
            kind={targetKind}
            namespace={row.targetNamespace ?? detail.namespace}
            name={row.targetName}
            label={targetKind === "Pod" ? row.targetName : `${targetKind}/${row.targetName}`}
            onNavigate={onNavigateObject}
          />
        );
      },
    },
    {
      title: "Node",
      dataIndex: "node",
      render: (node: string | null) =>
        node ? (
          <ObjectLink kind="Node" namespace={null} name={node} onNavigate={onNavigateObject} />
        ) : (
          <span className="dim">—</span>
        ),
    },
    {
      title: "Zone",
      dataIndex: "zone",
      render: (zone: string | null) =>
        zone ? <span className="mono dim">{zone}</span> : <span className="dim">—</span>,
    },
    {
      title: "EndpointSlice",
      dataIndex: "slice",
      render: (slice: string) =>
        slice ? <span className="mono dim">{slice}</span> : <span className="dim">—</span>,
    },
  ];

  return (
    <div className="tab-stack">
      {readyCount === 0 ? (
        <Alert
          type="warning"
          showIcon
          title={endpoints.length === 0 ? "No backing Pods match this Service selector" : "0 ready endpoints"}
          description={
            selectorPairs.length > 0 ? (
              <span>
                Selector <Mono>{selectorPairs.join(", ")}</Mono> currently has 0 ready endpoints in namespace{" "}
                <Mono>{detail.namespace ?? "default"}</Mono>. Connections to this Service will fail until at
                least one matching Pod passes readiness probes.
              </span>
            ) : (
              "This Service currently has 0 ready endpoints."
            )
          }
        />
      ) : null}

      <div className="card">
        <div className="card-head" style={{ marginBottom: 12 }}>
          <h3 className="section-title">EndpointSlices</h3>
          <span className="dim note">
            {readyCount}/{endpoints.length} ready endpoint{endpoints.length === 1 ? "" : "s"}
          </span>
        </div>
        <Table<KubeRelatedEndpoint>
          size="small"
          rowKey={(row, idx) => `${row.slice}:${row.address}:${idx ?? 0}`}
          pagination={false}
          dataSource={endpoints}
          columns={columns}
          scroll={{ x: "max-content" }}
          locale={{
            emptyText: (
              <Empty description="0 endpoints — verify the Service selector matches running Pod labels" />
            ),
          }}
        />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * NetworkPolicyRulesTab
 * ------------------------------------------------------------------ */

interface SelectorSummary {
  isEmpty: boolean;
  terms: string[];
}

function summarizeLabelSelector(raw: unknown): SelectorSummary {
  const rec = asRecord(raw);
  const terms: string[] = [];
  for (const [k, v] of Object.entries(asStringRecord(rec.matchLabels))) {
    terms.push(`${k}=${v}`);
  }
  for (const exprRaw of asArray(rec.matchExpressions)) {
    const expr = asRecord(exprRaw);
    const key = asString(expr.key);
    const op = asString(expr.operator);
    const vals = asArray(expr.values)
      .map((v) => asString(v))
      .filter(Boolean);
    if (key && op) {
      terms.push(vals.length > 0 ? `${key} ${op} [${vals.join(", ")}]` : `${key} ${op}`);
    }
  }
  return { isEmpty: terms.length === 0, terms };
}

interface ParsedPeerPart {
  kind: "Pod Selector" | "Namespace Selector" | "IP Block";
  tone: string;
  expr: string;
  except?: string[];
}

interface ParsedNpRule {
  key: string;
  peers: ParsedPeerPart[][];
  ports: string[];
}

function parseNpRules(rawRules: unknown[], direction: "Ingress" | "Egress"): ParsedNpRule[] {
  const peerField = direction === "Ingress" ? "from" : "to";
  return rawRules.map((rawRule, ri) => {
    const rule = asRecord(rawRule);
    const peers: ParsedPeerPart[][] = asArray(rule[peerField]).map((rawPeer) => {
      const peer = asRecord(rawPeer);
      const parts: ParsedPeerPart[] = [];
      if (peer.namespaceSelector !== undefined) {
        const nsSel = summarizeLabelSelector(peer.namespaceSelector);
        parts.push({
          kind: "Namespace Selector",
          tone: "violet",
          expr: nsSel.isEmpty ? "{} (All Namespaces)" : nsSel.terms.join(" · "),
        });
      }
      if (peer.podSelector !== undefined) {
        const podSel = summarizeLabelSelector(peer.podSelector);
        parts.push({
          kind: "Pod Selector",
          tone: "teal",
          expr: podSel.isEmpty
            ? peer.namespaceSelector !== undefined
              ? "{} (All Pods in matched namespaces)"
              : "{} (All Pods in same namespace)"
            : podSel.terms.join(" · "),
        });
      }
      if (peer.ipBlock !== undefined) {
        const block = asRecord(peer.ipBlock);
        const cidr = asString(block.cidr, "0.0.0.0/0");
        const except = asArray(block.except)
          .map((e) => asString(e))
          .filter(Boolean);
        parts.push({
          kind: "IP Block",
          tone: "lav",
          expr: cidr,
          except: except.length > 0 ? except : undefined,
        });
      }
      return parts;
    });

    const ports = asArray(rule.ports).map((rawPort) => {
      const p = asRecord(rawPort);
      const proto = asString(p.protocol, "TCP");
      const port = p.port != null ? asString(p.port) : "All";
      const endPort = asNumber(p.endPort);
      const range = endPort != null && port !== "All" ? `${port}-${endPort}` : port;
      return `${range}/${proto}`;
    });

    return { key: `${direction}-${ri}`, peers, ports };
  });
}

const NP_SECTIONS = ["np-ingress", "np-egress"] as const;

export function NetworkPolicyRulesTab({ detail }: KubeDetailTabProps) {
  const { section } = useSections("k8s.netpol.rules", NP_SECTIONS);

  const { podSelector, ingressEnabled, egressEnabled, ingressRules, egressRules } = useMemo(() => {
    const spec = asRecord(detail.object.spec);
    const rawTypes = asArray(spec.policyTypes)
      .map((t) => asString(t))
      .filter(Boolean);
    const types =
      rawTypes.length > 0 ? rawTypes : ["Ingress", ...(spec.egress !== undefined ? ["Egress"] : [])];

    return {
      podSelector: summarizeLabelSelector(spec.podSelector),
      ingressEnabled: types.includes("Ingress"),
      egressEnabled: types.includes("Egress"),
      ingressRules: parseNpRules(asArray(spec.ingress), "Ingress"),
      egressRules: parseNpRules(asArray(spec.egress), "Egress"),
    };
  }, [detail.object.spec]);

  const denyAllDirections = [
    ...(ingressEnabled && ingressRules.length === 0 ? ["Ingress"] : []),
    ...(egressEnabled && egressRules.length === 0 ? ["Egress"] : []),
  ];

  const renderDirectionSection = (
    id: (typeof NP_SECTIONS)[number],
    dir: "Ingress" | "Egress",
    enabled: boolean,
    rules: ParsedNpRule[],
  ) => {
    if (!enabled) {
      return (
        <Section id={id} title={`${dir} Rules`} {...section} extra={<Pill tone="neutral">Unrestricted</Pill>}>
          <span className="dim">
            Not listed in <Mono>spec.policyTypes</Mono> — {dir.toLowerCase()} traffic is not restricted by
            this NetworkPolicy.
          </span>
        </Section>
      );
    }

    if (rules.length === 0) {
      return (
        <Section id={id} title={`${dir} Rules`} {...section} extra={<Pill tone="coral">Deny All</Pill>}>
          <Alert
            type="error"
            showIcon
            title={`Implicit Deny All ${dir}`}
            description={
              <span>
                <Mono>policyTypes</Mono> includes <Mono>{dir}</Mono> and no allow rules are declared — all{" "}
                {dir.toLowerCase()} traffic for matched Pods is dropped unless explicitly allowed by another
                NetworkPolicy.
              </span>
            }
          />
        </Section>
      );
    }

    return (
      <Section
        id={id}
        title={`${dir} Allow Rules`}
        {...section}
        extra={
          <span className="dim note">
            {rules.length} allow rule{rules.length === 1 ? "" : "s"}
          </span>
        }
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {rules.map((rule, idx) => (
            <div
              key={rule.key}
              style={{
                border: "1px solid var(--graphite)",
                borderRadius: 8,
                background: "var(--void)",
                padding: 12,
                display: "grid",
                gridTemplateColumns: "minmax(0, 1fr) auto minmax(160px, 240px)",
                gap: 12,
                alignItems: "center",
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div className="dim" style={{ fontSize: 11, marginBottom: 6 }}>
                  RULE #{idx + 1} · {dir === "Ingress" ? "ALLOW FROM" : "ALLOW TO"}
                </div>
                {rule.peers.length === 0 ? (
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <Pill tone="teal">Any Peer</Pill>
                    <span className="mono muted">
                      {dir === "Ingress" ? "All sources (unrestricted peers)" : "All destinations"}
                    </span>
                  </div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {rule.peers.map((peerParts, pi) => (
                      <div
                        key={pi}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          flexWrap: "wrap",
                        }}
                      >
                        {peerParts.length === 0 ? (
                          <Pill tone="teal">Any Peer</Pill>
                        ) : (
                          peerParts.map((part, partIdx) => (
                            <span
                              key={partIdx}
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 6,
                                flexWrap: "wrap",
                              }}
                            >
                              {partIdx > 0 ? (
                                <span className="dim mono" style={{ fontSize: 11 }}>
                                  AND
                                </span>
                              ) : null}
                              <Pill tone={part.tone}>{part.kind}</Pill>
                              <Mono>{part.expr}</Mono>
                              {part.except?.length ? (
                                <span
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: 4,
                                    flexWrap: "wrap",
                                  }}
                                >
                                  <span className="dim" style={{ fontSize: 11 }}>
                                    except
                                  </span>
                                  {part.except.map((ex) => (
                                    <Pill key={ex} tone="coral">
                                      <Mono>{ex}</Mono>
                                    </Pill>
                                  ))}
                                </span>
                              ) : null}
                            </span>
                          ))
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="dim mono" aria-hidden="true">
                →
              </div>

              <div style={{ minWidth: 0 }}>
                <div className="dim" style={{ fontSize: 11, marginBottom: 6 }}>
                  PORTS &amp; PROTOCOLS
                </div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {rule.ports.length > 0 ? (
                    rule.ports.map((pt) => (
                      <Pill key={pt} tone="neutral">
                        <Mono>{pt}</Mono>
                      </Pill>
                    ))
                  ) : (
                    <Pill tone="neutral">All ports</Pill>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </Section>
    );
  };

  return (
    <div className="tab-stack">
      {podSelector.isEmpty && denyAllDirections.length > 0 ? (
        <Alert
          type="warning"
          showIcon
          title={`Default-Deny ${denyAllDirections.join(" & ")} Policy (matches every Pod in ${detail.namespace ?? "namespace"})`}
          description="podSelector is empty ({}) and no allow rules are declared — traffic in the isolated direction(s) is blocked unless explicitly allowed by another NetworkPolicy."
        />
      ) : null}

      <div className="card">
        <div className="toolbar">
          <h3 className="section-title" style={{ margin: 0 }}>
            Target Pod Selector
          </h3>
          {podSelector.isEmpty ? (
            <Pill tone="amber">{"{} (All Pods in namespace)"}</Pill>
          ) : (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {podSelector.terms.map((term) => (
                <Pill key={term} tone="teal">
                  <Mono>{term}</Mono>
                </Pill>
              ))}
            </div>
          )}
        </div>
      </div>

      {renderDirectionSection("np-ingress", "Ingress", ingressEnabled, ingressRules)}
      {renderDirectionSection("np-egress", "Egress", egressEnabled, egressRules)}
    </div>
  );
}
