import { Mono, Pill } from "../../../../components/ui";
import { compactDuration, localTime } from "../../../../lib/format";
import { relativeAge } from "../../model";
import { KubeObjectLink as ObjectRefLink } from "../KubeObjectLink";
import { describeCron, formatSelector } from "../model";
import { asArray, asBool, asNumber, asRecord, asString, asStringRecord } from "../types";
import type { SummaryBuilder, SummaryContext } from "./types";

function buildPodSummary({ meta, spec, status, ns, dash, onNavigate, push }: SummaryContext): void {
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
}

function buildDeploymentSummary({ spec, annotations, ns, onNavigate, push }: SummaryContext): void {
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
  push("rev", "Revision History Limit", rev ? `${revLimit} (current revision #${rev})` : String(revLimit));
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
}

function buildStatefulSetSummary({ detail, spec, ns, dash, onNavigate, push }: SummaryContext): void {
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
}

function buildDaemonSetSummary({ spec, ns, onNavigate, push }: SummaryContext): void {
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
}

function buildReplicaSetSummary({ meta, spec, ns, onNavigate, push }: SummaryContext): void {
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
}

function buildJobSummary({ spec, status, ns, onNavigate, push }: SummaryContext): void {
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
}

function buildCronJobSummary({ spec, status, push }: SummaryContext): void {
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
}

export const WORKLOAD_SUMMARY_BUILDERS: Record<string, SummaryBuilder> = {
  Pod: buildPodSummary,
  Deployment: buildDeploymentSummary,
  StatefulSet: buildStatefulSetSummary,
  DaemonSet: buildDaemonSetSummary,
  ReplicaSet: buildReplicaSetSummary,
  Job: buildJobSummary,
  CronJob: buildCronJobSummary,
};
