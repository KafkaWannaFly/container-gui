import { Alert, Descriptions, Empty, Progress, Tooltip } from "antd";
import { useMemo } from "react";
import { Mono, Pill } from "../../../components/ui";
import { parseKubeQuantity } from "./model";
import { asArray, asNumber, asRecord, asString, type KubeDetailTabProps } from "./types";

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

function renderPolicyCard(title: string, cfg: ParsedScalingDirection, tone: string) {
  return (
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
