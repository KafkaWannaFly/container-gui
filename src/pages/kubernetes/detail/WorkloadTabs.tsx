import { App, Button, Descriptions, type DescriptionsProps, Empty, Table } from "antd";
import { type ReactNode, useMemo } from "react";
import { HistoryOutlined, PlayCircleOutlined, SearchOutlined } from "../../../components/icons";
import { CollapseAllButton, Section, useSections } from "../../../components/Section";
import { Mono, Pill, SearchInput, StateDot, useSearch } from "../../../components/ui";
import { compactDuration, localTime, shellJoin } from "../../../lib/format";
import type {
  KubeRelatedJob,
  KubeRelatedNode,
  KubeRelatedPvc,
  KubeRelatedReplicaSet,
} from "../../../types/kubernetes";
import { KubeKindIcon } from "../KubeKindIcon";
import { kindColor, relativeAge, stateColor } from "../model";
import {
  asArray,
  asBool,
  asNumber,
  asRecord,
  asString,
  asStringRecord,
  type KubeDetailTabProps,
} from "./types";

function stateTone(state: string | null | undefined): string {
  switch (state) {
    case "Running":
    case "Healthy":
    case "Ready":
    case "Active":
    case "Bound":
    case "Available":
      return "green";
    case "Succeeded":
    case "Complete":
    case "Completed":
      return "teal";
    case "Pending":
    case "Degraded":
    case "Progressing":
    case "Waiting":
    case "Released":
    case "SchedulingDisabled":
      return "amber";
    case "Failed":
    case "Terminated":
    case "Lost":
    case "NotReady":
    case "CrashLoopBackOff":
    case "Error":
    case "OOMKilled":
    case "ImagePullBackOff":
    case "ErrImagePull":
      return "coral";
    default:
      return "neutral";
  }
}

function LimePill({ children }: { children: ReactNode }) {
  return (
    <span
      style={{
        display: "inline-block",
        padding: "0 6px",
        borderRadius: 4,
        fontSize: 12,
        lineHeight: "18px",
        background: "color-mix(in srgb, var(--lime) 14%, transparent)",
        color: "var(--lime)",
      }}
    >
      {children}
    </span>
  );
}

function ObjectLink({
  kind,
  name,
  label,
  onClick,
}: {
  kind: string;
  name: string;
  label?: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="row-link"
      onClick={onClick}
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
    >
      <KubeKindIcon kind={kind} size={13} color={kindColor(kind)} />
      <span className="mono">{label ?? name}</span>
    </button>
  );
}

/* ============================================================================
 * 1. RolloutTab (Deployment)
 * ========================================================================== */

export function RolloutTab({ detail, onNavigateObject, onAction, actionPending }: KubeDetailTabProps) {
  const { modal } = App.useApp();
  const spec = asRecord(detail.object.spec);
  const historyLimit = asNumber(spec.revisionHistoryLimit) ?? 10;

  const revisions = useMemo(
    () => [...detail.related.replicaSets].sort((a, b) => b.revision - a.revision),
    [detail.related.replicaSets],
  );

  const confirmRollback = (rs: KubeRelatedReplicaSet) => {
    modal.confirm({
      title: `Rollback ${detail.name} to revision #${rs.revision}?`,
      centered: true,
      okText: "Rollback",
      content: (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span>
            This updates Deployment <Mono>{detail.name}</Mono> to match ReplicaSet <Mono>{rs.name}</Mono> and
            starts a rolling update.
          </span>
          {rs.images.length ? (
            <span className="dim" style={{ fontSize: 12 }}>
              Images: <Mono>{rs.images.join(", ")}</Mono>
            </span>
          ) : null}
        </div>
      ),
      onOk: () => onAction({ kind: "rollback", revision: rs.revision }),
    });
  };

  return (
    <div className="card">
      <div className="card-head" style={{ marginBottom: 12, flexWrap: "wrap" }}>
        <h3 className="section-title">Revision History (Owned ReplicaSets)</h3>
        <span className="note dim">
          {revisions.length} revision{revisions.length === 1 ? "" : "s"} · revisionHistoryLimit:{" "}
          {historyLimit}
        </span>
      </div>

      {revisions.length ? (
        <Table<KubeRelatedReplicaSet>
          size="small"
          rowKey="name"
          pagination={false}
          dataSource={revisions}
          scroll={{ x: "max-content" }}
          columns={[
            {
              title: "Revision",
              dataIndex: "revision",
              width: 132,
              render: (rev: number, row) => (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <span className="mono" style={{ color: "var(--paper)" }}>
                    #{rev}
                  </span>
                  {row.current ? <LimePill>current</LimePill> : null}
                </span>
              ),
            },
            {
              title: "ReplicaSet",
              dataIndex: "name",
              width: 240,
              render: (name: string) => (
                <ObjectLink
                  kind="ReplicaSet"
                  name={name}
                  onClick={() => onNavigateObject("ReplicaSet", detail.namespace, name)}
                />
              ),
            },
            {
              title: "Replicas",
              key: "replicas",
              width: 96,
              render: (_, row) => {
                const style =
                  row.desired === 0
                    ? { color: "var(--ash)" }
                    : row.ready < row.desired
                      ? { color: "var(--amber)" }
                      : { color: "var(--green)" };
                return (
                  <span className="mono" style={style}>
                    {row.ready}/{row.desired}
                  </span>
                );
              },
            },
            {
              title: "Images & Change Cause",
              key: "images",
              render: (_, row) => (
                <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  {row.images.length ? (
                    row.images.map((img, i) => (
                      <span key={`${img}-${i}`} className="mono" style={{ fontSize: 12 }}>
                        {img}
                      </span>
                    ))
                  ) : (
                    <span className="dim">—</span>
                  )}
                  {row.changeCause ? (
                    <span className="dim" style={{ fontSize: 12 }}>
                      {row.changeCause}
                    </span>
                  ) : null}
                </div>
              ),
            },
            {
              title: "Age",
              dataIndex: "createdAt",
              width: 86,
              render: (createdAt: string | null) => (
                <span className="mono dim">{relativeAge(createdAt)}</span>
              ),
            },
            {
              title: "",
              key: "action",
              width: 112,
              align: "right",
              render: (_, row) =>
                row.current ? (
                  <span className="dim" style={{ fontSize: 12 }}>
                    Active
                  </span>
                ) : (
                  <Button
                    size="small"
                    icon={<HistoryOutlined />}
                    disabled={actionPending}
                    onClick={() => confirmRollback(row)}
                  >
                    Rollback
                  </Button>
                ),
            },
          ]}
        />
      ) : (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description="No owned ReplicaSets found for this Deployment."
        />
      )}
    </div>
  );
}

