import { Button, Empty, Table, Tooltip } from "antd";
import { type ReactNode, useMemo, useState } from "react";
import { CopyOutlined, EyeInvisibleOutlined, EyeOutlined, SearchOutlined } from "../../../components/icons";
import { CollapseAllButton, Section, useSections } from "../../../components/Section";
import { Pill, SearchInput, useSearch } from "../../../components/ui";
import { KubeKindIcon } from "../KubeKindIcon";
import { kindColor } from "../model";
import { asArray, asBool, asRecord, asString, type KubeDetailTabProps } from "./types";

const MASK = "••••••••••••";
const SECRET_NAME_RE =
  /(secret|password|passwd|token|api[_-]?key|private[_-]?key|credential|access[_-]?key|client[_-]?secret)/i;

const SECTIONS = ["pod-volumes", "pod-env"] as const;

interface VolumeRefLink {
  kind: "ConfigMap" | "Secret" | "PVC";
  name: string;
}

interface VolumeRow {
  key: string;
  name: string;
  type: string;
  tone: string;
  detailText: string;
  refs: VolumeRefLink[];
  mountedBy: string[];
}

interface EnvVarRow {
  key: string;
  container: string;
  name: string;
  value: string;
  copyValue: string;
  secret: boolean;
  sourceKind: "literal" | "configMapKeyRef" | "secretKeyRef" | "envFrom" | "fieldRef" | "resourceFieldRef";
  sourceTone: string;
  refKind: "ConfigMap" | "Secret" | null;
  refName: string | null;
  sourceDetail: string;
}

