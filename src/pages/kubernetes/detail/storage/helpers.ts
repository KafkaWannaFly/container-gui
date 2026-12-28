import type { KubeObjectDetail } from "../../../../types/kubernetes";
import { asArray, asBool, asNumber, asRecord, asString, asStringRecord } from "../types";

export function phaseTone(phase: string): string {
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

export function reclaimTone(policy: string): string {
  if (policy === "Delete") return "amber";
  if (policy === "Retain") return "green";
  return "neutral";
}

export const ACCESS_MODE_SHORT: Record<string, string> = {
  ReadWriteOnce: "RWO",
  ReadOnlyMany: "ROX",
  ReadWriteMany: "RWX",
  ReadWriteOncePod: "RWOP",
};

export interface PvBackendField {
  key: string;
  label: string;
  value: string;
  mono?: boolean;
}

export interface PvBackendSummary {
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

function pushField(fields: PvBackendField[], key: string, label: string, val: string, mono = true) {
  if (val) fields.push({ key, label, value: val, mono });
}

function inspectCsiBackend(raw: unknown): PvBackendSummary {
  const csi = asRecord(raw);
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

function inspectFallbackBackend(spec: Record<string, unknown>): PvBackendSummary {
  // Generic fallback for any other Kubernetes PV plugin (iscsi, fc, rbd, cephfs, glusterfs, flexVolume, etc.)
  for (const [k, v] of Object.entries(spec)) {
    if (PV_NON_BACKEND_KEYS.has(k) || !v || typeof v !== "object" || Array.isArray(v)) continue;
    const rec = asRecord(v);
    const fields: PvBackendField[] = Object.entries(rec)
      .filter(([, fv]) => fv != null)
      .map(([fk, fv]) => ({
        key: fk,
        label: fk,
        value:
          typeof fv === "string"
            ? fv
            : typeof fv === "number" || typeof fv === "boolean" || typeof fv === "bigint"
              ? String(fv)
              : JSON.stringify(fv),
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

export function inspectPvBackend(spec: Record<string, unknown>): PvBackendSummary {
  if (spec.csi && typeof spec.csi === "object") {
    return inspectCsiBackend(spec.csi);
  }

  if (spec.hostPath && typeof spec.hostPath === "object") {
    const hp = asRecord(spec.hostPath);
    const path = asString(hp.path);
    const hpType = asString(hp.type);
    const fields: PvBackendField[] = [];
    pushField(fields, "path", "Host Path", path);
    pushField(fields, "type", "Path Type", hpType);
    return { typeLabel: "hostPath", summary: path, fields };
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
    return { typeLabel: "Local", summary: path, fields };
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

  return inspectFallbackBackend(spec);
}

export function parseNodeAffinityTerms(rawAffinity: unknown): string[][] {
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

export interface ParsedPvcBinding {
  phase: string;
  volumeName: string;
  storageClassName: string;
  requested: string;
  allocated: string;
  accessModes: string[];
  volumeMode: string;
  reclaimPolicy: string;
  provisioner: string;
  backend: PvBackendSummary | null;
  latestWarning: KubeObjectDetail["events"][number] | null;
}

export function parsePvcBinding(
  object: Record<string, unknown>,
  rawBoundPv: unknown,
  events: KubeObjectDetail["events"],
): ParsedPvcBinding {
  const spec = asRecord(object.spec);
  const status = asRecord(object.status);
  const annotations = asStringRecord(asRecord(object.metadata).annotations);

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

  const boundPv = rawBoundPv ? asRecord(rawBoundPv) : null;
  const pvSpec = boundPv ? asRecord(boundPv.spec) : null;
  const pvAnn = boundPv ? asStringRecord(asRecord(boundPv.metadata).annotations) : {};
  const reclaimPolicy = pvSpec ? asString(pvSpec.persistentVolumeReclaimPolicy) : "";
  const provisioner = pvcProvisioner || pvAnn["pv.kubernetes.io/provisioned-by"] || "";
  const backend = pvSpec ? inspectPvBackend(pvSpec) : null;

  const warnings = events.filter((ev) => ev.type === "Warning");
  const latestWarning =
    warnings.length > 0
      ? ([...warnings].toSorted((a, b) => {
          const ta = a.lastSeen ? new Date(a.lastSeen).getTime() : 0;
          const tb = b.lastSeen ? new Date(b.lastSeen).getTime() : 0;
          return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
        })[0] ?? null)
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
}

export interface ParsedPvSource {
  backend: PvBackendSummary;
  provisioner: string;
  mountOptions: string[];
  nodeAffinityTerms: string[][];
  claimName: string;
  claimNamespace: string;
  storageClassName: string;
  capacity: string;
  accessModes: string[];
  volumeMode: string;
  reclaimPolicy: string;
}

export function parsePvSource(object: Record<string, unknown>): ParsedPvSource {
  const spec = asRecord(object.spec);
  const annotations = asStringRecord(asRecord(object.metadata).annotations);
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
}
