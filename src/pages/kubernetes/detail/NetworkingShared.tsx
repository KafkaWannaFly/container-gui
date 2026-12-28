import { CopyOutlined } from "../../../components/icons";
import { Pill } from "../../../components/ui";
import type { KubeBackendHealth } from "../../../types/kubernetes";
import { asNumber, asRecord, asString } from "./types";

/* ------------------------------------------------------------------ *
 * Shared local helpers
 * ------------------------------------------------------------------ */

export function CopyableValue({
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

export interface ParsedBackend {
  serviceName: string;
  port: string;
  resourceRef: { kind: string; name: string } | null;
}

export function parseIngressBackend(raw: unknown): ParsedBackend {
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

export function hostMatchesTls(host: string, tlsHosts: Set<string>, hasWildcardFallback: boolean): boolean {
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

export function suggestedLocalPort(servicePort: number): number {
  if (servicePort >= 1024) return servicePort;
  if (servicePort === 80) return 8080;
  if (servicePort === 443) return 8443;
  return servicePort + 8000;
}

export function renderEndpointsPill(health: KubeBackendHealth | undefined) {
  if (!health) return <Pill tone="neutral">Unknown</Pill>;
  if (!health.exists) return <Pill tone="coral">Not found</Pill>;
  const tone = health.readyEndpoints > 0 ? "green" : "amber";
  return (
    <Pill tone={tone}>
      {health.readyEndpoints}/{health.totalEndpoints} ready
    </Pill>
  );
}