function parseVolume(
  vol: Record<string, unknown>,
  mountsByVol: Map<string, string[]>,
  index: number,
): VolumeRow {
  const name = asString(vol.name) || `volume-${index}`;
  const mountedBy = mountsByVol.get(name) ?? [];

  if ("configMap" in vol && vol.configMap) {
    const cm = asRecord(vol.configMap);
    const cmName = asString(cm.name);
    const items = asArray(cm.items)
      .map((it) => asString(asRecord(it).key))
      .filter(Boolean);
    const optional = asBool(cm.optional);
    const extras = [items.length ? `keys: ${items.join(", ")}` : "", optional ? "optional" : ""]
      .filter(Boolean)
      .join(" · ");
    return {
      key: `${name}-${index}`,
      name,
      type: "ConfigMap",
      tone: "teal",
      detailText: extras,
      refs: cmName ? [{ kind: "ConfigMap", name: cmName }] : [],
      mountedBy,
    };
  }

  if ("secret" in vol && vol.secret) {
    const sec = asRecord(vol.secret);
    const secName = asString(sec.secretName);
    const items = asArray(sec.items)
      .map((it) => asString(asRecord(it).key))
      .filter(Boolean);
    const optional = asBool(sec.optional);
    const extras = [items.length ? `keys: ${items.join(", ")}` : "", optional ? "optional" : ""]
      .filter(Boolean)
      .join(" · ");
    return {
      key: `${name}-${index}`,
      name,
      type: "Secret",
      tone: "coral",
      detailText: extras,
      refs: secName ? [{ kind: "Secret", name: secName }] : [],
      mountedBy,
    };
  }

  if ("persistentVolumeClaim" in vol && vol.persistentVolumeClaim) {
    const pvc = asRecord(vol.persistentVolumeClaim);
    const claimName = asString(pvc.claimName);
    const ro = asBool(pvc.readOnly);
    return {
      key: `${name}-${index}`,
      name,
      type: "PVC",
      tone: "amber",
      detailText: ro ? "readOnly" : "",
      refs: claimName ? [{ kind: "PVC", name: claimName }] : [],
      mountedBy,
    };
  }

  if ("projected" in vol && vol.projected) {
    const sources = asArray(asRecord(vol.projected).sources).map(asRecord);
    const refs: VolumeRefLink[] = [];
    const labels: string[] = [];
    for (const s of sources) {
      if ("serviceAccountToken" in s) {
        const path = asString(asRecord(s.serviceAccountToken).path);
        labels.push(path ? `serviceAccountToken (${path})` : "serviceAccountToken");
      } else if ("configMap" in s) {
        const cmName = asString(asRecord(s.configMap).name);
        if (cmName) refs.push({ kind: "ConfigMap", name: cmName });
        else labels.push("configMap");
      } else if ("secret" in s) {
        const secName = asString(asRecord(s.secret).name);
        if (secName) refs.push({ kind: "Secret", name: secName });
        else labels.push("secret");
      } else if ("downwardAPI" in s) {
        labels.push("downwardAPI");
      } else {
        const k = Object.keys(s)[0];
        if (k) labels.push(k);
      }
    }
    return {
      key: `${name}-${index}`,
      name,
      type: "Projected",
      tone: "lav",
      detailText: labels.join(" + "),
      refs,
      mountedBy,
    };
  }

  if ("emptyDir" in vol && vol.emptyDir) {
    const ed = asRecord(vol.emptyDir);
    const medium = asString(ed.medium);
    const limit = asString(ed.sizeLimit);
    const parts = [medium || "Node disk", limit ? `limit ${limit}` : ""].filter(Boolean);
    return {
      key: `${name}-${index}`,
      name,
      type: "EmptyDir",
      tone: "neutral",
      detailText: parts.join(" · "),
      refs: [],
      mountedBy,
    };
  }

  if ("hostPath" in vol && vol.hostPath) {
    const hp = asRecord(vol.hostPath);
    const path = asString(hp.path);
    const hpType = asString(hp.type);
    return {
      key: `${name}-${index}`,
      name,
      type: "HostPath",
      tone: "amber",
      detailText: `${path || "—"}${hpType ? ` (${hpType})` : ""}`,
      refs: [],
      mountedBy,
    };
  }

  if ("downwardAPI" in vol && vol.downwardAPI) {
    const items = asArray(asRecord(vol.downwardAPI).items)
      .map((it) => asString(asRecord(it).path))
      .filter(Boolean);
    return {
      key: `${name}-${index}`,
      name,
      type: "DownwardAPI",
      tone: "violet",
      detailText: items.length ? items.join(", ") : "Pod metadata fields",
      refs: [],
      mountedBy,
    };
  }

  if ("csi" in vol && vol.csi) {
    const csi = asRecord(vol.csi);
    return {
      key: `${name}-${index}`,
      name,
      type: "CSI",
      tone: "teal",
      detailText: asString(csi.driver) || "CSI driver",
      refs: [],
      mountedBy,
    };
  }

  if ("nfs" in vol && vol.nfs) {
    const nfs = asRecord(vol.nfs);
    return {
      key: `${name}-${index}`,
      name,
      type: "NFS",
      tone: "teal",
      detailText: `${asString(nfs.server)}:${asString(nfs.path)}`,
      refs: [],
      mountedBy,
    };
  }

  const otherKey = Object.keys(vol).find((k) => k !== "name") ?? "Unknown";
  return {
    key: `${name}-${index}`,
    name,
    type: otherKey,
    tone: "neutral",
    detailText: JSON.stringify(vol[otherKey] ?? {}),
    refs: [],
    mountedBy,
  };
}