/* ============================================================================
 * 2. TemplateTab (Deployment, StatefulSet, DaemonSet, ReplicaSet, Job, CronJob)
 * ========================================================================== */

function formatProbeBrief(probe: Record<string, unknown>): string {
  let handler = "custom";
  if ("httpGet" in probe && probe.httpGet) {
    const http = asRecord(probe.httpGet);
    handler = `HTTP GET :${asString(http.port)}${asString(http.path) || "/"}`;
  } else if ("tcpSocket" in probe && probe.tcpSocket) {
    const tcp = asRecord(probe.tcpSocket);
    handler = `TCP :${asString(tcp.port)}`;
  } else if ("exec" in probe && probe.exec) {
    const cmd = asArray(asRecord(probe.exec).command).map((v) => asString(v));
    handler = `EXEC ${shellJoin(cmd)}`;
  } else if ("grpc" in probe && probe.grpc) {
    const grpc = asRecord(probe.grpc);
    const service = asString(grpc.service);
    handler = `gRPC :${asString(grpc.port)}${service ? `/${service}` : ""}`;
  }
  const period = asNumber(probe.periodSeconds) ?? 10;
  const timeout = asNumber(probe.timeoutSeconds) ?? 1;
  const failure = asNumber(probe.failureThreshold) ?? 3;
  return `${handler} (${period}s / ${timeout}s / fail ${failure})`;
}

function formatToleration(raw: Record<string, unknown>): string {
  const key = asString(raw.key) || "*";
  const op = asString(raw.operator) || "Equal";
  const value = asString(raw.value);
  const effect = asString(raw.effect) || "AllEffects";
  const seconds = asNumber(raw.tolerationSeconds);
  const expr = op === "Exists" ? `${key}:Exists` : `${key}=${value}`;
  return `${expr} (${effect}${seconds !== null ? `, ${seconds}s` : ""})`;
}

function formatResourcesPair(resources: Record<string, unknown>): string {
  const fmt = (map: Record<string, string>) => {
    const entries = Object.entries(map);
    return entries.length ? entries.map(([k, v]) => `${k}: ${v}`).join(", ") : "none";
  };
  return `Req: ${fmt(asStringRecord(resources.requests))} · Lim: ${fmt(asStringRecord(resources.limits))}`;
}

