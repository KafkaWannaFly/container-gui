import { relativeAge } from "../../model";
import { formatSelector, quotaUsagePct } from "../formatting";
import { asArray, asNumber, asRecord, asString, asStringRecord } from "../types";
import type { HeaderStat, StatsBuilder, StatsContext } from "./types";

function buildHpaStats({ spec, status }: StatsContext): HeaderStat[] {
  const minReplicas = asNumber(spec.minReplicas) ?? 1;
  const maxReplicas = asNumber(spec.maxReplicas) ?? 1;
  const current = asNumber(status.currentReplicas) ?? 0;
  const desired = asNumber(status.desiredReplicas) ?? 0;
  const target = asRecord(spec.scaleTargetRef);
  const lastScale = asString(status.lastScaleTime) || null;
  const specMetrics = asArray(spec.metrics).map(asRecord);
  const curMetrics = asArray(status.currentMetrics).map(asRecord);

  const stats: HeaderStat[] = [
    {
      k: "Replicas",
      v: String(current),
      small: `range: ${minReplicas} – ${maxReplicas}`,
      tip: "Current replica count and min/max bounds.",
    },
    {
      k: "Desired",
      v: String(desired),
      small: target.name ? `target: ${asString(target.kind)}/${asString(target.name)}` : undefined,
      tip: "Replica count calculated by the autoscaler.",
    },
  ];

  for (let i = 0; i < Math.min(specMetrics.length, 2); i++) {
    const sm = specMetrics[i];
    if (!sm) continue;
    const res = asRecord(sm.resource);
    const name = asString(res.name || sm.type, `Metric ${i + 1}`);
    const targetObj = asRecord(res.target);
    const targetStr =
      targetObj.averageUtilization != null
        ? `${asString(targetObj.averageUtilization)}%`
        : asString(targetObj.averageValue || targetObj.value, "—");
    const cm = curMetrics[i] ? asRecord(asRecord(curMetrics[i]).resource) : {};
    const curObj = asRecord(cm.current);
    const curStr =
      curObj.averageUtilization != null
        ? `${asString(curObj.averageUtilization)}%`
        : asString(curObj.averageValue || curObj.value, "—");
    stats.push({
      k: `${name.toUpperCase()} Metric`,
      v: `${curStr} / ${targetStr}`,
      small: asString(targetObj.type, asString(sm.type)),
      color: curStr !== "—" ? "var(--green)" : undefined,
      tip: `Current versus target value for ${name}.`,
    });
  }

  stats.push({
    k: "Last Scale",
    v: lastScale ? `${relativeAge(lastScale)} ago` : "never",
    small: `${specMetrics.length} metric rule(s)`,
    tip: "Time since the last autoscaling adjustment.",
  });
  return stats;
}

function buildPdbStats({ detail, spec, status }: StatsContext): HeaderStat[] {
  const minAvail = spec.minAvailable;
  const maxUnavail = spec.maxUnavailable;
  const current = asNumber(status.currentHealthy) ?? 0;
  const desired = asNumber(status.desiredHealthy) ?? 0;
  const expected = asNumber(status.expectedPods) ?? 0;
  const allowed = asNumber(status.disruptionsAllowed) ?? 0;
  return [
    {
      k: minAvail != null ? "Min Available" : "Max Unavailable",
      v: minAvail != null ? asString(minAvail) : maxUnavail != null ? asString(maxUnavail) : "—",
      small: "budget rule",
      tip: "Configured disruption budget threshold.",
    },
    {
      k: "Current Healthy",
      v: `${current} / ${expected}`,
      small: `desired healthy ≥ ${desired}`,
      color: current >= desired ? "var(--green)" : "var(--amber)",
      tip: "Healthy Pods out of expected matched Pods.",
    },
    {
      k: "Allowed Disruptions",
      v: String(allowed),
      small: allowed > 0 ? "drain safe" : "evictions blocked",
      color: allowed > 0 ? "var(--green)" : "var(--amber)",
      tip: "Voluntary evictions currently permitted by this PDB.",
    },
    {
      k: "Selector",
      v: formatSelector(asRecord(spec.selector)),
      small: `${detail.related.pods.length} pod(s) matched`,
      tip: "Label selector choosing protected Pods.",
    },
  ];
}

function buildResourceQuotaStats({ spec, status, createdAt }: StatsContext): HeaderStat[] {
  const hard = asStringRecord(status.hard ?? spec.hard);
  const used = asStringRecord(status.used);
  const entries = Object.entries(hard).slice(0, 5);
  if (entries.length === 0) {
    return [
      { k: "Tracked Resources", v: "0", small: "no hard limits" },
      { k: "Age", v: relativeAge(createdAt) },
    ];
  }
  return entries.map(([resource, hardVal]) => {
    const usedVal = used[resource] ?? "0";
    const pct = quotaUsagePct(usedVal, hardVal);
    const label = resource
      .replace(/^count\//, "")
      .replace("persistentvolumeclaims", "PVCs")
      .replace(/^requests\./, "Req ");
    return {
      k: label,
      v: `${usedVal} / ${hardVal}`,
      small: pct != null ? `${pct}% used` : undefined,
      color:
        pct != null && pct >= 90 ? "var(--coral)" : pct != null && pct >= 75 ? "var(--amber)" : undefined,
      tip: `Quota usage for ${resource}.`,
    };
  });
}

function buildLimitRangeStats({ spec }: StatsContext): HeaderStat[] {
  const limits = asArray(spec.limits).map(asRecord);
  const types = [...new Set(limits.map((l) => asString(l.type, "Container")))];
  const containerLimit = limits.find((l) => asString(l.type) === "Container") ?? limits[0] ?? {};
  const defReq = asStringRecord(containerLimit.defaultRequest);
  const defLim = asStringRecord(containerLimit.default);
  const min = asStringRecord(containerLimit.min);
  const max = asStringRecord(containerLimit.max);
  return [
    {
      k: "Scope Type",
      v: types.join(", ") || "—",
      small: `${limits.length} limit rule${limits.length === 1 ? "" : "s"}`,
      tip: "Object types constrained by this LimitRange.",
    },
    {
      k: "Default CPU",
      v: defReq.cpu || defLim.cpu ? `${defReq.cpu || "—"} / ${defLim.cpu || "—"}` : "—",
      small: "req / limit",
      tip: "Default CPU request and limit injected at admission.",
    },
    {
      k: "Default Mem",
      v: defReq.memory || defLim.memory ? `${defReq.memory || "—"} / ${defLim.memory || "—"}` : "—",
      small: "req / limit",
      tip: "Default memory request and limit injected at admission.",
    },
    {
      k: "Bounds",
      v: max.cpu || max.memory ? `${max.cpu || "—"} · ${max.memory || "—"}` : "—",
      small: min.cpu || min.memory ? `min ${min.cpu || "—"} · ${min.memory || "—"}` : "max cpu · mem",
      tip: "Minimum and maximum permitted resource bounds.",
    },
  ];
}

export const POLICY_STATS_BUILDERS: Record<string, StatsBuilder> = {
  HPA: buildHpaStats,
  PDB: buildPdbStats,
  ResourceQuota: buildResourceQuotaStats,
  LimitRange: buildLimitRangeStats,
};