function collectEnvRows(containers: Record<string, unknown>[]): EnvVarRow[] {
  const rows: EnvVarRow[] = [];
  for (const container of containers) {
    const cName = asString(container.name) || "(unnamed)";

    for (const [idx, raw] of asArray(container.envFrom).entries()) {
      const item = asRecord(raw);
      const prefix = asString(item.prefix);
      if ("configMapRef" in item && item.configMapRef) {
        const refName = asString(asRecord(item.configMapRef).name);
        const label = prefix ? `${prefix}*` : "* (all keys)";
        rows.push({
          key: `${cName}:envFrom:cm:${refName}:${idx}`,
          container: cName,
          name: label,
          value: `All keys from ConfigMap/${refName}`,
          copyValue: refName,
          secret: false,
          sourceKind: "envFrom",
          sourceTone: "teal",
          refKind: refName ? "ConfigMap" : null,
          refName: refName || null,
          sourceDetail: refName,
        });
      } else if ("secretRef" in item && item.secretRef) {
        const refName = asString(asRecord(item.secretRef).name);
        const label = prefix ? `${prefix}*` : "* (all keys)";
        rows.push({
          key: `${cName}:envFrom:sec:${refName}:${idx}`,
          container: cName,
          name: label,
          value: `All keys from Secret/${refName}`,
          copyValue: refName,
          secret: true,
          sourceKind: "envFrom",
          sourceTone: "coral",
          refKind: refName ? "Secret" : null,
          refName: refName || null,
          sourceDetail: refName,
        });
      }
    }

    for (const [idx, raw] of asArray(container.env).entries()) {
      const item = asRecord(raw);
      const varName = asString(item.name);
      const valueFrom = "valueFrom" in item && item.valueFrom ? asRecord(item.valueFrom) : null;

      if (valueFrom && "secretKeyRef" in valueFrom && valueFrom.secretKeyRef) {
        const ref = asRecord(valueFrom.secretKeyRef);
        const secName = asString(ref.name);
        const secKey = asString(ref.key);
        const val = `${secName}:${secKey}`;
        rows.push({
          key: `${cName}:env:${varName}:${idx}`,
          container: cName,
          name: varName,
          value: `Secret ${secName}[${secKey}]`,
          copyValue: val,
          secret: true,
          sourceKind: "secretKeyRef",
          sourceTone: "coral",
          refKind: secName ? "Secret" : null,
          refName: secName || null,
          sourceDetail: secKey ? `${secName}:${secKey}` : secName,
        });
      } else if (valueFrom && "configMapKeyRef" in valueFrom && valueFrom.configMapKeyRef) {
        const ref = asRecord(valueFrom.configMapKeyRef);
        const cmName = asString(ref.name);
        const cmKey = asString(ref.key);
        rows.push({
          key: `${cName}:env:${varName}:${idx}`,
          container: cName,
          name: varName,
          value: cmKey ? `key: ${cmKey}` : cmName,
          copyValue: `${cmName}:${cmKey}`,
          secret: false,
          sourceKind: "configMapKeyRef",
          sourceTone: "teal",
          refKind: cmName ? "ConfigMap" : null,
          refName: cmName || null,
          sourceDetail: cmKey ? `${cmName}:${cmKey}` : cmName,
        });
      } else if (valueFrom && "fieldRef" in valueFrom && valueFrom.fieldRef) {
        const fieldPath = asString(asRecord(valueFrom.fieldRef).fieldPath);
        rows.push({
          key: `${cName}:env:${varName}:${idx}`,
          container: cName,
          name: varName,
          value: fieldPath,
          copyValue: fieldPath,
          secret: false,
          sourceKind: "fieldRef",
          sourceTone: "violet",
          refKind: null,
          refName: null,
          sourceDetail: fieldPath,
        });
      } else if (valueFrom && "resourceFieldRef" in valueFrom && valueFrom.resourceFieldRef) {
        const ref = asRecord(valueFrom.resourceFieldRef);
        const resource = asString(ref.resource);
        const divisor = asString(ref.divisor);
        const val = divisor ? `${resource} (÷${divisor})` : resource;
        rows.push({
          key: `${cName}:env:${varName}:${idx}`,
          container: cName,
          name: varName,
          value: val,
          copyValue: resource,
          secret: false,
          sourceKind: "resourceFieldRef",
          sourceTone: "violet",
          refKind: null,
          refName: null,
          sourceDetail: val,
        });
      } else {
        const literal = asString(item.value);
        const looksSecret = Boolean(literal) && SECRET_NAME_RE.test(varName);
        rows.push({
          key: `${cName}:env:${varName}:${idx}`,
          container: cName,
          name: varName,
          value: literal,
          copyValue: `${varName}=${literal}`,
          secret: looksSecret,
          sourceKind: "literal",
          sourceTone: "neutral",
          refKind: null,
          refName: null,
          sourceDetail: "",
        });
      }
    }
  }
  return rows;
}