export function TemplateTab({ detail, onNavigateObject }: KubeDetailTabProps) {
  const spec = useMemo(() => asRecord(detail.object.spec), [detail.object]);
  const isCronJob = detail.kind === "CronJob";

  const { jobSpec, template } = useMemo(() => {
    if (isCronJob) {
      const jtSpec = asRecord(asRecord(spec.jobTemplate).spec);
      return { jobSpec: jtSpec, template: asRecord(jtSpec.template) };
    }
    return { jobSpec: null, template: asRecord(spec.template) };
  }, [isCronJob, spec]);

  const podSpec = useMemo(() => asRecord(template.spec), [template]);
  const podMeta = useMemo(() => asRecord(template.metadata), [template]);

  const initContainers = useMemo(() => asArray(podSpec.initContainers).map(asRecord), [podSpec]);
  const appContainers = useMemo(() => asArray(podSpec.containers).map(asRecord), [podSpec]);

  const sectionIds = useMemo(() => {
    const ids = ["tpl-meta"];
    if (initContainers.length) ids.push("tpl-init");
    if (appContainers.length) ids.push("tpl-app");
    return ids;
  }, [initContainers.length, appContainers.length]);

  const { section, allClosed, toggleAll } = useSections("k8s-detail.workload-template", sectionIds);

  if (!Object.keys(podSpec).length) {
    return (
      <div className="card">
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No Pod template specification found." />
      </div>
    );
  }

  const saName = asString(podSpec.serviceAccountName) || asString(podSpec.serviceAccount);
  const restartPolicy =
    asString(podSpec.restartPolicy) || (isCronJob || detail.kind === "Job" ? "Never" : "Always");
  const nodeSelector = asStringRecord(podSpec.nodeSelector);
  const tolerations = asArray(podSpec.tolerations).map(asRecord);
  const volumes = asArray(podSpec.volumes).map(asRecord);
  const pullSecrets = asArray(podSpec.imagePullSecrets)
    .map((s) => asString(asRecord(s).name))
    .filter(Boolean);
  const templateLabels = asStringRecord(podMeta.labels);

  const metaItems: DescriptionsProps["items"] = [
    {
      key: "sa",
      label: "ServiceAccount",
      children: saName ? (
        <ObjectLink
          kind="ServiceAccount"
          name={saName}
          onClick={() => onNavigateObject("ServiceAccount", detail.namespace, saName)}
        />
      ) : (
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <ObjectLink
            kind="ServiceAccount"
            name="default"
            onClick={() => onNavigateObject("ServiceAccount", detail.namespace, "default")}
          />
          <span className="dim" style={{ fontSize: 12 }}>
            (implicit)
          </span>
        </span>
      ),
    },
    {
      key: "restart",
      label: "Restart Policy",
      children: <Pill tone="neutral">{restartPolicy}</Pill>,
    },
  ];

  if (jobSpec) {
    const bits: string[] = [];
    const completions = asNumber(jobSpec.completions);
    const parallelism = asNumber(jobSpec.parallelism);
    const backoff = asNumber(jobSpec.backoffLimit);
    const ttl = asNumber(jobSpec.ttlSecondsAfterFinished);
    if (completions !== null) bits.push(`completions: ${completions}`);
    if (parallelism !== null) bits.push(`parallelism: ${parallelism}`);
    if (backoff !== null) bits.push(`backoffLimit: ${backoff}`);
    if (ttl !== null) bits.push(`ttlAfterFinished: ${ttl}s`);
    if (bits.length) {
      metaItems.push({
        key: "jobSpec",
        label: "Job Policy",
        children: <Mono>{bits.join(" · ")}</Mono>,
      });
    }
  }

  if (pullSecrets.length) {
    metaItems.push({
      key: "pullSecrets",
      label: "Image Pull Secrets",
      children: (
        <span style={{ display: "inline-flex", gap: 10, flexWrap: "wrap" }}>
          {pullSecrets.map((name) => (
            <ObjectLink
              key={name}
              kind="Secret"
              name={name}
              onClick={() => onNavigateObject("Secret", detail.namespace, name)}
            />
          ))}
        </span>
      ),
    });
  }

  const nsEntries = Object.entries(nodeSelector);
  if (nsEntries.length) {
    metaItems.push({
      key: "nodeSelector",
      label: "Node Selector",
      children: (
        <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
          {nsEntries.map(([k, v]) => (
            <Pill key={k} tone="teal">
              <span className="mono">
                {k}={v}
              </span>
            </Pill>
          ))}
        </span>
      ),
    });
  }

  if (tolerations.length) {
    metaItems.push({
      key: "tolerations",
      label: "Tolerations",
      children: (
        <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
          {tolerations.map((tol, idx) => (
            <Mono key={idx}>{formatToleration(tol)}</Mono>
          ))}
        </div>
      ),
    });
  }

  const labelEntries = Object.entries(templateLabels);
  if (labelEntries.length) {
    metaItems.push({
      key: "labels",
      label: "Pod Labels",
      children: (
        <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
          {labelEntries.map(([k, v]) => (
            <Pill key={k} tone="neutral">
              <span className="mono">
                {k}={v}
              </span>
            </Pill>
          ))}
        </span>
      ),
    });
  }

  metaItems.push({
    key: "volumes",
    label: "Volumes",
    children: volumes.length ? (
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        {volumes.map((vol, idx) => {
          const vName = asString(vol.name) || `vol-${idx}`;
          if ("configMap" in vol && vol.configMap) {
            const cmName = asString(asRecord(vol.configMap).name);
            return (
              <span
                key={vName}
                style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}
              >
                <Mono>{vName}</Mono>
                <Pill tone="teal">ConfigMap</Pill>
                {cmName ? (
                  <ObjectLink
                    kind="ConfigMap"
                    name={cmName}
                    onClick={() => onNavigateObject("ConfigMap", detail.namespace, cmName)}
                  />
                ) : null}
              </span>
            );
          }
          if ("secret" in vol && vol.secret) {
            const secName = asString(asRecord(vol.secret).secretName);
            return (
              <span
                key={vName}
                style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}
              >
                <Mono>{vName}</Mono>
                <Pill tone="coral">Secret</Pill>
                {secName ? (
                  <ObjectLink
                    kind="Secret"
                    name={secName}
                    onClick={() => onNavigateObject("Secret", detail.namespace, secName)}
                  />
                ) : null}
              </span>
            );
          }
          if ("persistentVolumeClaim" in vol && vol.persistentVolumeClaim) {
            const claimName = asString(asRecord(vol.persistentVolumeClaim).claimName);
            return (
              <span
                key={vName}
                style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}
              >
                <Mono>{vName}</Mono>
                <Pill tone="amber">PVC</Pill>
                {claimName ? (
                  <ObjectLink
                    kind="PVC"
                    name={claimName}
                    onClick={() => onNavigateObject("PVC", detail.namespace, claimName)}
                  />
                ) : null}
              </span>
            );
          }
          const other = Object.keys(vol).find((k) => k !== "name") ?? "volume";
          return (
            <span key={vName} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <Mono>{vName}</Mono>
              <Pill tone="neutral">{other}</Pill>
            </span>
          );
        })}
      </div>
    ) : (
      <span className="dim">None</span>
    ),
  });

  const renderTemplateContainer = (c: Record<string, unknown>, isInit: boolean) => {
    const name = asString(c.name) || "(unnamed)";
    const image = asString(c.image) || "—";
    const pullPolicy = asString(c.imagePullPolicy);
    const command = asArray(c.command).map((v) => asString(v));
    const args = asArray(c.args).map((v) => asString(v));
    const ports = asArray(c.ports).map(asRecord);
    const envFrom = asArray(c.envFrom).map(asRecord);
    const env = asArray(c.env).map(asRecord);
    const mounts = asArray(c.volumeMounts).map(asRecord);
    const resources = asRecord(c.resources);

    const probes: [string, Record<string, unknown>][] = [];
    for (const [label, field] of [
      ["Startup", "startupProbe"],
      ["Readiness", "readinessProbe"],
      ["Liveness", "livenessProbe"],
    ] as const) {
      if (c[field] && typeof c[field] === "object") probes.push([label, asRecord(c[field])]);
    }

    const items: DescriptionsProps["items"] = [];
    if (command.length || args.length) {
      items.push({
        key: "cmd",
        label: "Command / Args",
        children: (
          <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            {command.length ? <Mono>{shellJoin(command)}</Mono> : null}
            {args.length ? (
              <span>
                <span className="dim" style={{ marginRight: 6 }}>
                  args:
                </span>
                <Mono>{shellJoin(args)}</Mono>
              </span>
            ) : null}
          </div>
        ),
      });
    }

    items.push({
      key: "resources",
      label: "Resources",
      children: <Mono>{formatResourcesPair(resources)}</Mono>,
    });

    if (ports.length) {
      items.push({
        key: "ports",
        label: "Ports",
        children: (
          <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
            {ports.map((p, idx) => {
              const pName = asString(p.name);
              const cp = asNumber(p.containerPort);
              const proto = asString(p.protocol) || "TCP";
              return (
                <Pill key={`${pName}-${cp}-${idx}`} tone="teal">
                  <span className="mono">
                    {pName ? `${pName} · ` : ""}
                    {cp ?? "?"}/{proto}
                  </span>
                </Pill>
              );
            })}
          </span>
        ),
      });
    }

    if (probes.length) {
      items.push({
        key: "probes",
        label: "Probes",
        children: (
          <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            {probes.map(([label, probe]) => (
              <span
                key={label}
                style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}
              >
                <Pill tone="neutral">{label}</Pill>
                <span className="mono" style={{ color: "var(--teal)", fontSize: 12 }}>
                  {formatProbeBrief(probe)}
                </span>
              </span>
            ))}
          </div>
        ),
      });
    }

    if (envFrom.length) {
      items.push({
        key: "envFrom",
        label: "envFrom",
        children: (
          <span style={{ display: "inline-flex", gap: 8, flexWrap: "wrap" }}>
            {envFrom.map((ef, idx) => {
              if ("configMapRef" in ef && ef.configMapRef) {
                const refName = asString(asRecord(ef.configMapRef).name);
                return (
                  <ObjectLink
                    key={`cm-${refName}-${idx}`}
                    kind="ConfigMap"
                    name={refName}
                    onClick={() => onNavigateObject("ConfigMap", detail.namespace, refName)}
                  />
                );
              }
              if ("secretRef" in ef && ef.secretRef) {
                const refName = asString(asRecord(ef.secretRef).name);
                return (
                  <ObjectLink
                    key={`sec-${refName}-${idx}`}
                    kind="Secret"
                    name={refName}
                    onClick={() => onNavigateObject("Secret", detail.namespace, refName)}
                  />
                );
              }
              return null;
            })}
          </span>
        ),
      });
    }

    if (env.length) {
      items.push({
        key: "env",
        label: `Env (${env.length})`,
        children: (
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {env.map((e, idx) => {
              const varName = asString(e.name);
              const vf = "valueFrom" in e && e.valueFrom ? asRecord(e.valueFrom) : null;
              if (vf && "secretKeyRef" in vf && vf.secretKeyRef) {
                const ref = asRecord(vf.secretKeyRef);
                const refName = asString(ref.name);
                const refKey = asString(ref.key);
                return (
                  <span
                    key={`${varName}-${idx}`}
                    style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}
                  >
                    <Mono>{varName}</Mono>
                    <span className="dim">←</span>
                    <Pill tone="coral">Secret</Pill>
                    {refName ? (
                      <ObjectLink
                        kind="Secret"
                        name={refName}
                        label={`${refName}:${refKey}`}
                        onClick={() => onNavigateObject("Secret", detail.namespace, refName)}
                      />
                    ) : null}
                  </span>
                );
              }
              if (vf && "configMapKeyRef" in vf && vf.configMapKeyRef) {
                const ref = asRecord(vf.configMapKeyRef);
                const refName = asString(ref.name);
                const refKey = asString(ref.key);
                return (
                  <span
                    key={`${varName}-${idx}`}
                    style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}
                  >
                    <Mono>{varName}</Mono>
                    <span className="dim">←</span>
                    <Pill tone="teal">ConfigMap</Pill>
                    {refName ? (
                      <ObjectLink
                        kind="ConfigMap"
                        name={refName}
                        label={`${refName}:${refKey}`}
                        onClick={() => onNavigateObject("ConfigMap", detail.namespace, refName)}
                      />
                    ) : null}
                  </span>
                );
              }
              if (vf && "fieldRef" in vf && vf.fieldRef) {
                return (
                  <span key={`${varName}-${idx}`} className="mono">
                    {varName}{" "}
                    <span className="dim">← fieldRef({asString(asRecord(vf.fieldRef).fieldPath)})</span>
                  </span>
                );
              }
              if (vf && "resourceFieldRef" in vf && vf.resourceFieldRef) {
                return (
                  <span key={`${varName}-${idx}`} className="mono">
                    {varName}{" "}
                    <span className="dim">
                      ← resourceFieldRef({asString(asRecord(vf.resourceFieldRef).resource)})
                    </span>
                  </span>
                );
              }
              return (
                <span key={`${varName}-${idx}`} className="mono">
                  {varName}=<span className="muted">{asString(e.value)}</span>
                </span>
              );
            })}
          </div>
        ),
      });
    }

    if (mounts.length) {
      items.push({
        key: "mounts",
        label: "Volume Mounts",
        children: (
          <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            {mounts.map((m, idx) => {
              const vName = asString(m.name);
              const path = asString(m.mountPath);
              const sub = asString(m.subPath);
              const mode = asBool(m.readOnly) ? "ro" : "rw";
              return (
                <span
                  key={`${vName}-${path}-${idx}`}
                  style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                >
                  <Mono>{vName}</Mono>
                  <span className="dim">→</span>
                  <span className="mono" style={{ color: "var(--paper)" }}>
                    {path}
                    {sub ? ` [${sub}]` : ""}
                  </span>
                  <Pill tone={mode === "ro" ? "neutral" : "green"}>{mode}</Pill>
                </span>
              );
            })}
          </div>
        ),
      });
    }

    return (
      <div
        key={`${isInit ? "init" : "app"}:${name}`}
        style={{
          border: "1px solid var(--graphite)",
          borderRadius: 8,
          background: "color-mix(in srgb, var(--paper) 1.5%, transparent)",
          padding: 14,
          display: "flex",
          flexDirection: "column",
          gap: 10,
        }}
      >
        <div className="toolbar">
          <span className="mono" style={{ color: "var(--paper)", fontWeight: 510 }}>
            {name}
          </span>
          <Pill tone={isInit ? "violet" : "neutral"}>{isInit ? "initContainer" : "container"}</Pill>
          <span className="mono muted">{image}</span>
          {pullPolicy ? <Pill tone="neutral">{pullPolicy}</Pill> : null}
        </div>
        <Descriptions column={1} size="small" bordered items={items} />
      </div>
    );
  };

  return (
    <div className="tab-stack">
      <div className="toolbar">
        <span className="spacer" />
        <CollapseAllButton allClosed={allClosed} onClick={toggleAll} />
      </div>

      <Section id="tpl-meta" title={isCronJob ? "Job & Pod Template Spec" : "Pod Template Spec"} {...section}>
        <Descriptions column={1} size="small" bordered items={metaItems} />
      </Section>

      {initContainers.length ? (
        <Section
          id="tpl-init"
          title="Init Containers"
          extra={<span className="note dim">{initContainers.length}</span>}
          {...section}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {initContainers.map((c) => renderTemplateContainer(c, true))}
          </div>
        </Section>
      ) : null}

      {appContainers.length ? (
        <Section
          id="tpl-app"
          title="Containers"
          extra={<span className="note dim">{appContainers.length}</span>}
          {...section}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {appContainers.map((c) => renderTemplateContainer(c, false))}
          </div>
        </Section>
      ) : null}
    </div>
  );
}

