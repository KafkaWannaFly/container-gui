import { formatBinaryBytes } from "../formatting";
import { asBool, asRecord, asString, asStringRecord } from "../types";
import type { HeaderStat, StatsBuilder, StatsContext } from "./types";

function buildConfigMapStats({ detail, obj }: StatsContext): HeaderStat[] {
  const data = asStringRecord(obj.data);
  const binaryData = asStringRecord(obj.binaryData);
  const dataKeys = Object.keys(data);
  const binKeys = Object.keys(binaryData);
  let totalBytes = 0;
  for (const v of Object.values(data)) totalBytes += new TextEncoder().encode(v).length;
  for (const v of Object.values(binaryData)) totalBytes += Math.floor((v.length * 3) / 4);
  const consumers = detail.related.consumers;
  return [
    {
      k: "Keys",
      v: String(dataKeys.length + binKeys.length),
      small: `${dataKeys.length} data · ${binKeys.length} binaryData`,
      tip: "Total text and binary entries in this ConfigMap.",
    },
    {
      k: "Total Size",
      v: formatBinaryBytes(totalBytes),
      small: "1 MiB API limit",
      tip: "Approximate payload size of all keys.",
    },
    {
      k: "Immutable",
      v: String(asBool(obj.immutable) === true),
      small: asBool(obj.immutable) ? "read-only" : "live updates allowed",
      tip: "Whether updates to data keys are blocked.",
    },
    {
      k: "Used By",
      v: `${consumers.length}`,
      small: consumers.length ? "active reference(s)" : "unused",
      tip: "Workloads and Pods referencing this ConfigMap.",
    },
  ];
}

function buildSecretStats({ detail, obj }: StatsContext): HeaderStat[] {
  const secType = asString(obj.type, "Opaque");
  const shortType = secType.startsWith("kubernetes.io/") ? secType.slice("kubernetes.io/".length) : secType;
  const dataKeys = [...Object.keys(asRecord(obj.data)), ...Object.keys(asRecord(obj.stringData))];
  const consumers = detail.related.consumers;
  return [
    {
      k: "Type",
      v: shortType,
      small: secType !== shortType ? secType : "key-value secret",
      tip: "Kubernetes Secret type.",
    },
    {
      k: "Keys",
      v: String(dataKeys.length),
      small: dataKeys.slice(0, 3).join(" · ") || "empty",
      tip: "Number of keys stored in this Secret.",
    },
    {
      k: "Immutable",
      v: String(asBool(obj.immutable) === true),
      small: asBool(obj.immutable) ? "read-only" : "mutable",
      tip: "Whether updates to Secret data are blocked.",
    },
    {
      k: "Used By",
      v: `${consumers.length}`,
      small: consumers.length ? "active reference(s)" : "unused",
      tip: "Workloads, Ingresses, or ServiceAccounts referencing this Secret.",
    },
  ];
}

export const CONFIG_STATS_BUILDERS: Record<string, StatsBuilder> = {
  ConfigMap: buildConfigMapStats,
  Secret: buildSecretStats,
};
