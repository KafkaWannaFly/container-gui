import { Empty, Table } from "antd";
import { useMemo } from "react";
import { CollapseAllButton, Section, useSections } from "../../../components/Section";
import { Mono, Pill } from "../../../components/ui";
import type { KubeRelatedPvc } from "../../../types/kubernetes";
import { KubeObjectLink as ObjectLink } from "./KubeObjectLink";
import { stateTone } from "./model";
import { asArray, asRecord, asString, asStringRecord, type KubeDetailTabProps } from "./types";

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