/* ============================================================================
 * 3. StatefulStorageTab (StatefulSet)
 * ========================================================================== */

interface VctRow {
  key: string;
  name: string;
  storage: string;
  accessModes: string[];
  storageClass: string | null;
  volumeMode: string;
}

const STS_SECTIONS = ["sts-vct", "sts-pvcs"] as const;

export function StatefulStorageTab({ detail, onNavigateObject }: KubeDetailTabProps) {
  const { section, allClosed, toggleAll } = useSections("k8s-detail.sts-storage", STS_SECTIONS);
  const spec = useMemo(() => asRecord(detail.object.spec), [detail.object]);

  const templates = useMemo<VctRow[]>(
    () =>
      asArray(spec.volumeClaimTemplates).map((raw, idx) => {
        const rec = asRecord(raw);
        const meta = asRecord(rec.metadata);
        const tSpec = asRecord(rec.spec);
        const reqs = asStringRecord(asRecord(tSpec.resources).requests);
        const sc = asString(tSpec.storageClassName);
        return {
          key: `${asString(meta.name) || idx}`,
          name: asString(meta.name) || `template-${idx}`,
          storage: reqs.storage || "—",
          accessModes: asArray(tSpec.accessModes)
            .map((m) => asString(m))
            .filter(Boolean),
          storageClass: sc || null,
          volumeMode: asString(tSpec.volumeMode) || "Filesystem",
        };
      }),
    [spec],
  );

  const retention = asRecord(spec.persistentVolumeClaimRetentionPolicy);
  const whenDeleted = asString(retention.whenDeleted) || "Retain";
  const whenScaled = asString(retention.whenScaled) || "Retain";

  const pvcs = detail.related.pvcs;
  const boundCount = pvcs.filter((p) => p.phase === "Bound").length;

  return (
    <div className="tab-stack">
      <div className="toolbar">
        <span className="spacer" />
        <CollapseAllButton allClosed={allClosed} onClick={toggleAll} />
      </div>

      <Section
        id="sts-vct"
        title="volumeClaimTemplates"
        extra={<span className="note dim">{templates.length}</span>}
        {...section}
      >
        {templates.length ? (
          <Table<VctRow>
            size="small"
            rowKey="key"
            pagination={false}
            dataSource={templates}
            scroll={{ x: "max-content" }}
            columns={[
              {
                title: "Template Name",
                dataIndex: "name",
                render: (v: string) => (
                  <span className="mono" style={{ color: "var(--paper)" }}>
                    {v}
                  </span>
                ),
              },
              {
                title: "Requested Storage",
                dataIndex: "storage",
                width: 150,
                render: (v: string) => <Mono>{v}</Mono>,
              },
              {
                title: "Access Modes",
                dataIndex: "accessModes",
                render: (modes: string[]) =>
                  modes.length ? (
                    <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
                      {modes.map((m) => (
                        <Pill key={m} tone="teal">
                          {m}
                        </Pill>
                      ))}
                    </span>
                  ) : (
                    <span className="dim">—</span>
                  ),
              },
              {
                title: "StorageClass",
                dataIndex: "storageClass",
                render: (sc: string | null) =>
                  sc ? (
                    <ObjectLink
                      kind="StorageClass"
                      name={sc}
                      onClick={() => onNavigateObject("StorageClass", null, sc)}
                    />
                  ) : (
                    <span className="dim">cluster default</span>
                  ),
              },
              {
                title: "Volume Mode",
                dataIndex: "volumeMode",
                width: 120,
                render: (v: string) => <span className="muted">{v}</span>,
              },
            ]}
          />
        ) : (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="No volumeClaimTemplates declared on this StatefulSet."
          />
        )}
        <div className="note dim" style={{ marginTop: 10 }}>
          Retention policy: <Mono>whenDeleted={whenDeleted}</Mono> · <Mono>whenScaled={whenScaled}</Mono>
        </div>
      </Section>

      <Section
        id="sts-pvcs"
        title="Provisioned PVCs"
        extra={
          <span className="note dim">
            {boundCount}/{pvcs.length} bound
          </span>
        }
        {...section}
      >
        {pvcs.length ? (
          <Table<KubeRelatedPvc>
            size="small"
            rowKey={(p) => `${p.namespace}/${p.name}`}
            pagination={false}
            dataSource={pvcs}
            scroll={{ x: "max-content" }}
            columns={[
              {
                title: "PVC Name",
                dataIndex: "name",
                render: (name: string, row) => (
                  <ObjectLink
                    kind="PVC"
                    name={name}
                    onClick={() => onNavigateObject("PVC", row.namespace, row.name)}
                  />
                ),
              },
              {
                title: "Phase",
                dataIndex: "phase",
                width: 110,
                render: (phase: string) => <Pill tone={stateTone(phase)}>{phase}</Pill>,
              },
              {
                title: "Capacity",
                key: "capacity",
                width: 140,
                render: (_, row) => (
                  <span className="mono">
                    {row.capacity || "—"}
                    {row.requested && row.requested !== row.capacity ? (
                      <span className="dim"> (req {row.requested})</span>
                    ) : null}
                  </span>
                ),
              },
              {
                title: "Access Modes",
                dataIndex: "accessModes",
                render: (modes: string[]) =>
                  modes.length ? (
                    <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
                      {modes.map((m) => (
                        <Pill key={m} tone="neutral">
                          {m}
                        </Pill>
                      ))}
                    </span>
                  ) : (
                    <span className="dim">—</span>
                  ),
              },
              {
                title: "StorageClass",
                dataIndex: "storageClass",
                render: (sc: string | null) =>
                  sc ? (
                    <ObjectLink
                      kind="StorageClass"
                      name={sc}
                      onClick={() => onNavigateObject("StorageClass", null, sc)}
                    />
                  ) : (
                    <span className="dim">—</span>
                  ),
              },
              {
                title: "Bound PV",
                dataIndex: "volumeName",
                render: (pv: string | null) =>
                  pv ? (
                    <ObjectLink kind="PV" name={pv} onClick={() => onNavigateObject("PV", null, pv)} />
                  ) : (
                    <span className="dim">Unbound</span>
                  ),
              },
            ]}
          />
        ) : (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="No PersistentVolumeClaims provisioned for this StatefulSet."
          />
        )}
      </Section>
    </div>
  );
}

