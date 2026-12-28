import { Descriptions, type DescriptionsProps } from "antd";
import { Mono, Pill } from "../../../../components/ui";
import { shellJoin } from "../../../../lib/format";
import { collectEnvRows } from "../EnvVolumesTab";
import { KubeObjectLink as ObjectLink } from "../KubeObjectLink";
import { formatProbeBrief } from "../probe";
import { asArray, asBool, asNumber, asRecord, asString, type KubeDetailTabProps } from "../types";
import { formatResourcesPair } from "./format";

type OnNavigate = KubeDetailTabProps["onNavigateObject"];
type EnvRow = ReturnType<typeof collectEnvRows>[number];

function TemplateEnvRowsList({
  envRows,
  namespace,
  onNavigateObject,
}: {
  envRows: EnvRow[];
  namespace: string | null;
  onNavigateObject: OnNavigate;
}) {
  return (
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
                  onClick={() => onNavigateObject("Secret", namespace, refName)}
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
                  onClick={() => onNavigateObject("ConfigMap", namespace, refName)}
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
  );
}

function TemplateVolumeMountsList({ mounts }: { mounts: Record<string, unknown>[] }) {
  return (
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
  );
}

function TemplatePortsList({ ports }: { ports: Record<string, unknown>[] }) {
  return (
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
  );
}

function TemplateEnvFromList({
  envFrom,
  namespace,
  onNavigateObject,
}: {
  envFrom: Record<string, unknown>[];
  namespace: string | null;
  onNavigateObject: OnNavigate;
}) {
  return (
    <span style={{ display: "inline-flex", gap: 8, flexWrap: "wrap" }}>
      {envFrom.map((ef, idx) => {
        if ("configMapRef" in ef && ef.configMapRef) {
          const refName = asString(asRecord(ef.configMapRef).name);
          return (
            <ObjectLink
              key={`cm-${refName}-${idx}`}
              kind="ConfigMap"
              name={refName}
              onClick={() => onNavigateObject("ConfigMap", namespace, refName)}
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
              onClick={() => onNavigateObject("Secret", namespace, refName)}
            />
          );
        }
        return null;
      })}
    </span>
  );
}

export function TemplateContainerCard({
  container: c,
  isInit,
  namespace,
  onNavigateObject,
}: {
  container: Record<string, unknown>;
  isInit: boolean;
  namespace: string | null;
  onNavigateObject: OnNavigate;
}) {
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
      children: <TemplatePortsList ports={ports} />,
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
        <TemplateEnvFromList envFrom={envFrom} namespace={namespace} onNavigateObject={onNavigateObject} />
      ),
    });
  }

  if (envRows.length) {
    items.push({
      key: "env",
      label: `Env (${envRows.length})`,
      children: (
        <TemplateEnvRowsList envRows={envRows} namespace={namespace} onNavigateObject={onNavigateObject} />
      ),
    });
  }

  if (mounts.length) {
    items.push({
      key: "mounts",
      label: "Volume Mounts",
      children: <TemplateVolumeMountsList mounts={mounts} />,
    });
  }

  return (
    <div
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
}
