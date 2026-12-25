import { Alert, Descriptions, type DescriptionsProps, Empty, Table, Tooltip } from "antd";
import type { ColumnsType } from "antd/es/table";
import { useMemo } from "react";
import { Section, useSections } from "../../../components/Section";
import { Mono, Pill } from "../../../components/ui";
import type { KubeRelatedPvc } from "../../../types/kubernetes";
import { KubeKindIcon } from "../KubeKindIcon";
import { kindColor } from "../model";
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
 * Shared local helpers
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

function phaseTone(phase: string): string {
  switch (phase) {
    case "Bound":
    case "Available":
      return "green";
    case "Pending":
    case "Released":
      return "amber";
    case "Lost":
    case "Failed":
      return "coral";
    default:
      return "neutral";
  }
}

function reclaimTone(policy: string): string {
  if (policy === "Delete") return "amber";
  if (policy === "Retain") return "green";
  return "neutral";
}

const ACCESS_MODE_SHORT: Record<string, string> = {
  ReadWriteOnce: "RWO",
  ReadOnlyMany: "ROX",
  ReadWriteMany: "RWX",
  ReadWriteOncePod: "RWOP",
};

function AccessModePills({ modes, compact = false }: { modes: string[]; compact?: boolean }) {
  if (modes.length === 0) return <span className="dim">—</span>;
  return (
    <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
      {modes.map((mode) => {
        const short = ACCESS_MODE_SHORT[mode];
        if (compact && short) {
          return (
            <Tooltip key={mode} title={mode}>
              <span>
                <Pill tone="teal">{short}</Pill>
              </span>
            </Tooltip>
          );
        }
        return (
          <Pill key={mode} tone="teal">
            {mode}
          </Pill>
        );
      })}
    </div>
  );
}

interface PvBackendField {
  key: string;
  label: string;
  value: string;
  mono?: boolean;
}

interface PvBackendSummary {
  typeLabel: string;
  summary: string;
  fields: PvBackendField[];
}

const PV_NON_BACKEND_KEYS = new Set([
  "capacity",
  "accessModes",
  "claimRef",
  "persistentVolumeReclaimPolicy",
  "storageClassName",
  "volumeMode",
  "mountOptions",
  "nodeAffinity",
  "volumeAttributesClassName",
]);