/* ============================================================================
 * 4. NodeCoverageTab (DaemonSet)
 * ========================================================================== */

export function NodeCoverageTab({ detail, onNavigateObject }: KubeDetailTabProps) {
  const search = useSearch();
  const nodes = detail.related.nodes;
  const scheduledCount = nodes.filter((n) => Boolean(n.podName)).length;

  const filtered = useMemo(
    () =>
      nodes.filter((n) =>
        search.matchAny(n.name, n.roles.join(","), n.osArch, n.podName ?? "", n.podState ?? "", n.note ?? ""),
      ),
    [nodes, search],
  );

  return (
    <div className="card">
      <div className="toolbar" style={{ marginBottom: 12 }}>
        <h3 className="section-title" style={{ margin: 0 }}>
          Cluster Node Coverage
        </h3>
        <Pill tone={scheduledCount === nodes.length && nodes.length > 0 ? "green" : "amber"}>
          {scheduledCount}/{nodes.length} covered
        </Pill>
        <span className="spacer" />
        <SearchInput
          {...search.inputProps}
          size="small"
          placeholder="Filter nodes or pods…"
          prefix={<SearchOutlined style={{ color: "var(--ash)" }} />}
          style={{ width: 250 }}
        />
      </div>

      {filtered.length ? (
        <Table<KubeRelatedNode>
          size="small"
          rowKey="name"
          pagination={false}
          dataSource={filtered}
          scroll={{ x: "max-content" }}
          columns={[
            {
              title: "Node",
              dataIndex: "name",
              render: (name: string, row) => (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                  <StateDot
                    state={row.ready ? "Ready" : "NotReady"}
                    color={stateColor(row.ready ? "Ready" : "NotReady")}
                    label={row.ready ? "Node Ready" : "Node NotReady"}
                    size={7}
                  />
                  <ObjectLink
                    kind="Node"
                    name={name}
                    label={search.highlight(name)}
                    onClick={() => onNavigateObject("Node", null, name)}
                  />
                </span>
              ),
            },
            {
              title: "Roles · OS/Arch",
              key: "roles",
              render: (_, row) => (
                <span className="mono dim">
                  {row.roles.length ? row.roles.join(", ") : "worker"} · {row.osArch || "—"}
                </span>
              ),
            },
            {
              title: "Daemon Pod",
              dataIndex: "podName",
              render: (podName: string | null) =>
                podName ? (
                  <ObjectLink
                    kind="Pod"
                    name={podName}
                    label={search.highlight(podName)}
                    onClick={() => onNavigateObject("Pod", detail.namespace, podName)}
                  />
                ) : (
                  <span className="dim">None scheduled</span>
                ),
            },
            {
              title: "State",
              dataIndex: "podState",
              width: 140,
              render: (podState: string | null) =>
                podState ? (
                  <Pill tone={stateTone(podState)}>{podState}</Pill>
                ) : (
                  <Pill tone="neutral">Unscheduled</Pill>
                ),
            },
            {
              title: "Ready",
              dataIndex: "podReady",
              width: 84,
              render: (podReady: string | null) =>
                podReady ? <Mono>{podReady}</Mono> : <span className="dim">—</span>,
            },
            {
              title: "Scheduling Note",
              dataIndex: "note",
              render: (note: string | null) =>
                note ? (
                  <span className="muted">{search.highlight(note)}</span>
                ) : (
                  <span className="dim">—</span>
                ),
            },
          ]}
        />
      ) : (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={nodes.length ? "No nodes match the current filter." : "No cluster nodes reported."}
        />
      )}
    </div>
  );
}

