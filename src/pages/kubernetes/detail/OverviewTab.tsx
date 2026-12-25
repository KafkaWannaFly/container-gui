import { Alert, Button, Descriptions, type DescriptionsProps, Table, Tooltip } from "antd";
import type { ReactNode } from "react";
import { CopyOutlined, InfoCircleOutlined } from "../../../components/icons";
import { CollapseAllButton, Section, useSections } from "../../../components/Section";
import { Mono, Pill } from "../../../components/ui";
import { compactDuration, localTime } from "../../../lib/format";
import type { KubeObjectDetail } from "../../../types/kubernetes";
import { KubeKindIcon } from "../KubeKindIcon";
import { isClusterScopedKind, kindColor, kindLabel, normalizeKubeKind, relativeAge } from "../model";
import { abbreviateAccessMode, describeCron, diagnosticBanner, formatSelector } from "./model";
import {
  asArray,
  asBool,
  asNumber,
  asRecord,
  asString,
  asStringRecord,
  type KubeDetailTabProps,
} from "./types";

const OVERVIEW_SECTIONS = ["summary", "metadata", "conditions", "labels", "annotations"] as const;

interface ConditionRow {
  key: string;
  type: string;
  status: string;
  reason: string;
  message: string;
  lastTransitionTime: string;
}

interface KvRow {
  key: string;
  k: string;
  v: string;
}

const OBJ_LINK_STYLE = {
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  background: "none",
  border: 0,
  padding: 0,
  cursor: "pointer",
  font: "inherit",
  textAlign: "left" as const,
};

