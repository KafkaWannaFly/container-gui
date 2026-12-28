import type { ReactNode } from "react";
import { Mono, Pill } from "../../../../components/ui";
import { KubeObjectLink as ObjectRefLink } from "../KubeObjectLink";
import { asArray, asRecord, asString, type KubeDetailTabProps } from "../types";
import type { SummaryBuilder, SummaryContext } from "./types";

function formatCrdValue(
  key: string,
  val: unknown,
  ns: string | null,
  onNavigate: KubeDetailTabProps["onNavigateObject"],
): ReactNode | null {
  if (val == null) return null;
  if (typeof val === "boolean") return <Pill tone={val ? "teal" : "neutral"}>{String(val)}</Pill>;
  if (typeof val === "number") return <Mono>{String(val)}</Mono>;
  if (typeof val === "string") {
    if (!val) return <span className="dim">""</span>;
    if (key === "secretName" && ns) {
      return <ObjectRefLink kind="Secret" namespace={ns} name={val} onNavigate={onNavigate} />;
    }
    return <Mono>{val.length > 160 ? `${val.slice(0, 160)}…` : val}</Mono>;
  }
  if (Array.isArray(val)) {
    if (val.length === 0) return <span className="dim">[]</span>;
    if (val.every((item) => typeof item === "string" || typeof item === "number")) {
      return <Mono>{val.map(String).join(", ")}</Mono>;
    }
    return <span className="mono dim">{val.length} item(s)</span>;
  }
  const rec = asRecord(val);
  if (typeof rec.kind === "string" && typeof rec.name === "string") {
    return (
      <Mono>
        {rec.kind} / {rec.name}
      </Mono>
    );
  }
  const keys = Object.keys(rec);
  return keys.length > 0 ? (
    <span className="mono dim">{`{ ${keys.slice(0, 4).join(", ")}${keys.length > 4 ? ", …" : ""} }`}</span>
  ) : null;
}

function buildNamespaceSummary({ detail, status, onNavigate, push }: SummaryContext): void {
  const phase = asString(status.phase, "Active");
  const quotas = detail.related.quotas;
  const limitRanges = detail.related.limitRanges;
  push("phase", "Phase", <Pill tone={phase === "Active" ? "green" : "amber"}>{phase}</Pill>);
  push(
    "quotas",
    "ResourceQuotas",
    quotas.length ? (
      <span style={{ display: "inline-flex", gap: 10, flexWrap: "wrap" }}>
        {quotas.map((q) => {
          const qName = asString(asRecord(q.metadata).name);
          return qName ? (
            <ObjectRefLink
              key={qName}
              kind="ResourceQuota"
              namespace={detail.name}
              name={qName}
              onNavigate={onNavigate}
            />
          ) : null;
        })}
      </span>
    ) : (
      <span className="dim">None</span>
    ),
  );
  push(
    "limits",
    "LimitRanges",
    limitRanges.length ? (
      <span style={{ display: "inline-flex", gap: 10, flexWrap: "wrap" }}>
        {limitRanges.map((lr) => {
          const lrName = asString(asRecord(lr.metadata).name);
          return lrName ? (
            <ObjectRefLink
              key={lrName}
              kind="LimitRange"
              namespace={detail.name}
              name={lrName}
              onNavigate={onNavigate}
            />
          ) : null;
        })}
      </span>
    ) : (
      <span className="dim">None</span>
    ),
  );
}

function buildNodeSummary({ spec, status, dash, push }: SummaryContext): void {
  const addresses = asArray(status.addresses).map(asRecord);
  const internalIP = asString(addresses.find((a) => a.type === "InternalIP")?.address);
  const info = asRecord(status.nodeInfo);
  const podCIDRs = asArray(spec.podCIDRs).map((c) => asString(c));
  const podCIDR = podCIDRs.length ? podCIDRs.join(", ") : asString(spec.podCIDR);
  const taints = asArray(spec.taints).map(asRecord);
  push("ip", "Internal IP", internalIP ? <Mono>{internalIP}</Mono> : dash);
  push(
    "os",
    "OS Image",
    `${asString(info.osImage, "—")}${info.kernelVersion ? ` (kernel ${asString(info.kernelVersion)})` : ""}`,
  );
  push("runtime", "Container Runtime", <Mono>{asString(info.containerRuntimeVersion, "—")}</Mono>);
  push("kubelet", "Kubelet Version", <Mono>{asString(info.kubeletVersion, "—")}</Mono>);
  if (podCIDR) push("cidr", "Pod CIDR", <Mono>{podCIDR}</Mono>);
  push(
    "taints",
    "Taints",
    taints.length ? (
      <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
        {taints.map((t, idx) => (
          <Pill key={idx} tone="amber">
            {asString(t.key)}
            {t.value ? `=${asString(t.value)}` : ""}:{asString(t.effect)}
          </Pill>
        ))}
      </span>
    ) : (
      <span className="dim">None</span>
    ),
  );
}

export function buildDefaultSummary({ detail, spec, status, ns, onNavigate, push }: SummaryContext): void {
  push("crd", "Custom Resource", <Mono>{`${detail.apiVersion} · ${detail.kind}`}</Mono>);
  const specEntries = Object.entries(spec).slice(0, 8);
  for (const [k, v] of specEntries) {
    const rendered = formatCrdValue(k, v, ns, onNavigate);
    if (rendered != null) push(`spec-${k}`, `spec.${k}`, rendered);
  }
  if (specEntries.length === 0) {
    const statusEntries = Object.entries(status)
      .filter(([k]) => k !== "conditions")
      .slice(0, 6);
    for (const [k, v] of statusEntries) {
      const rendered = formatCrdValue(k, v, ns, onNavigate);
      if (rendered != null) push(`status-${k}`, `status.${k}`, rendered);
    }
  }
}

export const CLUSTER_SUMMARY_BUILDERS: Record<string, SummaryBuilder> = {
  Namespace: buildNamespaceSummary,
  Node: buildNodeSummary,
};