/* ============================================================================
 * 5. CronJobHistoryTab (CronJob)
 * ========================================================================== */

const CJ_SECTIONS = ["cj-schedule", "cj-jobs"] as const;

function jobDuration(job: KubeRelatedJob): string {
  if (!job.startedAt) return "—";
  const start = new Date(job.startedAt).getTime();
  if (!Number.isFinite(start)) return "—";
  if (job.completedAt) {
    const end = new Date(job.completedAt).getTime();
    if (Number.isFinite(end)) {
      return `${compactDuration(end - start)} · ${localTime(job.completedAt, "HH:mm:ss")}`;
    }
    return localTime(job.completedAt);
  }
  if (job.active > 0) {
    return `Running (${compactDuration(Date.now() - start)})`;
  }
  return "—";
}

export function CronJobHistoryTab({ detail, onNavigateObject, onAction, actionPending }: KubeDetailTabProps) {
  const { section, allClosed, toggleAll } = useSections("k8s-detail.cj-history", CJ_SECTIONS);
  const spec = asRecord(detail.object.spec);
  const status = asRecord(detail.object.status);

  const schedule = asString(spec.schedule) || "—";
  const timeZone = asString(spec.timeZone);
  const suspended = Boolean(asBool(spec.suspend));
  const concurrencyPolicy = asString(spec.concurrencyPolicy) || "Allow";
  const successLimit = asNumber(spec.successfulJobsHistoryLimit) ?? 3;
  const failedLimit = asNumber(spec.failedJobsHistoryLimit) ?? 1;
  const startingDeadline = asNumber(spec.startingDeadlineSeconds);
  const lastScheduleTime = asString(status.lastScheduleTime);
  const lastSuccessfulTime = asString(status.lastSuccessfulTime);
  const activeCount = asArray(status.active).length;

  const jobs = useMemo(
    () =>
      [...detail.related.jobs].sort((a, b) => {
        const ta = a.startedAt ? new Date(a.startedAt).getTime() : 0;
        const tb = b.startedAt ? new Date(b.startedAt).getTime() : 0;
        return tb - ta || b.name.localeCompare(a.name);
      }),
    [detail.related.jobs],
  );

  const scheduleItems: DescriptionsProps["items"] = [
    {
      key: "concurrency",
      label: "Concurrency Policy",
      children: <Pill tone="teal">{concurrencyPolicy}</Pill>,
    },
    {
      key: "limits",
      label: "History Limits",
      children: (
        <Mono>
          successful: {successLimit} · failed: {failedLimit}
        </Mono>
      ),
    },
    {
      key: "active",
      label: "Active Jobs",
      children: <Mono>{activeCount}</Mono>,
    },
    {
      key: "lastSchedule",
      label: "Last Schedule Time",
      children: lastScheduleTime ? (
        <span>
          <Mono>{localTime(lastScheduleTime)}</Mono>{" "}
          <span className="dim">({relativeAge(lastScheduleTime)} ago)</span>
        </span>
      ) : (
        <span className="dim">Never</span>
      ),
    },
    {
      key: "lastSuccess",
      label: "Last Successful Time",
      children: lastSuccessfulTime ? (
        <span>
          <Mono>{localTime(lastSuccessfulTime)}</Mono>{" "}
          <span className="dim">({relativeAge(lastSuccessfulTime)} ago)</span>
        </span>
      ) : (
        <span className="dim">Never</span>
      ),
    },
    ...(startingDeadline !== null
      ? [
          {
            key: "deadline",
            label: "Starting Deadline",
            children: <Mono>{startingDeadline}s</Mono>,
          },
        ]
      : []),
  ];

  return (
    <div className="tab-stack">
      <div className="toolbar">
        <span className="spacer" />
        <CollapseAllButton allClosed={allClosed} onClick={toggleAll} />
      </div>

      <Section
        id="cj-schedule"
        title="Schedule"
        extra={
          <>
            <span className="spacer" />
            <Button
              type="primary"
              size="small"
              icon={<PlayCircleOutlined />}
              loading={actionPending}
              onClick={() => void onAction({ kind: "trigger" })}
            >
              Trigger now
            </Button>
          </>
        }
        {...section}
      >
        <div className="toolbar" style={{ marginBottom: 12 }}>
          <span className="mono" style={{ fontSize: 15, color: "var(--paper)", fontWeight: 510 }}>
            {schedule}
          </span>
          {timeZone ? <Pill tone="teal">{timeZone}</Pill> : <Pill tone="neutral">UTC (default)</Pill>}
          <Pill tone={suspended ? "neutral" : "green"}>{suspended ? "Suspended" : "Active"}</Pill>
        </div>
        <Descriptions column={1} size="small" bordered items={scheduleItems} />
      </Section>

      <Section
        id="cj-jobs"
        title="Spawned Jobs"
        extra={<span className="note dim">{jobs.length} runs</span>}
        {...section}
      >
        {jobs.length ? (
          <Table<KubeRelatedJob>
            size="small"
            rowKey="name"
            pagination={false}
            dataSource={jobs}
            scroll={{ x: "max-content" }}
            columns={[
              {
                title: "Job Name",
                dataIndex: "name",
                render: (name: string) => (
                  <ObjectLink
                    kind="Job"
                    name={name}
                    onClick={() => onNavigateObject("Job", detail.namespace, name)}
                  />
                ),
              },
              {
                title: "Status",
                dataIndex: "status",
                width: 120,
                render: (st: string) => <Pill tone={stateTone(st)}>{st}</Pill>,
              },
              {
                title: "Started",
                dataIndex: "startedAt",
                width: 210,
                render: (startedAt: string | null) =>
                  startedAt ? (
                    <span className="mono dim">
                      {localTime(startedAt)} ({relativeAge(startedAt)})
                    </span>
                  ) : (
                    <span className="dim">—</span>
                  ),
              },
              {
                title: "Completed / Duration",
                key: "duration",
                render: (_, job) => <span className="mono muted">{jobDuration(job)}</span>,
              },
              {
                title: "Completions",
                key: "completions",
                width: 150,
                render: (_, job) => (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <Mono>
                      {job.succeeded}/{job.desired}
                    </Mono>
                    {job.failed > 0 ? <Pill tone="coral">{job.failed} failed</Pill> : null}
                  </span>
                ),
              },
            ]}
          />
        ) : (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="No Jobs have been created by this CronJob yet."
          />
        )}
      </Section>
    </div>
  );
}
