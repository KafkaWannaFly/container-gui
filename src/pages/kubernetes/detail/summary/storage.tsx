import { Mono, Pill } from "../../../../components/ui";
import { KubeObjectLink as ObjectRefLink } from "../KubeObjectLink";
import { abbreviateAccessMode } from "../model";
import { asArray, asBool, asRecord, asString } from "../types";
import type { SummaryBuilder, SummaryContext } from "./types";

function buildPvcSummary({ spec, status, dash, onNavigate, push }: SummaryContext): void {
  const phase = asString(status.phase, "Pending");
  const pvName = asString(spec.volumeName);
  const scName = asString(spec.storageClassName);
  const modes = asArray(status.accessModes).length
    ? asArray(status.accessModes).map((m) => asString(m))
    : asArray(spec.accessModes).map((m) => asString(m));
  const allocated = asString(asRecord(status.capacity).storage);
  const requested = asString(asRecord(asRecord(spec.resources).requests).storage);
  push(
    "status",
    "Status",
    <Pill tone={phase === "Bound" ? "green" : phase === "Pending" ? "amber" : "coral"}>{phase}</Pill>,
  );
  push(
    "pv",
    "Bound PersistentVolume",
    pvName ? (
      <ObjectRefLink kind="PV" namespace={null} name={pvName} onNavigate={onNavigate} />
    ) : (
      <span className="dim">None</span>
    ),
  );
  push(
    "sc",
    "StorageClass",
    scName ? (
      <ObjectRefLink kind="StorageClass" namespace={null} name={scName} onNavigate={onNavigate} />
    ) : (
      <span className="dim">default</span>
    ),
  );
  push(
    "cap",
    "Capacity / Requested",
    <Mono>
      {allocated || "—"} / {requested || "—"}
    </Mono>,
  );
  push("volMode", "Volume Mode", asString(spec.volumeMode, "Filesystem"));
  push(
    "access",
    "Access Modes",
    modes.length ? (
      <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
        {modes.map((m) => (
          <Pill key={m} tone="teal">
            {m} ({abbreviateAccessMode(m)})
          </Pill>
        ))}
      </span>
    ) : (
      dash
    ),
  );
}

function buildPvSummary({ spec, dash, onNavigate, push }: SummaryContext): void {
  const claimRef = asRecord(spec.claimRef);
  const scName = asString(spec.storageClassName);
  const reclaim = asString(spec.persistentVolumeReclaimPolicy, "—");
  const modes = asArray(spec.accessModes).map((m) => asString(m));
  push("scope", "Scope", <Pill tone="neutral">Cluster-scoped</Pill>);
  push(
    "claim",
    "Claim Ref",
    claimRef.name ? (
      <ObjectRefLink
        kind="PVC"
        namespace={asString(claimRef.namespace)}
        name={asString(claimRef.name)}
        label={`${asString(claimRef.namespace)} / ${asString(claimRef.name)}`}
        onNavigate={onNavigate}
      />
    ) : (
      <span className="dim">Unclaimed</span>
    ),
  );
  push(
    "sc",
    "StorageClass",
    scName ? (
      <ObjectRefLink kind="StorageClass" namespace={null} name={scName} onNavigate={onNavigate} />
    ) : (
      dash
    ),
  );
  push(
    "reclaim",
    "Reclaim Policy",
    <Pill tone={reclaim === "Delete" ? "amber" : reclaim === "Retain" ? "green" : "neutral"}>{reclaim}</Pill>,
  );
  push("volMode", "Volume Mode", asString(spec.volumeMode, "Filesystem"));
  push("access", "Access Modes", <Mono>{modes.join(", ") || "—"}</Mono>);
}

function buildStorageClassSummary({ obj, annotations, push }: SummaryContext): void {
  const isDefault =
    annotations["storageclass.kubernetes.io/is-default-class"] === "true" ||
    annotations["storageclass.beta.kubernetes.io/is-default-class"] === "true";
  push("scope", "Scope", <Pill tone="neutral">Cluster-scoped</Pill>);
  push(
    "default",
    "Default Class",
    <Pill tone={isDefault ? "green" : "neutral"}>{isDefault ? "Yes" : "No"}</Pill>,
  );
  push("prov", "Provisioner", <Mono>{asString(obj.provisioner, "—")}</Mono>);
  push("reclaim", "Reclaim Policy", asString(obj.reclaimPolicy, "Delete"));
  push("binding", "Volume Binding Mode", asString(obj.volumeBindingMode, "Immediate"));
  push("expand", "Allow Volume Expansion", String(asBool(obj.allowVolumeExpansion) === true));
}

export const STORAGE_SUMMARY_BUILDERS: Record<string, SummaryBuilder> = {
  PVC: buildPvcSummary,
  PV: buildPvSummary,
  StorageClass: buildStorageClassSummary,
};
