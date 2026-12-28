import { formatSelector } from "../formatting";
import { asArray, asRecord, asString } from "../types";
import type { HeaderStat, StatsBuilder, StatsContext } from "./types";

function buildIngressStats({ detail, spec, status, annotations }: StatsContext): HeaderStat[] {
  const className =
    asString(spec.ingressClassName) || annotations["kubernetes.io/ingress.class"] || "default";
  const lbIngress = asArray(asRecord(status.loadBalancer).ingress).map(asRecord);
  const addr = lbIngress.map((i) => asString(i.ip || i.hostname)).find(Boolean) ?? "";
  const rules = asArray(spec.rules).map(asRecord);
  const hosts = rules.map((r) => asString(r.host, "*"));
  const totalPaths = rules.reduce((sum, r) => sum + asArray(asRecord(r.http).paths).length, 0);
  const broken = detail.related.backendHealth.filter((b) => !b.exists).length;
  const tls = asArray(spec.tls).map(asRecord);
  const tlsSecrets = tls.map((t) => asString(t.secretName)).filter(Boolean);
  return [
    {
      k: "Class",
      v: className,
      small: "ingressClassName",
      tip: "Ingress controller class handling this Ingress.",
    },
    {
      k: "Address",
      v: addr || "Pending",
      small: addr ? "load balancer" : "awaiting controller",
      tip: "External IP or hostname assigned by the Ingress controller.",
    },
    {
      k: "Hosts",
      v: String(hosts.length),
      small: hosts.slice(0, 2).join(" · ") || "wildcard",
      tip: "Configured virtual hosts.",
    },
    {
      k: "Paths",
      v: String(totalPaths),
      small: broken > 0 ? `${broken} broken backend${broken === 1 ? "" : "s"}` : "all backends valid",
      color: broken > 0 ? "var(--coral)" : undefined,
      tip: "Total HTTP path rules and backend validation status.",
    },
    {
      k: "TLS",
      v: tls.length ? `${tls.length} cert${tls.length === 1 ? "" : "s"}` : "None",
      small: tlsSecrets.length ? tlsSecrets.slice(0, 2).join(", ") : "HTTP only",
      color: tls.length ? "var(--teal)" : undefined,
      tip: "TLS certificates bound to this Ingress.",
    },
  ];
}

function buildServiceStats({ detail, spec }: StatsContext): HeaderStat[] {
  const svcType = asString(spec.type, "ClusterIP");
  const clusterIP = asString(spec.clusterIP, "None");
  const ports = asArray(spec.ports).map(asRecord);
  const firstPort = ports[0];
  const portSummary = !firstPort
    ? "—"
    : ports.length === 1
      ? `${asString(firstPort.port)} → ${asString(firstPort.targetPort || firstPort.port)}`
      : `${ports.length} ports`;
  const protos = [...new Set(ports.map((p) => asString(p.protocol, "TCP")))].join(", ");
  const eps = detail.related.endpoints;
  const readyEps = eps.filter((e) => e.ready).length;
  const isExt = svcType === "ExternalName";
  return [
    {
      k: "Type",
      v: svcType,
      small: isExt
        ? "DNS CNAME alias"
        : clusterIP === "None"
          ? "headless service"
          : svcType === "ClusterIP"
            ? "internal VIP"
            : svcType === "NodePort"
              ? "node-level port"
              : "external LB",
      color: isExt ? "var(--lav)" : undefined,
      tip: "Kubernetes Service exposure type.",
    },
    isExt
      ? {
          k: "External Name",
          v: asString(spec.externalName, "—"),
          small: "resolved by CoreDNS",
          tip: "CNAME target returned by cluster DNS.",
        }
      : {
          k: "Cluster IP",
          v: clusterIP,
          small: asString(spec.ipFamilyPolicy, "SingleStack"),
          tip: "Cluster-internal virtual IP address.",
        },
    {
      k: "Ports",
      v: portSummary,
      small: protos || "no ports",
      tip: "Service port to target container port mapping.",
    },
    {
      k: "Endpoints",
      v: isExt ? "N/A" : `${readyEps} / ${eps.length}`,
      small: isExt
        ? "no selector"
        : eps.length === 0
          ? "no pods matched"
          : readyEps === eps.length
            ? "all ready"
            : `${eps.length - readyEps} not ready`,
      color: isExt
        ? undefined
        : readyEps === 0
          ? "var(--amber)"
          : readyEps === eps.length
            ? "var(--green)"
            : "var(--amber)",
      tip: "Ready backend endpoints out of total EndpointSlice addresses.",
    },
    {
      k: "Session Affinity",
      v: asString(spec.sessionAffinity, "None"),
      small: asString(spec.internalTrafficPolicy, "Cluster"),
      tip: "Client session stickiness and internal traffic routing policy.",
    },
  ];
}

function buildNetworkPolicyStats({ detail, spec }: StatsContext): HeaderStat[] {
  const types = asArray(spec.policyTypes).map((t) => asString(t));
  const effectiveTypes = types.length ? types : ["Ingress"];
  const sel = formatSelector(asRecord(spec.podSelector));
  const ingressRules = asArray(spec.ingress);
  const egressRules = asArray(spec.egress);
  const hasIngress = effectiveTypes.includes("Ingress");
  const hasEgress = effectiveTypes.includes("Egress");
  return [
    {
      k: "Policy Types",
      v: effectiveTypes.join(", "),
      small: hasIngress && hasEgress ? "both directions isolated" : "single direction",
      tip: "Traffic directions restricted by this NetworkPolicy.",
    },
    {
      k: "Pod Selector",
      v: sel === "{}" ? "{} (All Pods)" : sel,
      small: sel === "{}" ? "namespace-wide" : "selected pods",
      color: sel === "{}" ? "var(--amber)" : undefined,
      tip: "Label selector choosing which Pods this policy isolates.",
    },
    {
      k: "Affected Pods",
      v: String(detail.related.pods.length),
      small: detail.namespace ? `in ${detail.namespace}` : undefined,
      tip: "Pods currently matched by podSelector.",
    },
    {
      k: "Ingress Rules",
      v: hasIngress ? String(ingressRules.length) : "Open",
      small: hasIngress ? (ingressRules.length === 0 ? "deny all inbound" : "allow rule(s)") : "not isolated",
      color: hasIngress && ingressRules.length === 0 ? "var(--coral)" : undefined,
      tip: "Number of allowed inbound rules.",
    },
    {
      k: "Egress Rules",
      v: hasEgress ? String(egressRules.length) : "Open",
      small: hasEgress ? (egressRules.length === 0 ? "deny all outbound" : "allow rule(s)") : "not isolated",
      color: hasEgress && egressRules.length === 0 ? "var(--coral)" : undefined,
      tip: "Number of allowed outbound rules.",
    },
  ];
}

export const NETWORKING_STATS_BUILDERS: Record<string, StatsBuilder> = {
  Ingress: buildIngressStats,
  Service: buildServiceStats,
  NetworkPolicy: buildNetworkPolicyStats,
};
