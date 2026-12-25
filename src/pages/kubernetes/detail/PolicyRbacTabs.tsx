import { Alert, Descriptions, Empty, Progress, Table, Tooltip } from "antd";
import type { ColumnsType } from "antd/es/table";
import { type ReactNode, useMemo, useState } from "react";
import { Section, useSections } from "../../../components/Section";
import { Mono, Pill } from "../../../components/ui";
import type {
  KubeNamespaceKindCount,
  KubeRbacRule,
  KubeRbacSubject,
  KubeRelatedRoleBinding,
} from "../../../types/kubernetes";
import { KubeKindIcon } from "../KubeKindIcon";
import { kindColor, kindLabel, relativeAge } from "../model";
import {
  asArray,
  asBool,
  asNumber,
  asRecord,
  asString,
  asStringRecord,
  type KubeDetailTabProps,
} from "./types";

/* ------------------------------------------------------------------ *
 * Shared local helpers & Kubernetes quantity parser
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

const QUANTITY_MULTIPLIERS: Record<string, number> = {
  n: 1e-9,
  u: 1e-6,
  m: 1e-3,
  k: 1e3,
  M: 1e6,
  G: 1e9,
  T: 1e12,
  P: 1e15,
  E: 1e18,
  Ki: 1024,
  Mi: 1024 ** 2,
  Gi: 1024 ** 3,
  Ti: 1024 ** 4,
  Pi: 1024 ** 5,
  Ei: 1024 ** 6,
};

function parseKubeQuantity(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const match = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)\s*([a-zA-Z]*)$/.exec(trimmed);
  if (!match) return null;
  const num = Number(match[1]);
  if (!Number.isFinite(num)) return null;
  const unit = match[2];
  if (!unit) return num;
  const mult = QUANTITY_MULTIPLIERS[unit];
  return mult != null ? num * mult : null;
}

function formatBinaryBytes(bytes: number): string {
  if (bytes <= 0) return "0 B";
  const units = ["B", "KiB", "MiB", "GiB", "TiB", "PiB"];
  let value = bytes;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i += 1;
  }
  return `${value.toFixed(i === 0 ? 0 : value >= 100 ? 1 : 2)} ${units[i]}`;
}

function formatCpu(cores: number): string {
  if (cores === 0) return "0";
  if (cores < 1) return `${Math.round(cores * 1000)}m`;
  const rounded = Number(cores.toFixed(2));
  return `${rounded} core${rounded === 1 ? "" : "s"}`;
}

function utilizationColor(pct: number): string {
  if (pct >= 90) return "var(--coral)";
  if (pct >= 75) return "var(--amber)";
  return "var(--green)";
}

/* ------------------------------------------------------------------ *
 * HpaMetricsTab (HPA)
 * ------------------------------------------------------------------ */

interface ParsedHpaMetric {
  key: string;
  name: string;
  typeLabel: string;
  targetType: string;
  currentText: string;
  targetText: string;
  hasCurrent: boolean;
  pct: number | null;
  targetPct: number | null;
}

function extractHpaMetricIdentity(raw: unknown): {
  type: string;
  name: string;
  container: string;
  target: Record<string, unknown>;
  current: Record<string, unknown>;
} {
  const rec = asRecord(raw);
  const type = asString(rec.type, "Resource");
  if (type === "Resource") {
    const inner = asRecord(rec.resource);
    return {
      type,
      name: asString(inner.name, "resource"),
      container: "",
      target: asRecord(inner.target),
      current: asRecord(inner.current),
    };
  }
  if (type === "ContainerResource") {
    const inner = asRecord(rec.containerResource);
    return {
      type,
      name: asString(inner.name, "resource"),
      container: asString(inner.container),
      target: asRecord(inner.target),
      current: asRecord(inner.current),
    };
  }
  if (type === "Pods") {
    const inner = asRecord(rec.pods);
    return {
      type,
      name: asString(asRecord(inner.metric).name, "pods-metric"),
      container: "",
      target: asRecord(inner.target),
      current: asRecord(inner.current),
    };
  }
  if (type === "Object") {
    const inner = asRecord(rec.object);
    const desc = asRecord(inner.describedObject);
    const metricName = asString(asRecord(inner.metric).name, "object-metric");
    const objLabel = asString(desc.name)
      ? `${asString(desc.kind)}/${asString(desc.name)} · ${metricName}`
      : metricName;
    return {
      type,
      name: objLabel,
      container: "",
      target: asRecord(inner.target),
      current: asRecord(inner.current),
    };
  }
  const inner = asRecord(rec.external);
  return {
    type,
    name: asString(asRecord(inner.metric).name, "external-metric"),
    container: "",
    target: asRecord(inner.target),
    current: asRecord(inner.current),
  };
}

