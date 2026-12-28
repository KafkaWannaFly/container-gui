import { relativeAge } from "../../model";
import { abbreviateAccessMode, toneColor } from "../formatting";
import { asArray, asBool, asRecord, asString } from "../types";
import type { HeaderStat, StatsBuilder, StatsContext } from "./types";

function buildPvcStats({ detail, spec, status, state }: StatsContext): HeaderStat[] {
  const phase = asString(status.phase, "Pending");
  const allocated = asString(asRecord(status.capacity).storage);
  const requested = asString(asRecord(asRecord(spec.resources).requests).storage, "—");
  const modes = asArray(status.accessModes).length
    ? asArray(status.accessModes).map((m) => asString(m))
    : asArray(spec.accessModes).map((m) => asString(m));
  const scName = asString(spec.storageClassName, "default");
  const consumers = detail.related.consumers;
  return [
    {
      k: "Status",
      v: phase,
      small: phase === "Bound" ? "healthy" : "unbound",
      color: toneColor(state.tone),
      tip: "Current binding phase of this PersistentVolumeClaim.",
    },
    {
      k: allocated ? "Capacity" : "Requested",
      v: allocated || requested,
      small: allocated ? `requested ${requested}` : "0 B allocated",
      tip: "Allocated storage capacity versus requested size.",
    },
    {
      k: "Access Modes",
      v: modes.map(abbreviateAccessMode).join(", ") || "—",
      small: modes.join(", ") || "—",
      tip: "Supported volume read/write mounting modes.",
    },
    {
      k: "StorageClass",
      v: scName,
      small: asString(spec.volumeName) ? "bound PV" : phase === "Pending" ? "awaiting PV" : undefined,
      tip: "StorageClass used to provision this claim.",
    },
    {
      k: "Mounted By",
      v: `${consumers.length} pod${consumers.length === 1 ? "" : "s"}`,
      small: consumers[0]?.name ?? "unused",
      tip: "Pods currently mounting this claim.",
    },
  ];
}

function buildPvStats({ spec, status, createdAt, state }: StatsContext): HeaderStat[] {
  const phase = asString(status.phase, "Available");
  const claimRef = asRecord(spec.claimRef);
  const claimLabel = claimRef.name
    ? `${asString(claimRef.namespace)}/${asString(claimRef.name)}`
    : "unclaimed";
  const capacity = asString(asRecord(spec.capacity).storage, "—");
  const modes = asArray(spec.accessModes).map((m) => asString(m));
  const reclaim = asString(spec.persistentVolumeReclaimPolicy, "—");
  const scName = asString(spec.storageClassName, "—");
  return [
    {
      k: "Phase",
      v: phase,
      small: claimLabel,
      color: toneColor(state.tone),
      tip: "Current PersistentVolume phase and bound claim.",
    },
    {
      k: "Capacity",
      v: capacity,
      small: asString(spec.volumeMode, "Filesystem"),
      tip: "Total storage capacity and volume mode.",
    },
    {
      k: "Reclaim Policy",
      v: reclaim,
      small: reclaim === "Delete" ? "auto-removed on release" : "retained on release",
      tip: "What happens to the backing volume when its PVC is deleted.",
    },
    {
      k: "Access Modes",
      v: modes.map(abbreviateAccessMode).join(", ") || "—",
      small: modes.join(", ") || "—",
      tip: "Supported volume access modes.",
    },
    {
      k: "StorageClass",
      v: scName,
      small: `age ${relativeAge(createdAt)}`,
      tip: "StorageClass associated with this PersistentVolume.",
    },
  ];
}

function buildStorageClassStats({ obj, annotations }: StatsContext): HeaderStat[] {
  const isDefault =
    annotations["storageclass.kubernetes.io/is-default-class"] === "true" ||
    annotations["storageclass.beta.kubernetes.io/is-default-class"] === "true";
  const provisioner = asString(obj.provisioner, "—");
  const shortProv = provisioner.includes("/") ? (provisioner.split("/").pop() ?? provisioner) : provisioner;
  const expansion = asBool(obj.allowVolumeExpansion) === true;
  return [
    {
      k: "Default Class",
      v: isDefault ? "Yes" : "No",
      small: isDefault ? "is-default-class=true" : "explicit selection",
      color: isDefault ? "var(--green)" : undefined,
      tip: "Whether PVCs without a storageClassName use this class.",
    },
    {
      k: "Provisioner",
      v: shortProv,
      small: provisioner !== shortProv ? provisioner : undefined,
      tip: "Volume plugin or CSI driver provisioning storage.",
    },
    {
      k: "Reclaim Policy",
      v: asString(obj.reclaimPolicy, "Delete"),
      small: "default for new PVs",
      tip: "Reclaim policy assigned to dynamically provisioned PVs.",
    },
    {
      k: "Binding Mode",
      v: asString(obj.volumeBindingMode, "Immediate"),
      small:
        asString(obj.volumeBindingMode) === "WaitForFirstConsumer"
          ? "binds on Pod schedule"
          : "binds on create",
      tip: "When dynamic volume provisioning and binding happen.",
    },
    {
      k: "Expansion",
      v: expansion ? "Allowed" : "Disabled",
      small: `allowVolumeExpansion: ${expansion}`,
      tip: "Whether PVCs using this class can be resized.",
    },
  ];
}

export const STORAGE_STATS_BUILDERS: Record<string, StatsBuilder> = {
  PVC: buildPvcStats,
  PV: buildPvStats,
  StorageClass: buildStorageClassStats,
};