function inspectPvBackend(spec: Record<string, unknown>): PvBackendSummary {
  const pushField = (fields: PvBackendField[], key: string, label: string, val: string, mono = true) => {
    if (val) fields.push({ key, label, value: val, mono });
  };

  if (spec.csi && typeof spec.csi === "object") {
    const csi = asRecord(spec.csi);
    const driver = asString(csi.driver);
    const handle = asString(csi.volumeHandle);
    const fsType = asString(csi.fsType);
    const readOnly = asBool(csi.readOnly);
    const attrs = asStringRecord(csi.volumeAttributes);
    const fields: PvBackendField[] = [];
    pushField(fields, "driver", "CSI Driver", driver);
    pushField(fields, "handle", "Volume Handle", handle);
    pushField(fields, "fsType", "Filesystem Type", fsType);
    if (readOnly != null) pushField(fields, "ro", "Read Only", String(readOnly));
    const attrPairs = Object.entries(attrs).map(([k, v]) => `${k}=${v}`);
    if (attrPairs.length > 0) {
      pushField(fields, "attrs", "Volume Attributes", attrPairs.join(", "));
    }
    return {
      typeLabel: "CSI",
      summary: [driver, handle].filter(Boolean).join(" · "),
      fields,
    };
  }

  if (spec.hostPath && typeof spec.hostPath === "object") {
    const hp = asRecord(spec.hostPath);
    const path = asString(hp.path);
    const hpType = asString(hp.type);
    const fields: PvBackendField[] = [];
    pushField(fields, "path", "Host Path", path);
    pushField(fields, "type", "Path Type", hpType);
    return {
      typeLabel: "hostPath",
      summary: path,
      fields,
    };
  }

  if (spec.nfs && typeof spec.nfs === "object") {
    const nfs = asRecord(spec.nfs);
    const server = asString(nfs.server);
    const path = asString(nfs.path);
    const readOnly = asBool(nfs.readOnly);
    const fields: PvBackendField[] = [];
    pushField(fields, "server", "NFS Server", server);
    pushField(fields, "path", "Export Path", path);
    if (readOnly != null) pushField(fields, "ro", "Read Only", String(readOnly));
    return {
      typeLabel: "NFS",
      summary: server && path ? `${server}:${path}` : server || path,
      fields,
    };
  }

  if (spec.local && typeof spec.local === "object") {
    const local = asRecord(spec.local);
    const path = asString(local.path);
    const fsType = asString(local.fsType);
    const fields: PvBackendField[] = [];
    pushField(fields, "path", "Local Node Path", path);
    pushField(fields, "fsType", "Filesystem Type", fsType);
    return {
      typeLabel: "Local",
      summary: path,
      fields,
    };
  }

  if (spec.awsElasticBlockStore && typeof spec.awsElasticBlockStore === "object") {
    const ebs = asRecord(spec.awsElasticBlockStore);
    const volumeID = asString(ebs.volumeID);
    const fsType = asString(ebs.fsType);
    const partition = asNumber(ebs.partition);
    const fields: PvBackendField[] = [];
    pushField(fields, "volumeID", "EBS Volume ID", volumeID);
    pushField(fields, "fsType", "Filesystem Type", fsType);
    if (partition != null) pushField(fields, "partition", "Partition", String(partition));
    return { typeLabel: "AWS EBS", summary: volumeID, fields };
  }

  if (spec.gcePersistentDisk && typeof spec.gcePersistentDisk === "object") {
    const gce = asRecord(spec.gcePersistentDisk);
    const pdName = asString(gce.pdName);
    const fsType = asString(gce.fsType);
    const fields: PvBackendField[] = [];
    pushField(fields, "pdName", "Persistent Disk", pdName);
    pushField(fields, "fsType", "Filesystem Type", fsType);
    return { typeLabel: "GCE Persistent Disk", summary: pdName, fields };
  }

  if (spec.azureDisk && typeof spec.azureDisk === "object") {
    const az = asRecord(spec.azureDisk);
    const diskName = asString(az.diskName);
    const diskURI = asString(az.diskURI);
    const fsType = asString(az.fsType);
    const fields: PvBackendField[] = [];
    pushField(fields, "diskName", "Disk Name", diskName);
    pushField(fields, "diskURI", "Disk URI", diskURI);
    pushField(fields, "fsType", "Filesystem Type", fsType);
    return { typeLabel: "Azure Disk", summary: diskName || diskURI, fields };
  }

  if (spec.azureFile && typeof spec.azureFile === "object") {
    const azf = asRecord(spec.azureFile);
    const shareName = asString(azf.shareName);
    const secretName = asString(azf.secretName);
    const fields: PvBackendField[] = [];
    pushField(fields, "shareName", "Share Name", shareName);
    pushField(fields, "secretName", "Credentials Secret", secretName);
    return { typeLabel: "Azure File", summary: shareName, fields };
  }

  // Generic fallback for any other Kubernetes PV plugin (iscsi, fc, rbd, cephfs, glusterfs, flexVolume, etc.)
  for (const [k, v] of Object.entries(spec)) {
    if (PV_NON_BACKEND_KEYS.has(k) || !v || typeof v !== "object" || Array.isArray(v)) continue;
    const rec = asRecord(v);
    const fields: PvBackendField[] = Object.entries(rec)
      .filter(([, fv]) => fv != null)
      .map(([fk, fv]) => ({
        key: fk,
        label: fk,
        value: typeof fv === "object" ? JSON.stringify(fv) : String(fv),
        mono: true,
      }));
    return {
      typeLabel: k,
      summary: fields[0]?.value ?? "",
      fields,
    };
  }

  return { typeLabel: "Unknown", summary: "", fields: [] };
}

/* ------------------------------------------------------------------ *
 * PvcBindingTab (PVC)
 * ------------------------------------------------------------------ */