function ObjectRefLink({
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
        gap: 5,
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

export function EnvVolumesTab({ detail, onCopy, onNavigateObject }: KubeDetailTabProps) {
  const { section, allClosed, toggleAll } = useSections("k8s-detail.pod-env-volumes", SECTIONS);
  const search = useSearch();
  const [revealedState, setRevealedState] = useState<{ scope: string; keys: string[] }>({
    scope: detail.id,
    keys: [],
  });
  const revealed = revealedState.scope === detail.id ? revealedState.keys : [];
  const setRevealed = (next: string[] | ((prev: string[]) => string[])) => {
    setRevealedState((prev) => {
      const base = prev.scope === detail.id ? prev.keys : [];
      return { scope: detail.id, keys: typeof next === "function" ? next(base) : next };
    });
  };

  const spec = useMemo(() => asRecord(detail.object.spec), [detail.object]);
  const allContainers = useMemo(
    () => [
      ...asArray(spec.initContainers).map(asRecord),
      ...asArray(spec.containers).map(asRecord),
      ...asArray(spec.ephemeralContainers).map(asRecord),
    ],
    [spec],
  );

  const volumeRows = useMemo(() => {
    const mountsByVol = new Map<string, string[]>();
    for (const c of allContainers) {
      const cName = asString(c.name) || "(unnamed)";
      for (const raw of asArray(c.volumeMounts)) {
        const m = asRecord(raw);
        const volName = asString(m.name);
        if (!volName) continue;
        const path = asString(m.mountPath);
        const subPath = asString(m.subPath);
        const mode = asBool(m.readOnly) ? "ro" : "rw";
        const entry = `${cName} → ${path}${subPath ? ` [${subPath}]` : ""} (${mode})`;
        const list = mountsByVol.get(volName);
        if (list) list.push(entry);
        else mountsByVol.set(volName, [entry]);
      }
    }
    return asArray(spec.volumes).map((raw, idx) => parseVolume(asRecord(raw), mountsByVol, idx));
  }, [allContainers, spec]);

  const allEnvRows = useMemo(() => collectEnvRows(allContainers), [allContainers]);

  const filteredEnv = useMemo(
    () =>
      allEnvRows.filter((row) =>
        search.matchAny(
          row.container,
          row.name,
          row.secret ? "" : row.value,
          row.sourceKind,
          row.sourceDetail,
          row.refName ?? "",
        ),
      ),
    [allEnvRows, search],
  );

  const secretKeys = useMemo(() => allEnvRows.filter((r) => r.secret).map((r) => r.key), [allEnvRows]);
  const allSecretsRevealed = secretKeys.length > 0 && secretKeys.every((key) => revealed.includes(key));

  const toggleReveal = (key: string) =>
    setRevealed((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));

  return (
    <div className="tab-stack">
      <div className="toolbar">
        <span className="spacer" />
        <CollapseAllButton allClosed={allClosed} onClick={toggleAll} />
      </div>

      <Section
        id="pod-volumes"
        title="Pod Volumes"
        extra={<span className="note dim">{volumeRows.length}</span>}
        {...section}
      >
        {volumeRows.length ? (
          <Table<VolumeRow>
            size="small"
            rowKey="key"
            pagination={false}
            dataSource={volumeRows}
            scroll={{ x: "max-content" }}
            columns={[
              {
                title: "Name",
                dataIndex: "name",
                width: 200,
                render: (v: string) => (
                  <span className="mono" style={{ color: "var(--paper)" }}>
                    {v}
                  </span>
                ),
              },
              {
                title: "Type",
                dataIndex: "type",
                width: 124,
                render: (v: string, row) => <Pill tone={row.tone}>{v}</Pill>,
              },
              {
                title: "Source Details",
                key: "source",
                render: (_, row) => (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    {row.refs.map((ref, idx) => (
                      <ObjectRefLink
                        key={`${ref.kind}:${ref.name}:${idx}`}
                        kind={ref.kind}
                        name={ref.name}
                        onClick={() => onNavigateObject(ref.kind, detail.namespace, ref.name)}
                      />
                    ))}
                    {row.detailText ? (
                      <span className="mono muted">{row.detailText}</span>
                    ) : row.refs.length === 0 ? (
                      <span className="dim">—</span>
                    ) : null}
                  </span>
                ),
              },
              {
                title: "Mounted By",
                dataIndex: "mountedBy",
                render: (mounts: string[]) =>
                  mounts.length ? (
                    <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                      {mounts.map((m) => (
                        <span key={m} className="mono dim">
                          {m}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <span className="dim">Not mounted</span>
                  ),
              },
            ]}
          />
        ) : (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No Pod volumes declared." />
        )}
      </Section>

      <Section
        id="pod-env"
        title="Environment Variables"
        extra={<span className="note dim">{allEnvRows.length}</span>}
        {...section}
      >
        <div className="toolbar" style={{ marginBottom: 12 }}>
          <SearchInput
            {...search.inputProps}
            placeholder="Filter variables, containers, or sources…"
            prefix={<SearchOutlined style={{ color: "var(--ash)" }} />}
            style={{ width: 320 }}
          />
          <span className="spacer" />
          <span className="dim" style={{ fontSize: 12 }}>
            {filteredEnv.length} of {allEnvRows.length}
          </span>
          {secretKeys.length > 0 ? (
            <Button
              size="small"
              icon={allSecretsRevealed ? <EyeInvisibleOutlined /> : <EyeOutlined />}
              onClick={() => setRevealed(allSecretsRevealed ? [] : secretKeys)}
            >
              {allSecretsRevealed ? "Hide secrets" : "Reveal secrets"}
            </Button>
          ) : null}
        </div>

        {filteredEnv.length ? (
          <Table<EnvVarRow>
            size="small"
            rowKey="key"
            pagination={filteredEnv.length > 100 ? { pageSize: 100, size: "small" } : false}
            dataSource={filteredEnv}
            scroll={{ x: "max-content" }}
            columns={[
              {
                title: "Container",
                dataIndex: "container",
                width: 140,
                render: (v: string) => <span className="mono dim">{search.highlight(v)}</span>,
              },
              {
                title: "Variable",
                dataIndex: "name",
                width: 220,
                render: (v: string) => (
                  <span className="mono" style={{ color: "var(--paper)" }}>
                    {search.highlight(v)}
                  </span>
                ),
              },
              {
                title: "Value",
                dataIndex: "value",
                render: (v: string, row) => {
                  const isHidden = row.secret && !revealed.includes(row.key);
                  return (
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <span
                        className={`mono env-val${isHidden ? " dim" : ""}`}
                        title={isHidden ? "Masked secret" : v}
                      >
                        {isHidden ? MASK : v ? search.highlight(v) : <span className="dim">(empty)</span>}
                      </span>
                      {row.secret ? (
                        <Tooltip title={isHidden ? "Reveal" : "Hide"}>
                          <Button
                            type="text"
                            size="small"
                            aria-label={isHidden ? `Reveal ${row.name}` : `Hide ${row.name}`}
                            icon={isHidden ? <EyeOutlined /> : <EyeInvisibleOutlined />}
                            onClick={() => toggleReveal(row.key)}
                          />
                        </Tooltip>
                      ) : null}
                    </span>
                  );
                },
              },
              {
                title: "Source",
                key: "source",
                width: 240,
                render: (_, row) => (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <Pill tone={row.sourceTone}>{row.sourceKind}</Pill>
                    {row.refKind && row.refName ? (
                      <ObjectRefLink
                        kind={row.refKind}
                        name={row.refName}
                        label={search.highlight(row.refName)}
                        onClick={() => onNavigateObject(row.refKind!, detail.namespace, row.refName!)}
                      />
                    ) : null}
                  </span>
                ),
              },
              {
                title: "",
                key: "actions",
                width: 48,
                align: "right",
                render: (_, row) => (
                  <Tooltip title={row.sourceKind === "literal" ? "Copy KEY=value" : "Copy reference"}>
                    <Button
                      type="text"
                      size="small"
                      aria-label={`Copy ${row.name}`}
                      icon={<CopyOutlined />}
                      onClick={() => onCopy(row.copyValue, row.name)}
                    />
                  </Tooltip>
                ),
              },
            ]}
          />
        ) : (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={
              allEnvRows.length
                ? "No environment variables match the current filter."
                : "No environment variables configured on this Pod."
            }
          />
        )}
      </Section>
    </div>
  );
}

export default EnvVolumesTab;
