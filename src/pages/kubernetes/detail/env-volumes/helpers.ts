import { asArray, asBool, asRecord, asString } from "../types";

export const MASK = "••••••••••••";
export const SECRET_NAME_RE =
  /(secret|password|passwd|token|api[_-]?key|private[_-]?key|credential|access[_-]?key|client[_-]?secret)/i;

export interface VolumeRefLink {
  kind: "ConfigMap" | "Secret" | "PVC";
  name: string;
}

export interface VolumeRow {
  key: string;
  name: string;
  type: string;
  tone: string;
  detailText: string;
  refs: VolumeRefLink[];
  mountedBy: string[];
}

export interface EnvVarRow {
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

function formatKeyItemsDetail(rec: Record<string, unknown>): string {
  const items = asArray(rec.items)
    .map((it) => asString(asRecord(it).key))
    .filter(Boolean);
  const optional = asBool(rec.optional);
  return [items.length ? `keys: ${items.join(", ")}` : "", optional ? "optional" : ""]
    .filter(Boolean)
    .join(" · ");
}

function parseProjectedVolume(
  rawProjected: unknown,
  name: string,
  index: number,
  mountedBy: string[],
): VolumeRow {
  const sources = asArray(asRecord(rawProjected).sources).map(asRecord);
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

export function parseVolume(
  vol: Record<string, unknown>,
  mountsByVol: Map<string, string[]>,
  index: number,
): VolumeRow {
  const name = asString(vol.name) || `volume-${index}`;
  const mountedBy = mountsByVol.get(name) ?? [];
  const key = `${name}-${index}`;

  if ("configMap" in vol && vol.configMap) {
    const cm = asRecord(vol.configMap);
    const cmName = asString(cm.name);
    return {
      key,
      name,
      type: "ConfigMap",
      tone: "teal",
      detailText: formatKeyItemsDetail(cm),
      refs: cmName ? [{ kind: "ConfigMap", name: cmName }] : [],
      mountedBy,
    };
  }

  if ("secret" in vol && vol.secret) {
    const sec = asRecord(vol.secret);
    const secName = asString(sec.secretName);
    return {
      key,
      name,
      type: "Secret",
      tone: "coral",
      detailText: formatKeyItemsDetail(sec),
      refs: secName ? [{ kind: "Secret", name: secName }] : [],
      mountedBy,
    };
  }

  if ("persistentVolumeClaim" in vol && vol.persistentVolumeClaim) {
    const pvc = asRecord(vol.persistentVolumeClaim);
    const claimName = asString(pvc.claimName);
    const ro = asBool(pvc.readOnly);
    return {
      key,
      name,
      type: "PVC",
      tone: "amber",
      detailText: ro ? "readOnly" : "",
      refs: claimName ? [{ kind: "PVC", name: claimName }] : [],
      mountedBy,
    };
  }

  if ("projected" in vol && vol.projected) {
    return parseProjectedVolume(vol.projected, name, index, mountedBy);
  }

  if ("emptyDir" in vol && vol.emptyDir) {
    const ed = asRecord(vol.emptyDir);
    const medium = asString(ed.medium);
    const limit = asString(ed.sizeLimit);
    const parts = [medium || "Node disk", limit ? `limit ${limit}` : ""].filter(Boolean);
    return {
      key,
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
      key,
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
      key,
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
      key,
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
      key,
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
    key,
    name,
    type: otherKey,
    tone: "neutral",
    detailText: JSON.stringify(vol[otherKey] ?? {}),
    refs: [],
    mountedBy,
  };
}

export function buildMountsByVolume(containers: Record<string, unknown>[]): Map<string, string[]> {
  const mountsByVol = new Map<string, string[]>();
  for (const c of containers) {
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
  return mountsByVol;
}

function collectContainerEnvFrom(cName: string, rawEnvFrom: unknown, rows: EnvVarRow[]) {
  for (const [idx, raw] of asArray(rawEnvFrom).entries()) {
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
}

function collectContainerEnv(cName: string, rawEnv: unknown, rows: EnvVarRow[]) {
  for (const [idx, raw] of asArray(rawEnv).entries()) {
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

export function collectEnvRows(containers: Record<string, unknown>[]): EnvVarRow[] {
  const rows: EnvVarRow[] = [];
  for (const container of containers) {
    const cName = asString(container.name) || "(unnamed)";
    collectContainerEnvFrom(cName, container.envFrom, rows);
    collectContainerEnv(cName, container.env, rows);
  }
  return rows;
}
