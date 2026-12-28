import { CopyOutlined } from "../../../../components/icons";
import { Mono, Pill } from "../../../../components/ui";
import { KubeObjectLink as ObjectRefLink } from "../KubeObjectLink";
import { formatSelector } from "../model";
import { asArray, asRecord, asString } from "../types";
import type { SummaryBuilder, SummaryContext } from "./types";

function buildIngressSummary({ spec, status, annotations, ns, onNavigate, push }: SummaryContext): void {
  const className =
    asString(spec.ingressClassName) || annotations["kubernetes.io/ingress.class"] || "default";
  const lbIngress = asArray(asRecord(status.loadBalancer).ingress).map(asRecord);
  const addrs = lbIngress.map((i) => asString(i.ip || i.hostname)).filter(Boolean);
  const defSvc = asRecord(asRecord(spec.defaultBackend).service);
  const defSvcName = asString(defSvc.name);
  const defPort = asRecord(defSvc.port);
  const defPortStr = asString(defPort.number || defPort.name);
  const tlsList = asArray(spec.tls).map(asRecord);
  push("class", "IngressClass", <Pill tone="lav">{className}</Pill>);
  push(
    "address",
    "LoadBalancer Address",
    addrs.length ? <Mono>{addrs.join(", ")}</Mono> : <span className="dim">Pending</span>,
  );
  if (defSvcName) {
    push(
      "defaultBackend",
      "Default Backend",
      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
        <ObjectRefLink kind="Service" namespace={ns} name={defSvcName} onNavigate={onNavigate} />
        {defPortStr ? <span className="mono dim">:{defPortStr}</span> : null}
      </span>,
    );
  }
  push(
    "tls",
    "TLS Secrets",
    tlsList.length ? (
      <span style={{ display: "inline-flex", gap: 12, flexWrap: "wrap" }}>
        {tlsList.map((t, idx) => {
          const secretName = asString(t.secretName);
          const hosts = asArray(t.hosts).map((h) => asString(h));
          if (!secretName) return null;
          return (
            <ObjectRefLink
              key={`${secretName}-${idx}`}
              kind="Secret"
              namespace={ns}
              name={secretName}
              label={hosts.length ? `${secretName} (${hosts.join(", ")})` : secretName}
              onNavigate={onNavigate}
            />
          );
        })}
      </span>
    ) : (
      <span className="dim">None (HTTP only)</span>
    ),
  );
}

function buildServiceSummary({ detail, spec, ns, onCopy, push }: SummaryContext): void {
  const svcType = asString(spec.type, "ClusterIP");
  const clusterIP = asString(spec.clusterIP);
  const externalName = asString(spec.externalName);
  const dns = ns ? `${detail.name}.${ns}.svc.cluster.local` : detail.name;
  const selector = asRecord(spec.selector);
  const tone = svcType === "ExternalName" ? "lav" : clusterIP === "None" ? "neutral" : "teal";
  push("type", "Type", <Pill tone={tone}>{svcType}</Pill>);
  if (svcType === "ExternalName") {
    push("extName", "External Name (CNAME)", <Mono>{externalName || "—"}</Mono>);
  } else {
    push("ip", "Cluster IP", <Mono>{clusterIP || "None"}</Mono>);
  }
  push(
    "dns",
    "Internal DNS",
    <button type="button" className="copyable mono" onClick={() => onCopy(dns, "Service DNS")}>
      {dns}
      <CopyOutlined />
    </button>,
  );
  push(
    "selector",
    "Selector",
    Object.keys(selector).length ? (
      <Mono>{formatSelector(selector)}</Mono>
    ) : (
      <span className="dim">None</span>
    ),
  );
  if (svcType !== "ExternalName") {
    push("affinity", "Session Affinity", asString(spec.sessionAffinity, "None"));
    if (spec.internalTrafficPolicy) {
      push("itp", "Internal Traffic Policy", asString(spec.internalTrafficPolicy));
    }
    if (spec.externalTrafficPolicy) {
      push("etp", "External Traffic Policy", asString(spec.externalTrafficPolicy));
    }
  }
}

function buildNetworkPolicySummary({ spec, ns, push }: SummaryContext): void {
  const sel = formatSelector(asRecord(spec.podSelector));
  const types = asArray(spec.policyTypes).map((t) => asString(t));
  const effectiveTypes = types.length ? types : ["Ingress"];
  const ingCount = asArray(spec.ingress).length;
  const egCount = asArray(spec.egress).length;
  push(
    "selector",
    "Pod Selector",
    <Mono>{sel === "{}" ? `{} — selects ALL Pods in namespace ${ns ?? "default"}` : sel}</Mono>,
  );
  push(
    "types",
    "Policy Types",
    <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
      {effectiveTypes.map((t) => (
        <Pill
          key={t}
          tone={(t === "Ingress" && ingCount === 0) || (t === "Egress" && egCount === 0) ? "coral" : "teal"}
        >
          {t}
        </Pill>
      ))}
    </span>,
  );
  push(
    "rules",
    "Rule Summary",
    `${effectiveTypes.includes("Ingress") ? `${ingCount} ingress allow rule(s)` : "Ingress unrestricted"} · ${effectiveTypes.includes("Egress") ? `${egCount} egress allow rule(s)` : "Egress unrestricted"}`,
  );
}

export const NETWORKING_SUMMARY_BUILDERS: Record<string, SummaryBuilder> = {
  Ingress: buildIngressSummary,
  Service: buildServiceSummary,
  NetworkPolicy: buildNetworkPolicySummary,
};