function ObjectRefLink({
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
  const shortKind = normalizeKubeKind(kind);
  return (
    <button
      type="button"
      className="row-link"
      style={OBJ_LINK_STYLE}
      onClick={() => onNavigate(shortKind, isClusterScopedKind(shortKind) ? null : namespace, name)}
    >
      <KubeKindIcon kind={shortKind} size={13} color={kindColor(shortKind)} />
      <span className="mono">{label ?? name}</span>
    </button>
  );
}

const NEGATIVE_CONDITIONS = new Set([
  "Failed",
  "ReplicaFailure",
  "NetworkUnavailable",
  "MemoryPressure",
  "DiskPressure",
  "PIDPressure",
]);

const POSITIVE_CONDITIONS = new Set([
  "Ready",
  "ContainersReady",
  "PodScheduled",
  "Available",
  "Initialized",
  "DisruptionAllowed",
  "AbleToScale",
  "ScalingActive",
  "PodReadyToStartContainers",
  "Complete",
]);

function conditionTone(type: string, status: string): string {
  if (status === "Unknown") return "amber";
  if (NEGATIVE_CONDITIONS.has(type) || type.endsWith("Pressure")) {
    return status === "True" ? "coral" : "neutral";
  }
  if (type === "ScalingLimited") {
    return status === "True" ? "amber" : "neutral";
  }
  if (status === "True") return "green";
  if (status === "False" && POSITIVE_CONDITIONS.has(type)) return "coral";
  return "neutral";
}

function formatCrdValue(
  key: string,
  val: unknown,
  ns: string | null,
  onNavigate: KubeDetailTabProps["onNavigateObject"],
): ReactNode | null {
  if (val == null) return null;
  if (typeof val === "boolean") return <Pill tone={val ? "teal" : "neutral"}>{String(val)}</Pill>;
  if (typeof val === "number") return <Mono>{String(val)}</Mono>;
  if (typeof val === "string") {
    if (!val) return <span className="dim">""</span>;
    if (key === "secretName" && ns) {
      return <ObjectRefLink kind="Secret" namespace={ns} name={val} onNavigate={onNavigate} />;
    }
    return <Mono>{val.length > 160 ? `${val.slice(0, 160)}…` : val}</Mono>;
  }
  if (Array.isArray(val)) {
    if (val.length === 0) return <span className="dim">[]</span>;
    if (val.every((item) => typeof item === "string" || typeof item === "number")) {
      return <Mono>{val.map(String).join(", ")}</Mono>;
    }
    return <span className="mono dim">{val.length} item(s)</span>;
  }
  const rec = asRecord(val);
  if (typeof rec.kind === "string" && typeof rec.name === "string") {
    return (
      <Mono>
        {rec.kind} / {rec.name}
      </Mono>
    );
  }
  const keys = Object.keys(rec);
  return keys.length > 0 ? (
    <span className="mono dim">{`{ ${keys.slice(0, 4).join(", ")}${keys.length > 4 ? ", …" : ""} }`}</span>
  ) : null;
}

function buildKindSummary(
  detail: KubeObjectDetail,
  onCopy: KubeDetailTabProps["onCopy"],
  onNavigate: KubeDetailTabProps["onNavigateObject"],
): DescriptionsProps["items"] {
  const kind = normalizeKubeKind(detail.kind);
  const obj = detail.object;
  const meta = asRecord(obj.metadata);
  const spec = asRecord(obj.spec);
  const status = asRecord(obj.status);
  const annotations = asStringRecord(meta.annotations);
  const ns = detail.namespace;
  const dash = <span className="dim">—</span>;

  const items: NonNullable<DescriptionsProps["items"]> = [];
  const push = (key: string, label: string, children: ReactNode) => {
    items.push({ key, label, children });
  };

  switch (kind) {
    case "Pod": {
      const nodeName = asString(spec.nodeName);
      const podIP = asString(status.podIP);
      const hostIP = asString(status.hostIP);
      const sa = asString(spec.serviceAccountName || spec.serviceAccount, "default");
      const qos = asString(status.qosClass);
      const ownerRefs = asArray(meta.ownerReferences).map(asRecord);
      push(
        "node",
        "Node",
        nodeName ? (
          <ObjectRefLink kind="Node" namespace={null} name={nodeName} onNavigate={onNavigate} />
        ) : (
          <span className="dim">unscheduled</span>
        ),
      );
      push(
        "ips",
        "Pod IP / Host IP",
        podIP || hostIP ? (
          <Mono>
            {podIP || "—"} · {hostIP || "—"}
          </Mono>
        ) : (
          dash
        ),
      );
      push(
        "sa",
        "ServiceAccount",
        <ObjectRefLink kind="ServiceAccount" namespace={ns} name={sa} onNavigate={onNavigate} />,
      );
      if (qos) {
        push(
          "qos",
          "QoS Class",
          <Pill tone={qos === "Guaranteed" ? "green" : qos === "Burstable" ? "teal" : "neutral"}>{qos}</Pill>,
        );
      }
      push("restart", "Restart Policy", asString(spec.restartPolicy, "Always"));
      push("dns", "DNS Policy", asString(spec.dnsPolicy, "ClusterFirst"));
      if (ownerRefs.length === 0) {
        push("owner", "Owner", <span className="dim">None (bare Pod)</span>);
      }
      if (spec.priorityClassName) {
        push("priority", "Priority Class", <Mono>{asString(spec.priorityClassName)}</Mono>);
      }
      return items;
    }

    case "Deployment": {
      const strategy = asRecord(spec.strategy);
      const strategyType = asString(strategy.type, "RollingUpdate");
      const rolling = asRecord(strategy.rollingUpdate);
      const tplSpec = asRecord(asRecord(spec.template).spec);
      const sa = asString(tplSpec.serviceAccountName || tplSpec.serviceAccount);
      const rev = annotations["deployment.kubernetes.io/revision"];
      const revLimit = asNumber(spec.revisionHistoryLimit) ?? 10;
      const deadline = asNumber(spec.progressDeadlineSeconds) ?? 600;
      push(
        "strategy",
        "Strategy",
        strategyType === "RollingUpdate"
          ? `RollingUpdate (maxSurge: ${asString(rolling.maxSurge, "25%")}, maxUnavailable: ${asString(rolling.maxUnavailable, "25%")})`
          : strategyType,
      );
      push("selector", "Selector", <Mono>{formatSelector(asRecord(spec.selector))}</Mono>);
      push(
        "rev",
        "Revision History Limit",
        rev ? `${revLimit} (current revision #${rev})` : String(revLimit),
      );
      push("deadline", "Progress Deadline", `${deadline}s`);
      if (asBool(spec.paused) === true) {
        push("paused", "Rollout State", <Pill tone="amber">Paused</Pill>);
      }
      push(
        "sa",
        "ServiceAccount",
        sa ? (
          <ObjectRefLink kind="ServiceAccount" namespace={ns} name={sa} onNavigate={onNavigate} />
        ) : (
          <span className="dim">default</span>
        ),
      );
      return items;
    }

    case "StatefulSet": {
      const svcName = asString(spec.serviceName);
      const policy = asString(spec.podManagementPolicy, "OrderedReady");
      const update = asRecord(spec.updateStrategy);
      const updateType = asString(update.type, "RollingUpdate");
      const partition = asNumber(asRecord(update.rollingUpdate).partition);
      const retention = asRecord(spec.persistentVolumeClaimRetentionPolicy);
      const tplSpec = asRecord(asRecord(spec.template).spec);
      const sa = asString(tplSpec.serviceAccountName || tplSpec.serviceAccount);
      push(
        "service",
        "Headless Service",
        svcName ? (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <ObjectRefLink kind="Service" namespace={ns} name={svcName} onNavigate={onNavigate} />
            {ns ? (
              <span className="mono dim">
                ({detail.name}-0.{svcName}.{ns}.svc.cluster.local)
              </span>
            ) : null}
          </span>
        ) : (
          dash
        ),
      );
      push("policy", "Pod Management Policy", <Pill tone="teal">{policy}</Pill>);
      push(
        "update",
        "Update Strategy",
        partition != null ? `${updateType} (partition: ${partition})` : updateType,
      );
      push(
        "retention",
        "PVC Retention Policy",
        `whenDeleted: ${asString(retention.whenDeleted, "Retain")} · whenScaled: ${asString(retention.whenScaled, "Retain")}`,
      );
      push("selector", "Selector", <Mono>{formatSelector(asRecord(spec.selector))}</Mono>);
      if (sa) {
        push(
          "sa",
          "ServiceAccount",
          <ObjectRefLink kind="ServiceAccount" namespace={ns} name={sa} onNavigate={onNavigate} />,
        );
      }
      return items;
    }

    case "DaemonSet": {
      const update = asRecord(spec.updateStrategy);
      const updateType = asString(update.type, "RollingUpdate");
      const rolling = asRecord(update.rollingUpdate);
      const tplSpec = asRecord(asRecord(spec.template).spec);
      const nodeSel = asStringRecord(tplSpec.nodeSelector);
      const tolerations = asArray(tplSpec.tolerations).map(asRecord);
      const sa = asString(tplSpec.serviceAccountName || tplSpec.serviceAccount);
      push(
        "update",
        "Update Strategy",
        updateType === "RollingUpdate"
          ? `RollingUpdate (maxUnavailable: ${asString(rolling.maxUnavailable, "1")}, maxSurge: ${asString(rolling.maxSurge, "0")})`
          : updateType,
      );
      push("selector", "Selector", <Mono>{formatSelector(asRecord(spec.selector))}</Mono>);
      push(
        "nodeSel",
        "Node Selector",
        Object.keys(nodeSel).length ? (
          <Mono>{formatSelector(nodeSel)}</Mono>
        ) : (
          <span className="dim">All nodes (none set)</span>
        ),
      );
      push(
        "tolerations",
        "Tolerations",
        tolerations.length ? (
          <Mono>
            {tolerations
              .map((t) => {
                const key = asString(t.key, "*");
                const op = asString(t.operator, "Equal");
                const val = asString(t.value);
                const eff = asString(t.effect);
                const base = op === "Exists" ? `${key}:Exists` : `${key}=${val}`;
                return eff ? `${base} (${eff})` : base;
              })
              .join(" · ")}
          </Mono>
        ) : (
          <span className="dim">None</span>
        ),
      );
      if (sa) {
        push(
          "sa",
          "ServiceAccount",
          <ObjectRefLink kind="ServiceAccount" namespace={ns} name={sa} onNavigate={onNavigate} />,
        );
      }
      return items;
    }

    case "ReplicaSet": {
      const ownerRefs = asArray(meta.ownerReferences).map(asRecord);
      const owner = ownerRefs[0];
      const tplSpec = asRecord(asRecord(spec.template).spec);
      const sa = asString(tplSpec.serviceAccountName || tplSpec.serviceAccount);
      push(
        "owner",
        "Owner",
        owner ? (
          <ObjectRefLink
            kind={asString(owner.kind)}
            namespace={ns}
            name={asString(owner.name)}
            label={`${asString(owner.kind)}/${asString(owner.name)}`}
            onNavigate={onNavigate}
          />
        ) : (
          <span className="dim">None (standalone ReplicaSet)</span>
        ),
      );
      push("selector", "Selector", <Mono>{formatSelector(asRecord(spec.selector))}</Mono>);
      push("minReady", "Min Ready Seconds", String(asNumber(spec.minReadySeconds) ?? 0));
      if (sa) {
        push(
          "sa",
          "ServiceAccount",
          <ObjectRefLink kind="ServiceAccount" namespace={ns} name={sa} onNavigate={onNavigate} />,
        );
      }
      return items;
    }

    case "Job": {
      const mode = asString(spec.completionMode, "NonIndexed");
      const completions = asNumber(spec.completions) ?? 1;
      const parallelism = asNumber(spec.parallelism) ?? 1;
      const backoff = asNumber(spec.backoffLimit) ?? 6;
      const ttl = asNumber(spec.ttlSecondsAfterFinished);
      const startTime = asString(status.startTime);
      const compTime = asString(status.completionTime);
      const tplSpec = asRecord(asRecord(spec.template).spec);
      const sa = asString(tplSpec.serviceAccountName || tplSpec.serviceAccount);
      let windowStr = "—";
      if (startTime && compTime) {
        const ms = new Date(compTime).getTime() - new Date(startTime).getTime();
        windowStr = `${localTime(startTime)} → ${localTime(compTime)}${Number.isFinite(ms) && ms >= 0 ? ` (${compactDuration(ms)})` : ""}`;
      } else if (startTime) {
        windowStr = `Started ${localTime(startTime)}`;
      }
      push("mode", "Completion Mode", <Pill tone={mode === "Indexed" ? "teal" : "neutral"}>{mode}</Pill>);
      push("comp", "Completions / Parallelism", `${completions} / ${parallelism}`);
      push("window", "Execution Window", <Mono>{windowStr}</Mono>);
      push("backoff", "Backoff Limit", String(backoff));
      push("ttl", "TTL After Finished", ttl != null ? `${ttl}s` : <span className="dim">None</span>);
      if (sa) {
        push(
          "sa",
          "ServiceAccount",
          <ObjectRefLink kind="ServiceAccount" namespace={ns} name={sa} onNavigate={onNavigate} />,
        );
      }
      return items;
    }

    case "CronJob": {
      const schedule = asString(spec.schedule, "—");
      const concurrency = asString(spec.concurrencyPolicy, "Allow");
      const suspended = asBool(spec.suspend) === true;
      const lastSched = asString(status.lastScheduleTime) || null;
      const lastSucc = asString(status.lastSuccessfulTime) || null;
      const succLimit = asNumber(spec.successfulJobsHistoryLimit) ?? 3;
      const failLimit = asNumber(spec.failedJobsHistoryLimit) ?? 1;
      push(
        "schedule",
        "Cron Expression",
        <span style={{ display: "inline-flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <Mono>{schedule}</Mono>
          <span className="dim">({describeCron(schedule)})</span>
        </span>,
      );
      push("concurrency", "Concurrency Policy", <Pill tone="teal">{concurrency}</Pill>);
      push("suspended", "Suspended", <Pill tone={suspended ? "neutral" : "green"}>{String(suspended)}</Pill>);
      push(
        "lastSched",
        "Last Schedule Time",
        lastSched ? (
          <Mono>
            {localTime(lastSched)} ({relativeAge(lastSched)} ago)
          </Mono>
        ) : (
          <span className="dim">Never</span>
        ),
      );
      if (lastSucc) {
        push("lastSucc", "Last Successful Time", <Mono>{localTime(lastSucc)}</Mono>);
      }
      push("history", "History Limits", `successful: ${succLimit} · failed: ${failLimit}`);
      if (spec.timeZone) {
        push("tz", "Time Zone", <Mono>{asString(spec.timeZone)}</Mono>);
      }
      return items;
    }

    case "Ingress": {
      const className =
        asString(spec.ingressClassName) || annotations["kubernetes.io/ingress.class"] || "default";
      const lbIngress = asArray(asRecord(status.loadBalancer).ingress).map(asRecord);
      const addrs = lbIngress.map((i) => asString(i.ip || i.hostname)).filter(Boolean);
      const defSvc = asRecord(asRecord(spec.defaultBackend).service);
      const defSvcName = asString(defSvc.name);
      const defPort = asRecord(defSvc.port);
      const defPortStr = asString(defPort.number || defPort.name);
      const tlsList = asArray(spec.tls).map(asRecord);
      push("class", "IngressClass", <Pill tone="lav">{className}</Pill>);
      push(
        "address",
        "LoadBalancer Address",
        addrs.length ? <Mono>{addrs.join(", ")}</Mono> : <span className="dim">Pending</span>,
      );
      if (defSvcName) {
        push(
          "defaultBackend",
          "Default Backend",
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <ObjectRefLink kind="Service" namespace={ns} name={defSvcName} onNavigate={onNavigate} />
            {defPortStr ? <span className="mono dim">:{defPortStr}</span> : null}
          </span>,
        );
      }
      push(
        "tls",
        "TLS Secrets",
        tlsList.length ? (
          <span style={{ display: "inline-flex", gap: 12, flexWrap: "wrap" }}>
            {tlsList.map((t, idx) => {
              const secretName = asString(t.secretName);
              const hosts = asArray(t.hosts).map((h) => asString(h));
              if (!secretName) return null;
              return (
                <ObjectRefLink
                  key={`${secretName}-${idx}`}
                  kind="Secret"
                  namespace={ns}
                  name={secretName}
                  label={hosts.length ? `${secretName} (${hosts.join(", ")})` : secretName}
                  onNavigate={onNavigate}
                />
              );
            })}
          </span>
        ) : (
          <span className="dim">None (HTTP only)</span>
        ),
      );
      return items;
    }

    case "Service": {
      const svcType = asString(spec.type, "ClusterIP");
      const clusterIP = asString(spec.clusterIP);
      const externalName = asString(spec.externalName);
      const dns = ns ? `${detail.name}.${ns}.svc.cluster.local` : detail.name;
      const selector = asRecord(spec.selector);
      const tone = svcType === "ExternalName" ? "lav" : clusterIP === "None" ? "neutral" : "teal";
      push("type", "Type", <Pill tone={tone}>{svcType}</Pill>);
      if (svcType === "ExternalName") {
        push("extName", "External Name (CNAME)", <Mono>{externalName || "—"}</Mono>);
      } else {
        push("ip", "Cluster IP", <Mono>{clusterIP || "None"}</Mono>);
      }
      push(
        "dns",
        "Internal DNS",
        <button type="button" className="copyable mono" onClick={() => onCopy(dns, "Service DNS")}>
          {dns}
          <CopyOutlined />
        </button>,
      );
      push(
        "selector",
        "Selector",
        Object.keys(selector).length ? (
          <Mono>{formatSelector(selector)}</Mono>
        ) : (
          <span className="dim">None</span>
        ),
      );
      if (svcType !== "ExternalName") {
        push("affinity", "Session Affinity", asString(spec.sessionAffinity, "None"));
        if (spec.internalTrafficPolicy) {
          push("itp", "Internal Traffic Policy", asString(spec.internalTrafficPolicy));
        }
        if (spec.externalTrafficPolicy) {
          push("etp", "External Traffic Policy", asString(spec.externalTrafficPolicy));
        }
      }
      return items;
    }

    case "NetworkPolicy": {
      const sel = formatSelector(asRecord(spec.podSelector));
      const types = asArray(spec.policyTypes).map((t) => asString(t));
      const effectiveTypes = types.length ? types : ["Ingress"];
      const ingCount = asArray(spec.ingress).length;
      const egCount = asArray(spec.egress).length;
      push(
        "selector",
        "Pod Selector",
        <Mono>{sel === "{}" ? `{} — selects ALL Pods in namespace ${ns ?? "default"}` : sel}</Mono>,
      );
      push(
        "types",
        "Policy Types",
        <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
          {effectiveTypes.map((t) => (
            <Pill
              key={t}
              tone={
                (t === "Ingress" && ingCount === 0) || (t === "Egress" && egCount === 0) ? "coral" : "teal"
              }
            >
              {t}
            </Pill>
          ))}
        </span>,
      );
      push(
        "rules",
        "Rule Summary",
        `${effectiveTypes.includes("Ingress") ? `${ingCount} ingress allow rule(s)` : "Ingress unrestricted"} · ${effectiveTypes.includes("Egress") ? `${egCount} egress allow rule(s)` : "Egress unrestricted"}`,
      );
      return items;
    }

    case "ConfigMap": {
      const dataKeys = Object.keys(asRecord(obj.data));
      const binKeys = Object.keys(asRecord(obj.binaryData));
      const immutable = asBool(obj.immutable) === true;
      const consumers = detail.related.consumers;
      push(
        "keys",
        "Data Keys",
        `${dataKeys.length} text key${dataKeys.length === 1 ? "" : "s"}${binKeys.length ? ` + ${binKeys.length} binary key${binKeys.length === 1 ? "" : "s"}` : ""}`,
      );
      push(
        "immutable",
        "Immutable",
        <Pill tone={immutable ? "violet" : "neutral"}>{String(immutable)}</Pill>,
      );
      push(
        "consumers",
        "Consumers",
        consumers.length ? (
          <span style={{ display: "inline-flex", gap: 10, flexWrap: "wrap" }}>
            {consumers.slice(0, 6).map((c, idx) => (
              <ObjectRefLink
                key={`${c.kind}-${c.name}-${idx}`}
                kind={c.kind}
                namespace={c.namespace}
                name={c.name}
                label={`${c.kind}/${c.name}`}
                onNavigate={onNavigate}
              />
            ))}
            {consumers.length > 6 ? <span className="dim">+{consumers.length - 6} more</span> : null}
          </span>
        ) : (
          <span className="dim">Not referenced by any workload or Pod</span>
        ),
      );
      return items;
    }

    case "Secret": {
      const secType = asString(obj.type, "Opaque");
      const immutable = asBool(obj.immutable) === true;
      const keys = [...Object.keys(asRecord(obj.data)), ...Object.keys(asRecord(obj.stringData))];
      const consumers = detail.related.consumers;
      push("type", "Secret Type", <Pill tone="coral">{secType}</Pill>);
      push(
        "immutable",
        "Immutable",
        <Pill tone={immutable ? "violet" : "neutral"}>{String(immutable)}</Pill>,
      );
      push("keys", "Keys", keys.length ? <Mono>{keys.join(", ")}</Mono> : <span className="dim">None</span>);
      push(
        "usedBy",
        "Used By",
        consumers.length ? (
          <span style={{ display: "inline-flex", gap: 10, flexWrap: "wrap" }}>
            {consumers.slice(0, 6).map((c, idx) => (
              <ObjectRefLink
                key={`${c.kind}-${c.name}-${idx}`}
                kind={c.kind}
                namespace={c.namespace}
                name={c.name}
                label={`${c.kind}/${c.name}`}
                onNavigate={onNavigate}
              />
            ))}
            {consumers.length > 6 ? <span className="dim">+{consumers.length - 6} more</span> : null}
          </span>
        ) : (
          <span className="dim">Not referenced</span>
        ),
      );
      return items;
    }

    case "PVC": {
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
      return items;
    }

    case "PV": {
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
        <Pill tone={reclaim === "Delete" ? "amber" : reclaim === "Retain" ? "green" : "neutral"}>
          {reclaim}
        </Pill>,
      );
      push("volMode", "Volume Mode", asString(spec.volumeMode, "Filesystem"));
      push("access", "Access Modes", <Mono>{modes.join(", ") || "—"}</Mono>);
      return items;
    }

    case "StorageClass": {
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
      return items;
    }

    case "HPA": {
      const target = asRecord(spec.scaleTargetRef);
      const targetKind = asString(target.kind);
      const targetName = asString(target.name);
      const targetApi = asString(target.apiVersion);
      const min = asNumber(spec.minReplicas) ?? 1;
      const max = asNumber(spec.maxReplicas) ?? 1;
      const cur = asNumber(status.currentReplicas) ?? 0;
      const des = asNumber(status.desiredReplicas) ?? 0;
      const lastScale = asString(status.lastScaleTime) || null;
      push(
        "target",
        "Scale Target Ref",
        targetKind && targetName ? (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <ObjectRefLink
              kind={targetKind}
              namespace={ns}
              name={targetName}
              label={`${targetKind} / ${targetName}`}
              onNavigate={onNavigate}
            />
            {targetApi ? <span className="mono dim">({targetApi})</span> : null}
          </span>
        ) : (
          dash
        ),
      );
      push("bounds", "Min / Max Replicas", `${min} – ${max} (current: ${cur} · desired: ${des})`);
      push(
        "lastScale",
        "Last Scale Time",
        lastScale ? (
          <Mono>
            {localTime(lastScale)} ({relativeAge(lastScale)} ago)
          </Mono>
        ) : (
          <span className="dim">Never scaled</span>
        ),
      );
      return items;
    }

    case "PDB": {
      const allowed = asNumber(status.disruptionsAllowed) ?? 0;
      const current = asNumber(status.currentHealthy) ?? 0;
      const desired = asNumber(status.desiredHealthy) ?? 0;
      const expected = asNumber(status.expectedPods) ?? 0;
      if (spec.minAvailable != null) push("min", "Min Available", <Mono>{asString(spec.minAvailable)}</Mono>);
      if (spec.maxUnavailable != null) {
        push("max", "Max Unavailable", <Mono>{asString(spec.maxUnavailable)}</Mono>);
      }
      push("healthy", "Current / Desired Healthy", `${current} / ${desired} (expected pods: ${expected})`);
      push(
        "allowed",
        "Disruptions Allowed",
        <Pill tone={allowed > 0 ? "green" : "amber"}>{allowed} allowed</Pill>,
      );
      push(
        "evict",
        "Unhealthy Pod Eviction",
        asString(spec.unhealthyPodEvictionPolicy, "IfHealthyBudget (default)"),
      );
      push("selector", "Selector", <Mono>{formatSelector(asRecord(spec.selector))}</Mono>);
      return items;
    }

    case "ResourceQuota": {
      const scopes = asArray(spec.scopes).map((s) => asString(s));
      const hard = asRecord(status.hard ?? spec.hard);
      if (ns) {
        push(
          "ns",
          "Namespace",
          <ObjectRefLink kind="Namespace" namespace={null} name={ns} onNavigate={onNavigate} />,
        );
      }
      push(
        "scopes",
        "Scopes",
        scopes.length ? <Mono>{scopes.join(", ")}</Mono> : "All objects in namespace (no scope filter)",
      );
      push("tracked", "Tracked Resources", `${Object.keys(hard).length} resource quota(s)`);
      return items;
    }

    case "LimitRange": {
      const limits = asArray(spec.limits).map(asRecord);
      const types = [...new Set(limits.map((l) => asString(l.type, "Container")))];
      if (ns) {
        push(
          "ns",
          "Namespace",
          <ObjectRefLink kind="Namespace" namespace={null} name={ns} onNavigate={onNavigate} />,
        );
      }
      push(
        "types",
        "Applies To",
        <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
          {types.map((t) => (
            <Pill key={t} tone="violet">
              {t}
            </Pill>
          ))}
        </span>,
      );
      push(
        "behavior",
        "Behavior",
        "Automatically injects default resource requests/limits and enforces min/max bounds at admission time.",
      );
      return items;
    }

    case "ServiceAccount": {
      const automount = asBool(obj.automountServiceAccountToken);
      const pullSecrets = asArray(obj.imagePullSecrets)
        .map((s) => asString(asRecord(s).name))
        .filter(Boolean);
      const bindings = detail.related.roleBindings;
      push(
        "automount",
        "Automount Token",
        <Pill tone={automount === false ? "neutral" : "teal"}>
          {automount === false ? "false" : automount === true ? "true" : "true (default)"}
        </Pill>,
      );
      push(
        "pullSecrets",
        "Image Pull Secrets",
        pullSecrets.length ? (
          <span style={{ display: "inline-flex", gap: 10, flexWrap: "wrap" }}>
            {pullSecrets.map((name) => (
              <ObjectRefLink key={name} kind="Secret" namespace={ns} name={name} onNavigate={onNavigate} />
            ))}
          </span>
        ) : (
          <span className="dim">None</span>
        ),
      );
      push(
        "rbac",
        "RBAC Bindings",
        bindings.length ? (
          <span style={{ display: "inline-flex", gap: 12, flexWrap: "wrap" }}>
            {bindings.map((b) => (
              <ObjectRefLink
                key={`${b.kind}/${b.namespace ?? ""}/${b.name}`}
                kind={b.kind}
                namespace={b.namespace}
                name={b.name}
                label={`${b.name} → ${b.roleKind}/${b.roleName}`}
                onNavigate={onNavigate}
              />
            ))}
          </span>
        ) : (
          <span className="dim">No RoleBindings or ClusterRoleBindings</span>
        ),
      );
      return items;
    }

    case "Role":
    case "ClusterRole": {
      const rules = asArray(obj.rules).map(asRecord);
      const apiGroups = [
        ...new Set(rules.flatMap((r) => asArray(r.apiGroups).map((g) => asString(g) || '"" (core)'))),
      ];
      const bindings = detail.related.roleBindings;
      push(
        "scope",
        "Scope",
        kind === "ClusterRole" ? (
          <Pill tone="neutral">Cluster-scoped</Pill>
        ) : ns ? (
          <ObjectRefLink kind="Namespace" namespace={null} name={ns} onNavigate={onNavigate} />
        ) : (
          dash
        ),
      );
      push("groups", "API Groups", apiGroups.length ? <Mono>{apiGroups.join(", ")}</Mono> : dash);
      push(
        "bindings",
        "Bound Bindings",
        bindings.length ? (
          <span style={{ display: "inline-flex", gap: 10, flexWrap: "wrap" }}>
            {bindings.map((b) => (
              <ObjectRefLink
                key={`${b.kind}/${b.namespace ?? ""}/${b.name}`}
                kind={b.kind}
                namespace={b.namespace}
                name={b.name}
                onNavigate={onNavigate}
              />
            ))}
          </span>
        ) : (
          <span className="dim">Not bound by any RoleBinding</span>
        ),
      );
      return items;
    }

    case "RoleBinding":
    case "ClusterRoleBinding": {
      const roleRef = asRecord(obj.roleRef);
      const roleKind = asString(roleRef.kind, "Role");
      const roleName = asString(roleRef.name);
      const subjects = asArray(obj.subjects).map(asRecord);
      push(
        "roleRef",
        "Role Reference",
        roleName ? (
          <ObjectRefLink
            kind={roleKind}
            namespace={roleKind === "ClusterRole" ? null : ns}
            name={roleName}
            label={`${roleKind} / ${roleName}`}
            onNavigate={onNavigate}
          />
        ) : (
          dash
        ),
      );
      push(
        "scope",
        "Scope",
        kind === "ClusterRoleBinding" ? (
          <Pill tone="neutral">Cluster-scoped</Pill>
        ) : ns ? (
          <ObjectRefLink kind="Namespace" namespace={null} name={ns} onNavigate={onNavigate} />
        ) : (
          dash
        ),
      );
      push(
        "subjects",
        "Subjects",
        subjects.length ? (
          <span style={{ display: "inline-flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            {subjects.map((s, idx) => {
              const sKind = asString(s.kind);
              const sName = asString(s.name);
              const sNs = asString(s.namespace) || ns;
              if (sKind === "ServiceAccount" && sName) {
                return (
                  <ObjectRefLink
                    key={`${sKind}-${sName}-${idx}`}
                    kind="ServiceAccount"
                    namespace={sNs}
                    name={sName}
                    label={`ServiceAccount / ${sName}`}
                    onNavigate={onNavigate}
                  />
                );
              }
              return (
                <Pill key={`${sKind}-${sName}-${idx}`} tone="lav">
                  {sKind}: {sName}
                </Pill>
              );
            })}
          </span>
        ) : (
          <span className="dim">No subjects</span>
        ),
      );
      return items;
    }

    case "Namespace": {
      const phase = asString(status.phase, "Active");
      const quotas = detail.related.quotas;
      const limitRanges = detail.related.limitRanges;
      push("phase", "Phase", <Pill tone={phase === "Active" ? "green" : "amber"}>{phase}</Pill>);
      push(
        "quotas",
        "ResourceQuotas",
        quotas.length ? (
          <span style={{ display: "inline-flex", gap: 10, flexWrap: "wrap" }}>
            {quotas.map((q) => {
              const qName = asString(asRecord(q.metadata).name);
              return qName ? (
                <ObjectRefLink
                  key={qName}
                  kind="ResourceQuota"
                  namespace={detail.name}
                  name={qName}
                  onNavigate={onNavigate}
                />
              ) : null;
            })}
          </span>
        ) : (
          <span className="dim">None</span>
        ),
      );
      push(
        "limits",
        "LimitRanges",
        limitRanges.length ? (
          <span style={{ display: "inline-flex", gap: 10, flexWrap: "wrap" }}>
            {limitRanges.map((lr) => {
              const lrName = asString(asRecord(lr.metadata).name);
              return lrName ? (
                <ObjectRefLink
                  key={lrName}
                  kind="LimitRange"
                  namespace={detail.name}
                  name={lrName}
                  onNavigate={onNavigate}
                />
              ) : null;
            })}
          </span>
        ) : (
          <span className="dim">None</span>
        ),
      );
      return items;
    }

    case "Node": {
      const addresses = asArray(status.addresses).map(asRecord);
      const internalIP = asString(addresses.find((a) => a.type === "InternalIP")?.address);
      const info = asRecord(status.nodeInfo);
      const podCIDRs = asArray(spec.podCIDRs).map((c) => asString(c));
      const podCIDR = podCIDRs.length ? podCIDRs.join(", ") : asString(spec.podCIDR);
      const taints = asArray(spec.taints).map(asRecord);
      push("ip", "Internal IP", internalIP ? <Mono>{internalIP}</Mono> : dash);
      push(
        "os",
        "OS Image",
        `${asString(info.osImage, "—")}${info.kernelVersion ? ` (kernel ${asString(info.kernelVersion)})` : ""}`,
      );
      push("runtime", "Container Runtime", <Mono>{asString(info.containerRuntimeVersion, "—")}</Mono>);
      push("kubelet", "Kubelet Version", <Mono>{asString(info.kubeletVersion, "—")}</Mono>);
      if (podCIDR) push("cidr", "Pod CIDR", <Mono>{podCIDR}</Mono>);
      push(
        "taints",
        "Taints",
        taints.length ? (
          <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
            {taints.map((t, idx) => (
              <Pill key={idx} tone="amber">
                {asString(t.key)}
                {t.value ? `=${asString(t.value)}` : ""}:{asString(t.effect)}
              </Pill>
            ))}
          </span>
        ) : (
          <span className="dim">None</span>
        ),
      );
      return items;
    }

    default: {
      push("crd", "Custom Resource", <Mono>{`${detail.apiVersion} · ${detail.kind}`}</Mono>);
      const specEntries = Object.entries(spec).slice(0, 8);
      for (const [k, v] of specEntries) {
        const rendered = formatCrdValue(k, v, ns, onNavigate);
        if (rendered != null) push(`spec-${k}`, `spec.${k}`, rendered);
      }
      if (specEntries.length === 0) {
        const statusEntries = Object.entries(status)
          .filter(([k]) => k !== "conditions")
          .slice(0, 6);
        for (const [k, v] of statusEntries) {
          const rendered = formatCrdValue(k, v, ns, onNavigate);
          if (rendered != null) push(`status-${k}`, `status.${k}`, rendered);
        }
      }
      return items;
    }
  }
}

export default function OverviewTab({ detail, onCopy, onNavigateObject }: KubeDetailTabProps) {
  const { section, allClosed, toggleAll } = useSections("k8s-detail.overview", OVERVIEW_SECTIONS);
  const banner = diagnosticBanner(detail);
  const meta = asRecord(detail.object.metadata);
  const status = asRecord(detail.object.status);

  const uid = asString(meta.uid);
  const rv = asString(meta.resourceVersion);
  const generation = asNumber(meta.generation);
  const createdAt = asString(meta.creationTimestamp) || null;
  const ownerRefs = asArray(meta.ownerReferences).map(asRecord);
  const finalizers = asArray(meta.finalizers)
    .map((f) => asString(f))
    .filter(Boolean);

  const summaryItems = buildKindSummary(detail, onCopy, onNavigateObject);

  const metadataItems: NonNullable<DescriptionsProps["items"]> = [
    {
      key: "name",
      label: "Name",
      children: (
        <button type="button" className="copyable mono" onClick={() => onCopy(detail.name, "Name")}>
          {detail.name}
          <CopyOutlined />
        </button>
      ),
    },
    {
      key: "kind",
      label: "Kind / API Version",
      children: (
        <Mono>
          {kindLabel(detail.kind)} · {detail.apiVersion}
        </Mono>
      ),
    },
    {
      key: "scope",
      label: detail.namespace ? "Namespace" : "Scope",
      children: detail.namespace ? (
        <ObjectRefLink
          kind="Namespace"
          namespace={null}
          name={detail.namespace}
          onNavigate={onNavigateObject}
        />
      ) : (
        <Pill tone="neutral">Cluster-scoped</Pill>
      ),
    },
    {
      key: "uid",
      label: "UID",
      children: uid ? (
        <button type="button" className="copyable mono" onClick={() => onCopy(uid, "UID")}>
          {uid}
          <CopyOutlined />
        </button>
      ) : (
        <span className="dim">—</span>
      ),
    },
    {
      key: "rv",
      label: "Resource Version",
      children: rv ? <Mono>{rv}</Mono> : <span className="dim">—</span>,
    },
    ...(generation != null ? [{ key: "gen", label: "Generation", children: <Mono>{generation}</Mono> }] : []),
    {
      key: "created",
      label: "Created",
      children: createdAt ? (
        <span>
          <Mono>{localTime(createdAt)}</Mono> <span className="dim">({relativeAge(createdAt)} ago)</span>
        </span>
      ) : (
        <span className="dim">—</span>
      ),
    },
    ...(ownerRefs.length
      ? [
          {
            key: "owners",
            label: "Controlled By",
            children: (
              <span style={{ display: "inline-flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                {ownerRefs.map((owner, idx) => {
                  const oKind = asString(owner.kind);
                  const oName = asString(owner.name);
                  if (!oKind || !oName) return null;
                  return (
                    <span
                      key={`${oKind}-${oName}-${idx}`}
                      style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                    >
                      <ObjectRefLink
                        kind={oKind}
                        namespace={detail.namespace}
                        name={oName}
                        label={`${oKind}/${oName}`}
                        onNavigate={onNavigateObject}
                      />
                      {asBool(owner.controller) ? <Pill tone="neutral">controller</Pill> : null}
                    </span>
                  );
                })}
              </span>
            ),
          },
        ]
      : []),
    ...(finalizers.length
      ? [
          {
            key: "finalizers",
            label: "Finalizers",
            children: (
              <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
                {finalizers.map((fin) => (
                  <Pill key={fin} tone="neutral">
                    <span className="mono">{fin}</span>
                  </Pill>
                ))}
              </span>
            ),
          },
        ]
      : []),
  ];

  const conditions: ConditionRow[] = asArray(status.conditions).map((raw, idx) => {
    const rec = asRecord(raw);
    const type = asString(rec.type, `Condition-${idx}`);
    return {
      key: `${type}-${idx}`,
      type,
      status: asString(rec.status, "Unknown"),
      reason: asString(rec.reason),
      message: asString(rec.message),
      lastTransitionTime: asString(rec.lastTransitionTime || rec.lastUpdateTime),
    };
  });

  const labels: KvRow[] = Object.entries(asStringRecord(meta.labels))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => ({ key: k, k, v }));

  const annotations: KvRow[] = Object.entries(asStringRecord(meta.annotations))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => ({ key: k, k, v }));

  return (
    <div className="tab-stack">
      {banner ? (
        <Alert
          type={banner.tone === "warn" ? "warning" : banner.tone}
          showIcon
          title={banner.title}
          description={banner.text}
        />
      ) : null}

      <div className="toolbar">
        <span className="dim note">
          <InfoCircleOutlined /> Structured identity, spec highlights, conditions & metadata
        </span>
        <span className="spacer" />
        <CollapseAllButton allClosed={allClosed} onClick={toggleAll} />
      </div>

      <Section id="summary" title={`${kindLabel(detail.kind)} Summary`} {...section}>
        <Descriptions column={1} size="small" bordered items={summaryItems} />
      </Section>

      <Section
        id="metadata"
        title="Metadata & Identity"
        {...section}
        extra={
          uid ? (
            <>
              <span style={{ flex: 1 }} />
              <Button type="text" size="small" icon={<CopyOutlined />} onClick={() => onCopy(uid, "UID")}>
                Copy UID
              </Button>
            </>
          ) : undefined
        }
      >
        <Descriptions column={1} size="small" bordered items={metadataItems} />
      </Section>

      <Section
        id="conditions"
        title="Conditions"
        {...section}
        extra={<span className="dim note">{conditions.length}</span>}
      >
        {conditions.length > 0 ? (
          <Table<ConditionRow>
            size="small"
            pagination={false}
            rowKey="key"
            dataSource={conditions}
            scroll={{ x: "max-content" }}
            columns={[
              {
                title: "Type",
                dataIndex: "type",
                width: 210,
                render: (v: string) => (
                  <span className="mono" style={{ color: "var(--paper)" }}>
                    {v}
                  </span>
                ),
              },
              {
                title: "Status",
                dataIndex: "status",
                width: 96,
                render: (v: string, row) => <Pill tone={conditionTone(row.type, v)}>{v}</Pill>,
              },
              {
                title: "Reason",
                dataIndex: "reason",
                width: 200,
                render: (v: string) => <span className="mono muted">{v || "—"}</span>,
              },
              {
                title: "Message",
                dataIndex: "message",
                render: (v: string) => <span className="muted">{v || "—"}</span>,
              },
              {
                title: "Last Transition",
                dataIndex: "lastTransitionTime",
                width: 120,
                render: (v: string) =>
                  v ? (
                    <Tooltip title={localTime(v)}>
                      <span className="mono dim">{relativeAge(v)} ago</span>
                    </Tooltip>
                  ) : (
                    <span className="dim">—</span>
                  ),
              },
            ]}
          />
        ) : (
          <span className="dim">This object kind does not report status.conditions (or none are set).</span>
        )}
      </Section>

      <Section
        id="labels"
        title="Labels"
        {...section}
        extra={<span className="dim note">{labels.length}</span>}
      >
        {labels.length > 0 ? (
          <Table<KvRow>
            size="small"
            pagination={false}
            showHeader={false}
            rowKey="key"
            dataSource={labels}
            scroll={{ x: "max-content" }}
            columns={[
              {
                title: "Key",
                dataIndex: "k",
                width: 310,
                render: (v: string) => <span className="mono muted">{v}</span>,
              },
              {
                title: "Value",
                dataIndex: "v",
                render: (v: string) =>
                  v ? (
                    <span className="mono" style={{ overflowWrap: "anywhere" }}>
                      {v}
                    </span>
                  ) : (
                    <span className="mono dim">""</span>
                  ),
              },
              {
                title: "",
                key: "copy",
                width: 44,
                align: "right",
                render: (_, row) => (
                  <Tooltip title="Copy key=value">
                    <Button
                      type="text"
                      size="small"
                      aria-label={`Copy label ${row.k}`}
                      icon={<CopyOutlined />}
                      onClick={() => onCopy(`${row.k}=${row.v}`, "Label")}
                    />
                  </Tooltip>
                ),
              },
            ]}
          />
        ) : (
          <span className="dim">No labels on this object.</span>
        )}
      </Section>

      <Section
        id="annotations"
        title="Annotations"
        {...section}
        extra={<span className="dim note">{annotations.length}</span>}
      >
        {annotations.length > 0 ? (
          <Table<KvRow>
            size="small"
            pagination={false}
            showHeader={false}
            rowKey="key"
            dataSource={annotations}
            scroll={{ x: "max-content" }}
            columns={[
              {
                title: "Key",
                dataIndex: "k",
                width: 310,
                render: (v: string) => <span className="mono muted">{v}</span>,
              },
              {
                title: "Value",
                dataIndex: "v",
                render: (v: string) => {
                  if (!v) return <span className="mono dim">""</span>;
                  const long = v.length > 140 || v.includes("\n");
                  if (!long) {
                    return (
                      <span className="mono" style={{ overflowWrap: "anywhere" }}>
                        {v}
                      </span>
                    );
                  }
                  const preview = `${v.replace(/\s+/g, " ").slice(0, 140)}…`;
                  const fullTip = v.length > 800 ? `${v.slice(0, 800)}…` : v;
                  return (
                    <Tooltip
                      title={
                        <pre
                          className="mono"
                          style={{
                            margin: 0,
                            maxWidth: 420,
                            whiteSpace: "pre-wrap",
                            wordBreak: "break-word",
                            fontSize: 11.5,
                          }}
                        >
                          {fullTip}
                        </pre>
                      }
                    >
                      <span className="mono" style={{ overflowWrap: "anywhere", cursor: "help" }}>
                        {preview}
                      </span>
                    </Tooltip>
                  );
                },
              },
              {
                title: "",
                key: "copy",
                width: 44,
                align: "right",
                render: (_, row) => (
                  <Tooltip title="Copy annotation value">
                    <Button
                      type="text"
                      size="small"
                      aria-label={`Copy annotation ${row.k}`}
                      icon={<CopyOutlined />}
                      onClick={() => onCopy(row.v, row.k)}
                    />
                  </Tooltip>
                ),
              },
            ]}
          />
        ) : (
          <span className="dim">No annotations on this object.</span>
        )}
      </Section>
    </div>
  );
}