export function HpaMetricsTab({ detail }: KubeDetailTabProps) {
  const { metrics, hasCurrentMetrics } = useMemo(() => {
    const spec = asRecord(detail.object.spec);
    const status = asRecord(detail.object.status);
    const rawSpecMetrics = asArray(spec.metrics);
    const rawCurrentMetrics = asArray(status.currentMetrics);

    // autoscaling/v1 fallback when spec.metrics is omitted
    if (rawSpecMetrics.length === 0 && asNumber(spec.targetCPUUtilizationPercentage) != null) {
      const targetUtil = asNumber(spec.targetCPUUtilizationPercentage) ?? 0;
      const currentUtil = asNumber(status.currentCPUUtilizationPercentage);
      return {
        hasCurrentMetrics: currentUtil != null,
        metrics: [
          {
            key: "v1-cpu",
            name: "CPU",
            typeLabel: "Resource · Utilization",
            targetType: "Utilization",
            currentText: currentUtil != null ? `${currentUtil}%` : "—",
            targetText: `${targetUtil}%`,
            hasCurrent: currentUtil != null,
            pct: currentUtil,
            targetPct: targetUtil,
          },
        ] satisfies ParsedHpaMetric[],
      };
    }

    const parsedCurrents = rawCurrentMetrics.map(extractHpaMetricIdentity);

    const parsed: ParsedHpaMetric[] = rawSpecMetrics.map((raw, i) => {
      const specId = extractHpaMetricIdentity(raw);
      const match =
        parsedCurrents.find(
          (c) => c.type === specId.type && c.name === specId.name && c.container === specId.container,
        ) ?? (parsedCurrents[i]?.type === specId.type ? parsedCurrents[i] : undefined);

      const targetType = asString(specId.target.type, "Utilization");
      const cur = match?.current ?? {};

      let targetText = "—";
      let currentText = "—";
      let hasCurrent = false;
      let pct: number | null = null;
      let targetPct: number | null = null;

      if (targetType === "Utilization") {
        const tUtil = asNumber(specId.target.averageUtilization);
        const cUtil = asNumber(cur.averageUtilization);
        targetText = tUtil != null ? `${tUtil}%` : "—";
        currentText = cUtil != null ? `${cUtil}%` : "—";
        hasCurrent = cUtil != null;
        pct = cUtil;
        targetPct = tUtil;
      } else if (targetType === "AverageValue") {
        const tVal = asString(specId.target.averageValue);
        const cVal = asString(cur.averageValue);
        targetText = tVal || "—";
        currentText = cVal || "—";
        hasCurrent = Boolean(cVal);
        const tNum = parseKubeQuantity(tVal);
        const cNum = parseKubeQuantity(cVal);
        if (tNum != null && tNum > 0 && cNum != null) {
          pct = Math.round((cNum / tNum) * 100);
          targetPct = 100;
        }
      } else {
        const tVal = asString(specId.target.value);
        const cVal = asString(cur.value);
        targetText = tVal || "—";
        currentText = cVal || "—";
        hasCurrent = Boolean(cVal);
        const tNum = parseKubeQuantity(tVal);
        const cNum = parseKubeQuantity(cVal);
        if (tNum != null && tNum > 0 && cNum != null) {
          pct = Math.round((cNum / tNum) * 100);
          targetPct = 100;
        }
      }

      const displayName = specId.container
        ? `${specId.name.toUpperCase()} (${specId.container})`
        : specId.name.toUpperCase();

      return {
        key: `${specId.type}-${specId.name}-${specId.container}-${i}`,
        name: displayName,
        typeLabel: `${specId.type} · ${targetType}`,
        targetType,
        currentText,
        targetText,
        hasCurrent,
        pct,
        targetPct,
      };
    });

    return {
      metrics: parsed,
      hasCurrentMetrics: rawCurrentMetrics.length > 0,
    };
  }, [detail.object.spec, detail.object.status]);

  return (
    <div className="tab-stack">
      {!hasCurrentMetrics ? (
        <Alert
          type="info"
          showIcon
          title="Live metrics not available"
          description="status.currentMetrics is empty — metrics-server may not be installed in this cluster or has not yet reported samples for the target workload."
        />
      ) : null}

      <div className="card">
        <div className="card-head" style={{ marginBottom: 12 }}>
          <h3 className="section-title">Live Metrics vs Scale Targets</h3>
          <span className="dim note">Marker indicates target threshold</span>
        </div>

        {metrics.length === 0 ? (
          <Empty description="No scaling metrics defined on this HorizontalPodAutoscaler" />
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {metrics.map((m) => {
              const clamped = m.pct != null ? Math.max(0, Math.min(100, m.pct)) : 0;
              const barColor =
                m.pct == null
                  ? "var(--smoke)"
                  : m.targetPct != null && m.pct >= m.targetPct
                    ? m.pct >= 100
                      ? "var(--coral)"
                      : "var(--amber)"
                    : "var(--green)";

              return (
                <div key={m.key} className="card subtle" style={{ padding: 12 }}>
                  <div className="toolbar" style={{ marginBottom: 8 }}>
                    <span className="mono" style={{ color: "var(--paper)", fontSize: 13.5, fontWeight: 510 }}>
                      {m.name}
                    </span>
                    <Pill tone="teal">{m.typeLabel}</Pill>
                    <span className="spacer" />
                    <span className="mono" style={{ color: "var(--bone)" }}>
                      {m.currentText} <span className="dim">/ {m.targetText}</span>
                    </span>
                  </div>

                  {m.targetType === "Utilization" ? (
                    <div
                      style={{
                        width: "100%",
                        height: 6,
                        borderRadius: 99,
                        background: "var(--graphite)",
                        position: "relative",
                      }}
                    >
                      <div
                        style={{
                          width: `${clamped}%`,
                          height: "100%",
                          borderRadius: 99,
                          background: barColor,
                          transition: "width 0.25s ease",
                        }}
                      />
                      {m.targetPct != null && m.targetPct > 0 && m.targetPct < 100 ? (
                        <Tooltip title={`Target: ${m.targetPct}%`}>
                          <div
                            style={{
                              position: "absolute",
                              left: `${m.targetPct}%`,
                              top: -2,
                              bottom: -2,
                              width: 2,
                              background: "var(--paper)",
                              borderRadius: 1,
                            }}
                          />
                        </Tooltip>
                      ) : null}
                    </div>
                  ) : (
                    <Progress
                      percent={clamped}
                      size="small"
                      showInfo={false}
                      strokeColor={barColor}
                      railColor="var(--graphite)"
                    />
                  )}

                  {!m.hasCurrent ? (
                    <div className="dim" style={{ fontSize: 11.5, marginTop: 6 }}>
                      Waiting for current metric sample…
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * HpaBehaviorTab (HPA)
 * ------------------------------------------------------------------ */

interface ParsedScalingDirection {
  custom: boolean;
  windowSeconds: number;
  selectPolicy: string;
  policies: string[];
}

function parseScalingPolicy(raw: unknown, direction: "up" | "down"): ParsedScalingDirection {
  const rec = asRecord(raw);
  const hasCustom = Object.keys(rec).length > 0;
  const defaultWindow = direction === "up" ? 0 : 300;
  const windowSeconds = asNumber(rec.stabilizationWindowSeconds) ?? defaultWindow;
  const selectPolicy = asString(rec.selectPolicy, "Max");
  const rawPolicies = asArray(rec.policies);
  const sign = direction === "up" ? "+" : "-";

  const policies =
    rawPolicies.length > 0
      ? rawPolicies.map((p) => {
          const pr = asRecord(p);
          const pType = asString(pr.type, "Percent");
          const val = asNumber(pr.value) ?? 0;
          const period = asNumber(pr.periodSeconds) ?? 15;
          const unit = pType === "Percent" ? `${sign}${val}%` : `${sign}${val} pod${val === 1 ? "" : "s"}`;
          return `${pType} · ${unit} per ${period}s`;
        })
      : direction === "up"
        ? ["Percent · +100% per 15s", "Pods · +4 pods per 15s"]
        : ["Percent · -100% per 15s"];

  return { custom: hasCustom, windowSeconds, selectPolicy, policies };
}

export function HpaBehaviorTab({ detail }: KubeDetailTabProps) {
  const { hasBehavior, scaleUp, scaleDown } = useMemo(() => {
    const behavior = asRecord(asRecord(detail.object.spec).behavior);
    return {
      hasBehavior: Object.keys(behavior).length > 0,
      scaleUp: parseScalingPolicy(behavior.scaleUp, "up"),
      scaleDown: parseScalingPolicy(behavior.scaleDown, "down"),
    };
  }, [detail.object.spec]);

  const renderPolicyCard = (title: string, cfg: ParsedScalingDirection, tone: string) => (
    <div className="card subtle" style={{ padding: 12 }}>
      <div className="toolbar" style={{ marginBottom: 10 }}>
        <span style={{ color: "var(--paper)", fontWeight: 510 }}>{title}</span>
        <Pill tone={cfg.selectPolicy === "Disabled" ? "neutral" : tone}>
          selectPolicy: {cfg.selectPolicy}
        </Pill>
        <span className="spacer" />
        <Pill tone={cfg.custom ? "teal" : "neutral"}>{cfg.custom ? "Custom" : "K8s default"}</Pill>
      </div>
      <Descriptions
        column={1}
        size="small"
        bordered
        items={[
          {
            key: "window",
            label: "Stabilization Window",
            children: (
              <Mono>
                {cfg.windowSeconds}s{cfg.windowSeconds === 0 ? " (immediate)" : ""}
              </Mono>
            ),
          },
          {
            key: "select",
            label: "Select Policy",
            children: <Mono>{cfg.selectPolicy}</Mono>,
          },
          {
            key: "policies",
            label: "Rate Policies",
            children:
              cfg.selectPolicy === "Disabled" ? (
                <span className="dim">Scaling disabled in this direction</span>
              ) : (
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {cfg.policies.map((pol) => (
                    <Pill key={pol} tone="neutral">
                      <Mono>{pol}</Mono>
                    </Pill>
                  ))}
                </div>
              ),
          },
        ]}
      />
    </div>
  );

  return (
    <div className="tab-stack">
      {!hasBehavior ? (
        <Alert
          type="info"
          showIcon
          title="Using Kubernetes built-in scaling defaults"
          description="spec.behavior is omitted on this HorizontalPodAutoscaler, so Kubernetes applies its default scale-up (immediate) and scale-down (300s stabilization) policies."
        />
      ) : null}

      <div className="card">
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))",
            gap: 12,
          }}
        >
          {renderPolicyCard("Scale Up Policy", scaleUp, "green")}
          {renderPolicyCard("Scale Down Policy", scaleDown, "amber")}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * QuotasTab (ResourceQuota) & reusable card for NamespaceQuotasTab
 * ------------------------------------------------------------------ */

interface QuotaRow {
  key: string;
  resource: string;
  used: string;
  hard: string;
  pct: number | null;
}

function parseQuotaRows(obj: Record<string, unknown>): QuotaRow[] {
  const status = asRecord(obj.status);
  const spec = asRecord(obj.spec);
  const statusHard = asStringRecord(status.hard);
  const hardMap = Object.keys(statusHard).length > 0 ? statusHard : asStringRecord(spec.hard);
  const usedMap = asStringRecord(status.used);
  const keys = [...new Set([...Object.keys(hardMap), ...Object.keys(usedMap)])].sort((a, b) =>
    a.localeCompare(b),
  );

  return keys.map((resource) => {
    const used = usedMap[resource] ?? "0";
    const hard = hardMap[resource] ?? "—";
    const usedNum = parseKubeQuantity(used);
    const hardNum = parseKubeQuantity(hard);
    let pct: number | null = null;
    if (usedNum != null && hardNum != null) {
      pct = hardNum > 0 ? Math.round((usedNum / hardNum) * 100) : usedNum > 0 ? 100 : 0;
    }
    return { key: resource, resource, used, hard, pct };
  });
}

function QuotaTableCard({
  quotaObj,
  title = "Hard Limits vs Current Usage",
  extra,
}: {
  quotaObj: Record<string, unknown>;
  title?: string;
  extra?: ReactNode;
}) {
  const rows = useMemo(() => parseQuotaRows(quotaObj), [quotaObj]);

  const columns: ColumnsType<QuotaRow> = [
    {
      title: "Resource",
      dataIndex: "resource",
      render: (value: string) => (
        <span className="mono" style={{ color: "var(--paper)" }}>
          {value}
        </span>
      ),
    },
    {
      title: "Used / Hard",
      key: "ratio",
      width: 170,
      align: "right",
      render: (_, row) => (
        <Mono>
          {row.used} <span className="dim">/ {row.hard}</span>
        </Mono>
      ),
    },
    {
      title: "Utilization",
      dataIndex: "pct",
      width: 280,
      render: (pct: number | null) =>
        pct != null ? (
          <Progress
            percent={Math.min(100, pct)}
            size="small"
            strokeColor={utilizationColor(pct)}
            railColor="var(--graphite)"
            format={() => <span className="mono dim">{pct}%</span>}
          />
        ) : (
          <span className="dim">—</span>
        ),
    },
  ];

  return (
    <div className="card">
      <div className="card-head" style={{ marginBottom: 12 }}>
        <h3 className="section-title">{title}</h3>
        <span className="dim note">
          {rows.length} resource{rows.length === 1 ? "" : "s"}
        </span>
        {extra ? (
          <>
            <span className="spacer" />
            {extra}
          </>
        ) : null}
      </div>
      <Table<QuotaRow>
        size="small"
        rowKey="key"
        pagination={false}
        dataSource={rows}
        columns={columns}
        scroll={{ x: "max-content" }}
        locale={{ emptyText: <Empty description="No quota limits configured" /> }}
      />
    </div>
  );
}

export function QuotasTab({ detail }: KubeDetailTabProps) {
  return <QuotaTableCard quotaObj={detail.object} />;
}

/* ------------------------------------------------------------------ *
 * LimitRangeTab (LimitRange) & reusable card for NamespaceQuotasTab
 * ------------------------------------------------------------------ */

interface LimitRangeRow {
  key: string;
  type: string;
  resource: string;
  defaultRequest: string;
  defaultLimit: string;
  min: string;
  max: string;
  maxRatio: string;
}

function parseLimitRangeRows(obj: Record<string, unknown>): LimitRangeRow[] {
  const limits = asArray(asRecord(obj.spec).limits);
  const rows: LimitRangeRow[] = [];

  limits.forEach((rawLimit, idx) => {
    const rec = asRecord(rawLimit);
    const type = asString(rec.type, "Container");
    const defReq = asStringRecord(rec.defaultRequest);
    const defLim = asStringRecord(rec.default);
    const min = asStringRecord(rec.min);
    const max = asStringRecord(rec.max);
    const maxRatio = asStringRecord(rec.maxLimitRequestRatio);

    const resources = [
      ...new Set([
        ...Object.keys(defReq),
        ...Object.keys(defLim),
        ...Object.keys(min),
        ...Object.keys(max),
        ...Object.keys(maxRatio),
      ]),
    ].sort((a, b) => a.localeCompare(b));

    for (const resource of resources) {
      rows.push({
        key: `${idx}:${type}:${resource}`,
        type,
        resource,
        defaultRequest: defReq[resource] ?? "",
        defaultLimit: defLim[resource] ?? "",
        min: min[resource] ?? "",
        max: max[resource] ?? "",
        maxRatio: maxRatio[resource] ?? "",
      });
    }
  });

  return rows;
}

function LimitRangeTableCard({
  limitRangeObj,
  title = "Admission Defaults & Bounds",
  extra,
}: {
  limitRangeObj: Record<string, unknown>;
  title?: string;
  extra?: ReactNode;
}) {
  const rows = useMemo(() => parseLimitRangeRows(limitRangeObj), [limitRangeObj]);

  const columns: ColumnsType<LimitRangeRow> = [
    {
      title: "Type",
      dataIndex: "type",
      width: 140,
      render: (value: string) => <Pill tone="violet">{value}</Pill>,
    },
    {
      title: "Resource",
      dataIndex: "resource",
      render: (value: string) => (
        <span className="mono" style={{ color: "var(--paper)" }}>
          {value}
        </span>
      ),
    },
    {
      title: "Default Request",
      dataIndex: "defaultRequest",
      render: (value: string) => (value ? <Mono>{value}</Mono> : <span className="dim">—</span>),
    },
    {
      title: "Default Limit",
      dataIndex: "defaultLimit",
      render: (value: string) => (value ? <Mono>{value}</Mono> : <span className="dim">—</span>),
    },
    {
      title: "Min",
      dataIndex: "min",
      render: (value: string) =>
        value ? <span className="mono dim">{value}</span> : <span className="dim">—</span>,
    },
    {
      title: "Max",
      dataIndex: "max",
      render: (value: string) =>
        value ? <span className="mono dim">{value}</span> : <span className="dim">—</span>,
    },
    {
      title: "Max Ratio",
      dataIndex: "maxRatio",
      render: (value: string) =>
        value ? <span className="mono dim">{value}</span> : <span className="dim">—</span>,
    },
  ];

  return (
    <div className="card">
      <div className="card-head" style={{ marginBottom: 12 }}>
        <h3 className="section-title">{title}</h3>
        <span className="dim note">
          {rows.length} rule{rows.length === 1 ? "" : "s"}
        </span>
        {extra ? (
          <>
            <span className="spacer" />
            {extra}
          </>
        ) : null}
      </div>
      <Table<LimitRangeRow>
        size="small"
        rowKey="key"
        pagination={false}
        dataSource={rows}
        columns={columns}
        scroll={{ x: "max-content" }}
        locale={{ emptyText: <Empty description="No LimitRange bounds configured" /> }}
      />
    </div>
  );
}

export function LimitRangeTab({ detail }: KubeDetailTabProps) {
  return <LimitRangeTableCard limitRangeObj={detail.object} />;
}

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

/* ------------------------------------------------------------------ *
 * NamespaceResourcesTab (Namespace)
 * ------------------------------------------------------------------ */

export function NamespaceResourcesTab({ detail, onNavigateObject }: KubeDetailTabProps) {
  const inventory = detail.related.namespaceInventory;
  const totalObjects = inventory.reduce((sum, row) => sum + row.count, 0);

  const columns: ColumnsType<KubeNamespaceKindCount> = [
    {
      title: "Kind",
      dataIndex: "kind",
      width: 220,
      render: (kind: string) => (
        <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
          <KubeKindIcon kind={kind} size={14} color={kindColor(kind)} />
          <span style={{ color: "var(--paper)" }}>{kindLabel(kind)}</span>
        </span>
      ),
    },
    {
      title: "Count",
      dataIndex: "count",
      width: 90,
      align: "right",
      render: (count: number) => <Mono>{count}</Mono>,
    },
    {
      title: "Objects",
      dataIndex: "sampleNames",
      render: (samples: string[], row) =>
        samples.length > 0 ? (
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            {samples.map((name) => (
              <ObjectLink
                key={name}
                kind={row.kind}
                namespace={detail.name}
                name={name}
                onNavigate={onNavigateObject}
              />
            ))}
            {row.count > samples.length ? (
              <span className="dim note">+{row.count - samples.length} more</span>
            ) : null}
          </div>
        ) : (
          <span className="dim">—</span>
        ),
    },
  ];

  return (
    <div className="card">
      <div className="card-head" style={{ marginBottom: 12 }}>
        <h3 className="section-title">Namespace Resource Inventory</h3>
        <span className="dim note">
          {totalObjects} object{totalObjects === 1 ? "" : "s"} across {inventory.length} kind
          {inventory.length === 1 ? "" : "s"}
        </span>
      </div>
      <Table<KubeNamespaceKindCount>
        size="small"
        rowKey="kind"
        pagination={false}
        dataSource={inventory}
        columns={columns}
        scroll={{ x: "max-content" }}
        locale={{ emptyText: <Empty description="No resources found in this Namespace" /> }}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * NamespaceQuotasTab (Namespace)
 * ------------------------------------------------------------------ */

export function NamespaceQuotasTab({ detail, onNavigateObject }: KubeDetailTabProps) {
  const quotas = detail.related.quotas;
  const limitRanges = detail.related.limitRanges;

  if (quotas.length === 0 && limitRanges.length === 0) {
    return (
      <div className="card">
        <Empty description="No ResourceQuotas or LimitRanges configured in this Namespace" />
      </div>
    );
  }

  return (
    <div className="tab-stack">
      {quotas.length > 0 ? (
        quotas.map((rawQuota, idx) => {
          const meta = asRecord(rawQuota.metadata);
          const name = asString(meta.name, `quota-${idx + 1}`);
          const ns = asString(meta.namespace, detail.name);
          return (
            <QuotaTableCard
              key={`rq-${name}-${idx}`}
              quotaObj={rawQuota}
              title={`ResourceQuota · ${name}`}
              extra={
                <ObjectLink
                  kind="ResourceQuota"
                  namespace={ns}
                  name={name}
                  label={name}
                  onNavigate={onNavigateObject}
                />
              }
            />
          );
        })
      ) : (
        <div className="card">
          <span className="dim">
            No ResourceQuotas configured in namespace <Mono>{detail.name}</Mono>.
          </span>
        </div>
      )}

      {limitRanges.length > 0 ? (
        limitRanges.map((rawLr, idx) => {
          const meta = asRecord(rawLr.metadata);
          const name = asString(meta.name, `limit-range-${idx + 1}`);
          const ns = asString(meta.namespace, detail.name);
          return (
            <LimitRangeTableCard
              key={`lr-${name}-${idx}`}
              limitRangeObj={rawLr}
              title={`LimitRange · ${name}`}
              extra={
                <ObjectLink
                  kind="LimitRange"
                  namespace={ns}
                  name={name}
                  label={name}
                  onNavigate={onNavigateObject}
                />
              }
            />
          );
        })
      ) : (
        <div className="card">
          <span className="dim">
            No LimitRanges configured in namespace <Mono>{detail.name}</Mono>.
          </span>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * NodeCapacityTab (Node)
 * ------------------------------------------------------------------ */

const NODE_SECTIONS = ["node-capacity", "node-taints"] as const;

const RESOURCE_ORDER = ["cpu", "memory", "pods", "ephemeral-storage"];

const RESOURCE_LABELS: Record<string, string> = {
  cpu: "CPU",
  memory: "Memory",
  pods: "Pods",
  "ephemeral-storage": "Ephemeral Storage",
};

interface NodeCapacityRow {
  key: string;
  label: string;
  allocatedText: string;
  allocatableText: string;
  capacityText: string;
  rawAllocatable: string;
  rawCapacity: string;
  pct: number | null;
  pctLabel: string;
  barColor: string;
}

interface NodeTaintRow {
  key: string;
  taintKey: string;
  value: string;
  effect: string;
  timeAdded: string | null;
}

function formatNodeQuantity(resource: string, raw: string): string {
  if (!raw) return "—";
  const val = parseKubeQuantity(raw);
  if (val == null) return raw;
  if (resource === "cpu") return formatCpu(val);
  if (resource === "memory" || resource === "ephemeral-storage" || resource.startsWith("hugepages-")) {
    return formatBinaryBytes(val);
  }
  return raw;
}

function taintEffectTone(effect: string): string {
  if (effect === "NoExecute") return "coral";
  if (effect === "NoSchedule") return "amber";
  if (effect === "PreferNoSchedule") return "teal";
  return "neutral";
}

export function NodeCapacityTab({ detail }: KubeDetailTabProps) {
  const { section } = useSections("k8s.node.capacity", NODE_SECTIONS);

  const { capacityRows, taints, unschedulable, activePodCount } = useMemo(() => {
    const status = asRecord(detail.object.status);
    const spec = asRecord(detail.object.spec);
    const capMap = asStringRecord(status.capacity);
    const allocMap = asStringRecord(status.allocatable);

    const activePods = detail.related.pods.filter(
      (p) => p.state !== "Succeeded" && p.state !== "Failed",
    ).length;

    const allResources = [...new Set([...Object.keys(capMap), ...Object.keys(allocMap)])].sort((a, b) => {
      const ai = RESOURCE_ORDER.indexOf(a);
      const bi = RESOURCE_ORDER.indexOf(b);
      if (ai !== -1 || bi !== -1) {
        return (ai === -1 ? RESOURCE_ORDER.length : ai) - (bi === -1 ? RESOURCE_ORDER.length : bi);
      }
      return a.localeCompare(b);
    });

    const rows: NodeCapacityRow[] = allResources.map((resource) => {
      const rawAlloc = allocMap[resource] ?? "";
      const rawCap = capMap[resource] ?? "";
      const allocNum = parseKubeQuantity(rawAlloc);
      const capNum = parseKubeQuantity(rawCap);

      let allocatedText = "—";
      let pct: number | null = null;
      let pctLabel = "";
      let barColor = "var(--teal)";

      if (resource === "pods") {
        allocatedText = `${activePods} scheduled`;
        if (allocNum != null && allocNum > 0) {
          pct = Math.round((activePods / allocNum) * 100);
          pctLabel = `${pct}%`;
          barColor = utilizationColor(pct);
        }
      } else if (allocNum != null && capNum != null && capNum > 0) {
        const reserved = Math.max(0, capNum - allocNum);
        if (reserved > 0) {
          allocatedText =
            resource === "cpu"
              ? `${formatCpu(reserved)} reserved`
              : resource === "memory" || resource === "ephemeral-storage" || resource.startsWith("hugepages-")
                ? `${formatBinaryBytes(reserved)} reserved`
                : `${reserved} reserved`;
        } else {
          allocatedText = "0 reserved";
        }
        pct = Math.min(100, Math.round((allocNum / capNum) * 100));
        pctLabel = `${pct}% alloc`;
        barColor = "var(--teal)";
      }

      return {
        key: resource,
        label: RESOURCE_LABELS[resource] ?? resource,
        allocatedText,
        allocatableText: formatNodeQuantity(resource, rawAlloc),
        capacityText: formatNodeQuantity(resource, rawCap),
        rawAllocatable: rawAlloc,
        rawCapacity: rawCap,
        pct,
        pctLabel,
        barColor,
      };
    });

    const parsedTaints: NodeTaintRow[] = asArray(spec.taints).map((raw, i) => {
      const t = asRecord(raw);
      return {
        key: `${asString(t.key)}-${asString(t.effect)}-${i}`,
        taintKey: asString(t.key),
        value: asString(t.value),
        effect: asString(t.effect),
        timeAdded: t.timeAdded ? asString(t.timeAdded) : null,
      };
    });

    return {
      capacityRows: rows,
      taints: parsedTaints,
      unschedulable: asBool(spec.unschedulable) === true,
      activePodCount: activePods,
    };
  }, [detail.object.spec, detail.object.status, detail.related.pods]);

  const capColumns: ColumnsType<NodeCapacityRow> = [
    {
      title: "Resource",
      dataIndex: "label",
      render: (value: string) => <span style={{ color: "var(--paper)", fontWeight: 510 }}>{value}</span>,
    },
    {
      title: "Scheduled / Reserved",
      dataIndex: "allocatedText",
      align: "right",
      render: (value: string) => <span className="mono muted">{value}</span>,
    },
    {
      title: "Allocatable",
      dataIndex: "allocatableText",
      align: "right",
      render: (value: string, row) => (
        <Tooltip title={row.rawAllocatable || undefined}>
          <span>
            <Mono>{value}</Mono>
          </span>
        </Tooltip>
      ),
    },
    {
      title: "Capacity",
      dataIndex: "capacityText",
      align: "right",
      render: (value: string, row) => (
        <Tooltip title={row.rawCapacity || undefined}>
          <span className="mono dim">{value}</span>
        </Tooltip>
      ),
    },
    {
      title: "Utilization / Allocatable",
      dataIndex: "pct",
      width: 230,
      render: (pct: number | null, row) =>
        pct != null ? (
          <Progress
            percent={Math.min(100, pct)}
            size="small"
            strokeColor={row.barColor}
            railColor="var(--graphite)"
            format={() => <span className="mono dim">{row.pctLabel}</span>}
          />
        ) : (
          <span className="dim">—</span>
        ),
    },
  ];

  const taintColumns: ColumnsType<NodeTaintRow> = [
    {
      title: "Key",
      dataIndex: "taintKey",
      render: (value: string) => (
        <span className="mono" style={{ color: "var(--paper)" }}>
          {value}
        </span>
      ),
    },
    {
      title: "Value",
      dataIndex: "value",
      render: (value: string) => (value ? <Mono>{value}</Mono> : <span className="dim">—</span>),
    },
    {
      title: "Effect",
      dataIndex: "effect",
      width: 170,
      render: (value: string) => <Pill tone={taintEffectTone(value)}>{value || "—"}</Pill>,
    },
    {
      title: "Added",
      dataIndex: "timeAdded",
      width: 110,
      render: (value: string | null) =>
        value ? <span className="mono dim">{relativeAge(value)} ago</span> : <span className="dim">—</span>,
    },
  ];

  return (
    <div className="tab-stack">
      <Section
        id="node-capacity"
        title="Capacity & Allocatable"
        {...section}
        extra={
          <span className="dim note">
            {activePodCount} active pod{activePodCount === 1 ? "" : "s"} on this node
          </span>
        }
      >
        <Table<NodeCapacityRow>
          size="small"
          rowKey="key"
          pagination={false}
          dataSource={capacityRows}
          columns={capColumns}
          scroll={{ x: "max-content" }}
          locale={{ emptyText: <Empty description="No capacity or allocatable stats reported" /> }}
        />
      </Section>

      <Section
        id="node-taints"
        title="Node Taints"
        {...section}
        extra={
          <>
            <span className="dim note">
              {taints.length} taint{taints.length === 1 ? "" : "s"}
            </span>
            {unschedulable ? <Pill tone="amber">Unschedulable (Cordoned)</Pill> : null}
          </>
        }
      >
        <Table<NodeTaintRow>
          size="small"
          rowKey="key"
          pagination={false}
          dataSource={taints}
          columns={taintColumns}
          scroll={{ x: "max-content" }}
          locale={{ emptyText: <Empty description="No taints configured on this Node" /> }}
        />
      </Section>
    </div>
  );
}
