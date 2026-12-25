import { Alert, Button, Descriptions, type DescriptionsProps, Empty, Table, Tooltip } from "antd";
import type { ColumnsType } from "antd/es/table";
import { useMemo } from "react";
import { CopyOutlined } from "../../../components/icons";
import { Section, useSections } from "../../../components/Section";
import { Mono, Pill } from "../../../components/ui";
import type { KubeRelatedEndpoint } from "../../../types/kubernetes";
import { KubeObjectLink as ObjectLink } from "./KubeObjectLink";
import { kubectlCommand } from "./model";
import { CopyableValue, suggestedLocalPort } from "./NetworkingShared";
import { asArray, asNumber, asRecord, asString, asStringRecord, type KubeDetailTabProps } from "./types";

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

export function ServicePortsTab({ detail, cluster, onCopy }: KubeDetailTabProps) {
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
    kubectlCommand(cluster, [
      "-n",
      ns,
      "port-forward",
      `svc/${detail.name}`,
      `${suggestedLocalPort(port)}:${port}`,
    ]);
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
