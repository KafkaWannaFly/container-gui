import { Mono, Pill } from "../../../../components/ui";
import { localTime } from "../../../../lib/format";
import { relativeAge } from "../../model";
import { KubeObjectLink as ObjectRefLink } from "../KubeObjectLink";
import { formatSelector } from "../model";
import { asArray, asNumber, asRecord, asString } from "../types";
import type { SummaryBuilder, SummaryContext } from "./types";

function buildHpaSummary({ spec, status, ns, dash, onNavigate, push }: SummaryContext): void {
  const target = asRecord(spec.scaleTargetRef);
  const targetKind = asString(target.kind);
  const targetName = asString(target.name);
  const targetApi = asString(target.apiVersion);
  const min = asNumber(spec.minReplicas) ?? 1;
  const max = asNumber(spec.maxReplicas) ?? 1;
  const cur = asNumber(status.currentReplicas) ?? 0;
  const des = asNumber(status.desiredReplicas) ?? 0;
  const lastScale = asString(status.lastScaleTime) || null;
  push(
    "target",
    "Scale Target Ref",
    targetKind && targetName ? (
      <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <ObjectRefLink
          kind={targetKind}
          namespace={ns}
          name={targetName}
          label={`${targetKind} / ${targetName}`}
          onNavigate={onNavigate}
        />
        {targetApi ? <span className="mono dim">({targetApi})</span> : null}
      </span>
    ) : (
      dash
    ),
  );
  push("bounds", "Min / Max Replicas", `${min} – ${max} (current: ${cur} · desired: ${des})`);
  push(
    "lastScale",
    "Last Scale Time",
    lastScale ? (
      <Mono>
        {localTime(lastScale)} ({relativeAge(lastScale)} ago)
      </Mono>
    ) : (
      <span className="dim">Never scaled</span>
    ),
  );
}

function buildPdbSummary({ spec, status, push }: SummaryContext): void {
  const allowed = asNumber(status.disruptionsAllowed) ?? 0;
  const current = asNumber(status.currentHealthy) ?? 0;
  const desired = asNumber(status.desiredHealthy) ?? 0;
  const expected = asNumber(status.expectedPods) ?? 0;
  if (spec.minAvailable != null) push("min", "Min Available", <Mono>{asString(spec.minAvailable)}</Mono>);
  if (spec.maxUnavailable != null) {
    push("max", "Max Unavailable", <Mono>{asString(spec.maxUnavailable)}</Mono>);
  }
  push("healthy", "Current / Desired Healthy", `${current} / ${desired} (expected pods: ${expected})`);
  push(
    "allowed",
    "Disruptions Allowed",
    <Pill tone={allowed > 0 ? "green" : "amber"}>{allowed} allowed</Pill>,
  );
  push(
    "evict",
    "Unhealthy Pod Eviction",
    asString(spec.unhealthyPodEvictionPolicy, "IfHealthyBudget (default)"),
  );
  push("selector", "Selector", <Mono>{formatSelector(asRecord(spec.selector))}</Mono>);
}

function buildResourceQuotaSummary({ spec, status, ns, onNavigate, push }: SummaryContext): void {
  const scopes = asArray(spec.scopes).map((s) => asString(s));
  const hard = asRecord(status.hard ?? spec.hard);
  if (ns) {
    push(
      "ns",
      "Namespace",
      <ObjectRefLink kind="Namespace" namespace={null} name={ns} onNavigate={onNavigate} />,
    );
  }
  push(
    "scopes",
    "Scopes",
    scopes.length ? <Mono>{scopes.join(", ")}</Mono> : "All objects in namespace (no scope filter)",
  );
  push("tracked", "Tracked Resources", `${Object.keys(hard).length} resource quota(s)`);
}

function buildLimitRangeSummary({ spec, ns, onNavigate, push }: SummaryContext): void {
  const limits = asArray(spec.limits).map(asRecord);
  const types = [...new Set(limits.map((l) => asString(l.type, "Container")))];
  if (ns) {
    push(
      "ns",
      "Namespace",
      <ObjectRefLink kind="Namespace" namespace={null} name={ns} onNavigate={onNavigate} />,
    );
  }
  push(
    "types",
    "Applies To",
    <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
      {types.map((t) => (
        <Pill key={t} tone="violet">
          {t}
        </Pill>
      ))}
    </span>,
  );
  push(
    "behavior",
    "Behavior",
    "Automatically injects default resource requests/limits and enforces min/max bounds at admission time.",
  );
}

export const POLICY_SUMMARY_BUILDERS: Record<string, SummaryBuilder> = {
  HPA: buildHpaSummary,
  PDB: buildPdbSummary,
  ResourceQuota: buildResourceQuotaSummary,
  LimitRange: buildLimitRangeSummary,
};