const PVC_SECTIONS = ["pvc-binding", "pvc-backend", "pvc-diag"] as const;

export function PvcBindingTab({ detail, onNavigateObject }: KubeDetailTabProps) {
  const { section } = useSections("k8s.pvc.binding", PVC_SECTIONS);

  const parsed = useMemo(() => {
    const spec = asRecord(detail.object.spec);
    const status = asRecord(detail.object.status);
    const annotations = asStringRecord(asRecord(detail.object.metadata).annotations);

    const phase = asString(status.phase, "Pending");
    const volumeName = asString(spec.volumeName);
    const storageClassName =
      asString(spec.storageClassName) || annotations["volume.beta.kubernetes.io/storage-class"] || "";
    const requested = asString(asRecord(asRecord(spec.resources).requests).storage);
    const allocated = asString(asRecord(status.capacity).storage);
    const statusModes = asArray(status.accessModes)
      .map((m) => asString(m))
      .filter(Boolean);
    const specModes = asArray(spec.accessModes)
      .map((m) => asString(m))
      .filter(Boolean);
    const accessModes = statusModes.length > 0 ? statusModes : specModes;
    const volumeMode = asString(spec.volumeMode, "Filesystem");
    const pvcProvisioner =
      annotations["volume.kubernetes.io/storage-provisioner"] ||
      annotations["volume.beta.kubernetes.io/storage-provisioner"] ||
      "";

    const boundPv = detail.related.boundPv ? asRecord(detail.related.boundPv) : null;
    const pvSpec = boundPv ? asRecord(boundPv.spec) : null;
    const pvAnn = boundPv ? asStringRecord(asRecord(boundPv.metadata).annotations) : {};
    const reclaimPolicy = pvSpec ? asString(pvSpec.persistentVolumeReclaimPolicy) : "";
    const provisioner = pvcProvisioner || pvAnn["pv.kubernetes.io/provisioned-by"] || "";
    const backend = pvSpec ? inspectPvBackend(pvSpec) : null;

    const warnings = detail.events.filter((ev) => ev.type === "Warning");
    const latestWarning =
      warnings.length > 0
        ? [...warnings].sort((a, b) => {
            const ta = a.lastSeen ? new Date(a.lastSeen).getTime() : 0;
            const tb = b.lastSeen ? new Date(b.lastSeen).getTime() : 0;
            return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
          })[0]
        : null;

    return {
      phase,
      volumeName,
      storageClassName,
      requested,
      allocated,
      accessModes,
      volumeMode,
      reclaimPolicy,
      provisioner,
      backend,
      latestWarning,
    };
  }, [detail.object, detail.related.boundPv, detail.events]);

  const isBound = parsed.phase === "Bound" && Boolean(parsed.volumeName);

  if (!isBound) {
    const diagItems: DescriptionsProps["items"] = [
      {
        key: "phase",
        label: "Phase",
        children: <Pill tone={phaseTone(parsed.phase)}>{parsed.phase}</Pill>,
      },
      {
        key: "requested",
        label: "Requested Storage",
        children: <Mono>{parsed.requested || "—"}</Mono>,
      },
      {
        key: "sc",
        label: "Requested StorageClass",
        children: parsed.storageClassName ? (
          <ObjectLink
            kind="StorageClass"
            namespace={null}
            name={parsed.storageClassName}
            onNavigate={onNavigateObject}
          />
        ) : (
          <span className="dim">Cluster default StorageClass</span>
        ),
      },
      {
        key: "modes",
        label: "Access Modes",
        children: <AccessModePills modes={parsed.accessModes} />,
      },
      {
        key: "mode",
        label: "Volume Mode",
        children: <Mono>{parsed.volumeMode}</Mono>,
      },
      ...(parsed.latestWarning
        ? [
            {
              key: "warning",
              label: "Latest Warning Event",
              children: (
                <span className="mono" style={{ color: "var(--amber)" }}>
                  {parsed.latestWarning.reason}: {parsed.latestWarning.message}
                </span>
              ),
            },
          ]
        : []),
    ];

    return (
      <div className="tab-stack">
        <Alert
          type={parsed.phase === "Lost" ? "error" : "warning"}
          showIcon
          title={`PersistentVolumeClaim is ${parsed.phase} (Unbound)`}
          description={
            parsed.latestWarning
              ? `${parsed.latestWarning.reason}: ${parsed.latestWarning.message}`
              : "This claim is not currently bound to a PersistentVolume. Verify the requested StorageClass exists and has available capacity."
          }
        />
        <Section id="pvc-diag" title="Binding Diagnostics" {...section}>
          <Descriptions column={1} size="small" bordered items={diagItems} />
        </Section>
      </div>
    );
  }

  const bindingItems: DescriptionsProps["items"] = [
    {
      key: "status",
      label: "Status",
      children: <Pill tone="green">Bound</Pill>,
    },
    {
      key: "pv",
      label: "PersistentVolume",
      children: (
        <ObjectLink kind="PV" namespace={null} name={parsed.volumeName} onNavigate={onNavigateObject} />
      ),
    },
    {
      key: "sc",
      label: "StorageClass",
      children: parsed.storageClassName ? (
        <ObjectLink
          kind="StorageClass"
          namespace={null}
          name={parsed.storageClassName}
          onNavigate={onNavigateObject}
        />
      ) : (
        <span className="dim">None (static binding)</span>
      ),
    },
    {
      key: "capacity",
      label: "Capacity (Allocated / Requested)",
      children: (
        <Mono>
          {parsed.allocated || parsed.requested || "—"} / {parsed.requested || "—"}
        </Mono>
      ),
    },
    {
      key: "modes",
      label: "Access Modes",
      children: <AccessModePills modes={parsed.accessModes} />,
    },
    {
      key: "volumeMode",
      label: "Volume Mode",
      children: <Mono>{parsed.volumeMode}</Mono>,
    },
    ...(parsed.reclaimPolicy
      ? [
          {
            key: "reclaim",
            label: "Reclaim Policy",
            children: <Pill tone={reclaimTone(parsed.reclaimPolicy)}>{parsed.reclaimPolicy}</Pill>,
          },
        ]
      : []),
    ...(parsed.provisioner
      ? [
          {
            key: "provisioner",
            label: "Provisioner",
            children: <Mono>{parsed.provisioner}</Mono>,
          },
        ]
      : []),
    ...(parsed.backend && parsed.backend.typeLabel !== "Unknown"
      ? [
          {
            key: "backend",
            label: "Backend Source",
            children: (
              <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <Pill tone="teal">{parsed.backend.typeLabel}</Pill>
                {parsed.backend.summary ? <Mono>{parsed.backend.summary}</Mono> : null}
              </span>
            ),
          },
        ]
      : []),
  ];

  return (
    <div className="tab-stack">
      <Section id="pvc-binding" title="Bound PersistentVolume Details" {...section}>
        <Descriptions column={1} size="small" bordered items={bindingItems} />
      </Section>

      {parsed.backend && parsed.backend.fields.length > 0 ? (
        <Section
          id="pvc-backend"
          title="Backing Storage Source"
          {...section}
          extra={<Pill tone="teal">{parsed.backend.typeLabel}</Pill>}
        >
          <Descriptions
            column={1}
            size="small"
            bordered
            items={parsed.backend.fields.map((f) => ({
              key: f.key,
              label: f.label,
              children: f.mono ? <Mono>{f.value}</Mono> : f.value,
            }))}
          />
        </Section>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * PvSourceTab (PV)
 * ------------------------------------------------------------------ */

const PV_SECTIONS = ["pv-source", "pv-binding", "pv-affinity"] as const;

function parseNodeAffinityTerms(rawAffinity: unknown): string[][] {
  const affinity = asRecord(rawAffinity);
  const required = asRecord(affinity.required);
  const terms = asArray(required.nodeSelectorTerms);
  const out: string[][] = [];

  for (const rawTerm of terms) {
    const term = asRecord(rawTerm);
    const exprs: string[] = [];
    for (const rawExpr of [...asArray(term.matchExpressions), ...asArray(term.matchFields)]) {
      const expr = asRecord(rawExpr);
      const key = asString(expr.key);
      const op = asString(expr.operator);
      const vals = asArray(expr.values)
        .map((v) => asString(v))
        .filter(Boolean);
      if (key && op) {
        exprs.push(vals.length > 0 ? `${key} ${op} [${vals.join(", ")}]` : `${key} ${op}`);
      }
    }
    if (exprs.length > 0) out.push(exprs);
  }
  return out;
}

export function PvSourceTab({ detail, onNavigateObject }: KubeDetailTabProps) {
  const { section } = useSections("k8s.pv.source", PV_SECTIONS);

  const parsed = useMemo(() => {
    const spec = asRecord(detail.object.spec);
    const annotations = asStringRecord(asRecord(detail.object.metadata).annotations);
    const claimRef = asRecord(spec.claimRef);

    return {
      backend: inspectPvBackend(spec),
      provisioner: annotations["pv.kubernetes.io/provisioned-by"] || "",
      mountOptions: asArray(spec.mountOptions)
        .map((o) => asString(o))
        .filter(Boolean),
      nodeAffinityTerms: parseNodeAffinityTerms(spec.nodeAffinity),
      claimName: asString(claimRef.name),
      claimNamespace: asString(claimRef.namespace),
      storageClassName: asString(spec.storageClassName),
      capacity: asString(asRecord(spec.capacity).storage),
      accessModes: asArray(spec.accessModes)
        .map((m) => asString(m))
        .filter(Boolean),
      volumeMode: asString(spec.volumeMode, "Filesystem"),
      reclaimPolicy: asString(spec.persistentVolumeReclaimPolicy),
    };
  }, [detail.object]);

  const backendItems: DescriptionsProps["items"] = [
    {
      key: "driver",
      label: "Backend Type",
      children: (
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <Pill tone="teal">{parsed.backend.typeLabel}</Pill>
          {parsed.provisioner ? <span className="mono dim">({parsed.provisioner})</span> : null}
        </span>
      ),
    },
    ...parsed.backend.fields.map((f) => ({
      key: f.key,
      label: f.label,
      children: f.mono ? <Mono>{f.value}</Mono> : f.value,
    })),
    {
      key: "mountOptions",
      label: "Mount Options",
      children:
        parsed.mountOptions.length > 0 ? (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {parsed.mountOptions.map((opt) => (
              <Pill key={opt} tone="neutral">
                <Mono>{opt}</Mono>
              </Pill>
            ))}
          </div>
        ) : (
          <span className="dim">None</span>
        ),
    },
  ];

  const bindingItems: DescriptionsProps["items"] = [
    {
      key: "claimRef",
      label: "Claim Ref (PVC)",
      children: parsed.claimName ? (
        <ObjectLink
          kind="PVC"
          namespace={parsed.claimNamespace || null}
          name={parsed.claimName}
          label={parsed.claimNamespace ? `${parsed.claimNamespace} / ${parsed.claimName}` : parsed.claimName}
          onNavigate={onNavigateObject}
        />
      ) : (
        <span className="dim">Unbound (no claimRef)</span>
      ),
    },
    {
      key: "storageClass",
      label: "StorageClass",
      children: parsed.storageClassName ? (
        <ObjectLink
          kind="StorageClass"
          namespace={null}
          name={parsed.storageClassName}
          onNavigate={onNavigateObject}
        />
      ) : (
        <span className="dim">None</span>
      ),
    },
    {
      key: "capacity",
      label: "Capacity",
      children: <Mono>{parsed.capacity || "—"}</Mono>,
    },
    {
      key: "accessModes",
      label: "Access Modes",
      children: <AccessModePills modes={parsed.accessModes} />,
    },
    {
      key: "volumeMode",
      label: "Volume Mode",
      children: <Mono>{parsed.volumeMode}</Mono>,
    },
    {
      key: "reclaim",
      label: "Reclaim Policy",
      children: parsed.reclaimPolicy ? (
        <Pill tone={reclaimTone(parsed.reclaimPolicy)}>{parsed.reclaimPolicy}</Pill>
      ) : (
        <span className="dim">—</span>
      ),
    },
  ];

  return (
    <div className="tab-stack">
      <Section id="pv-source" title="Storage Backend Source" {...section}>
        <Descriptions column={1} size="small" bordered items={backendItems} />
      </Section>

      <Section id="pv-binding" title="Claim & StorageClass" {...section}>
        <Descriptions column={1} size="small" bordered items={bindingItems} />
      </Section>

      <Section
        id="pv-affinity"
        title="Node Affinity"
        {...section}
        extra={
          <span className="dim note">
            {parsed.nodeAffinityTerms.length} term{parsed.nodeAffinityTerms.length === 1 ? "" : "s"}
          </span>
        }
      >
        {parsed.nodeAffinityTerms.length === 0 ? (
          <span className="dim">None — volume can be attached from any eligible node.</span>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {parsed.nodeAffinityTerms.map((term, ti) => (
              <div
                key={ti}
                className="card subtle"
                style={{ padding: 10, display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}
              >
                <span className="dim mono" style={{ fontSize: 11 }}>
                  TERM #{ti + 1}
                </span>
                {term.map((expr) => (
                  <Pill key={expr} tone="teal">
                    <Mono>{expr}</Mono>
                  </Pill>
                ))}
              </div>
            ))}
          </div>
        )}
      </Section>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * StorageClassClaimsTab (StorageClass)
 * ------------------------------------------------------------------ */

export function StorageClassClaimsTab({ detail, onNavigateObject }: KubeDetailTabProps) {
  const pvcs = detail.related.pvcs;
  const boundCount = pvcs.filter((p) => p.phase === "Bound").length;

  const columns: ColumnsType<KubeRelatedPvc> = [
    {
      title: "Namespace",
      dataIndex: "namespace",
      width: 160,
      render: (value: string) => <span className="mono dim">{value}</span>,
    },
    {
      title: "PVC",
      dataIndex: "name",
      render: (_, row) => (
        <ObjectLink kind="PVC" namespace={row.namespace} name={row.name} onNavigate={onNavigateObject} />
      ),
    },
    {
      title: "Phase",
      dataIndex: "phase",
      width: 110,
      render: (value: string) => <Pill tone={phaseTone(value)}>{value || "Unknown"}</Pill>,
    },
    {
      title: "Capacity",
      key: "capacity",
      width: 130,
      render: (_, row) => {
        const display = row.capacity || row.requested;
        if (!display) return <span className="dim">—</span>;
        return (
          <Mono>
            {display}
            {row.capacity && row.requested && row.capacity !== row.requested ? (
              <span className="dim"> (req {row.requested})</span>
            ) : null}
          </Mono>
        );
      },
    },
    {
      title: "Access Modes",
      dataIndex: "accessModes",
      width: 140,
      render: (modes: string[]) => <AccessModePills modes={modes} compact />,
    },
    {
      title: "Bound PV",
      dataIndex: "volumeName",
      render: (volumeName: string | null) =>
        volumeName ? (
          <ObjectLink kind="PV" namespace={null} name={volumeName} onNavigate={onNavigateObject} />
        ) : (
          <span className="dim">—</span>
        ),
    },
  ];

  return (
    <div className="card">
      <div className="card-head" style={{ marginBottom: 12 }}>
        <h3 className="section-title">Provisioned Claims &amp; Volumes</h3>
        <span className="dim note">
          {pvcs.length} claim{pvcs.length === 1 ? "" : "s"}
          {pvcs.length > 0 ? ` · ${boundCount} bound` : ""}
        </span>
      </div>
      <Table<KubeRelatedPvc>
        size="small"
        rowKey={(row) => `${row.namespace}/${row.name}`}
        pagination={false}
        dataSource={pvcs}
        columns={columns}
        scroll={{ x: "max-content" }}
        locale={{
          emptyText: <Empty description="No PersistentVolumeClaims reference this StorageClass" />,
        }}
      />
    </div>
  );
}
