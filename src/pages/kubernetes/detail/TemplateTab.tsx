import { Descriptions, type DescriptionsProps, Empty } from "antd";
import { useMemo } from "react";
import { CollapseAllButton, Section, useSections } from "../../../components/Section";
import { Mono, Pill } from "../../../components/ui";
import { shellJoin } from "../../../lib/format";
import { collectEnvRows } from "./EnvVolumesTab";
import { KubeObjectLink as ObjectLink } from "./KubeObjectLink";
import { formatProbeBrief } from "./probe";
import {
  asArray,
  asBool,
  asNumber,
  asRecord,
  asString,
  asStringRecord,
  type KubeDetailTabProps,
} from "./types";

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
    const envRows = collectEnvRows([{ ...c, envFrom: [] }]);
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

    if (envRows.length) {
      items.push({
        key: "env",
        label: `Env (${envRows.length})`,
        children: (
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {envRows.map((row) => {
              const refName = row.refName;
              if (row.sourceKind === "secretKeyRef") {
                return (
                  <span
                    key={row.key}
                    style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}
                  >
                    <Mono>{row.name}</Mono>
                    <span className="dim">←</span>
                    <Pill tone="coral">Secret</Pill>
                    {refName ? (
                      <ObjectLink
                        kind="Secret"
                        name={refName}
                        label={row.sourceDetail}
                        onClick={() => onNavigateObject("Secret", detail.namespace, refName)}
                      />
                    ) : null}
                  </span>
                );
              }
              if (row.sourceKind === "configMapKeyRef") {
                return (
                  <span
                    key={row.key}
                    style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}
                  >
                    <Mono>{row.name}</Mono>
                    <span className="dim">←</span>
                    <Pill tone="teal">ConfigMap</Pill>
                    {refName ? (
                      <ObjectLink
                        kind="ConfigMap"
                        name={refName}
                        label={row.sourceDetail}
                        onClick={() => onNavigateObject("ConfigMap", detail.namespace, refName)}
                      />
                    ) : null}
                  </span>
                );
              }
              if (row.sourceKind === "fieldRef") {
                return (
                  <span key={row.key} className="mono">
                    {row.name} <span className="dim">← fieldRef({row.value})</span>
                  </span>
                );
              }
              if (row.sourceKind === "resourceFieldRef") {
                return (
                  <span key={row.key} className="mono">
                    {row.name} <span className="dim">← resourceFieldRef({row.value})</span>
                  </span>
                );
              }
              return (
                <span key={row.key} className="mono">
                  {row.name}=
                  {row.secret ? (
                    <>
                      <span className="dim">••••••••</span> <Pill tone="coral">masked</Pill>
                    </>
                  ) : (
                    <span className="muted">{row.value}</span>
                  )}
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
