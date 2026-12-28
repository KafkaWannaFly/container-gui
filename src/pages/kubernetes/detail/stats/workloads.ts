import { compactDuration } from "../../../../lib/format";
import { relativeAge } from "../../model";
import {
  describeCron,
  formatBinaryBytes,
  formatCpu,
  formatSelector,
  replicaBar,
  sumPodRequests,
  toneColor,
} from "../formatting";
import { asArray, asBool, asNumber, asRecord, asString } from "../types";
import type { HeaderStat, StatsBuilder, StatsContext } from "./types";

function buildPodStats({ spec, status, createdAt, state }: StatsContext): HeaderStat[] {
  const appStatuses = asArray(status.containerStatuses).map(asRecord);
  const initStatuses = asArray(status.initContainerStatuses).map(asRecord);
  const specContainers = asArray(spec.containers);
  const total = appStatuses.length || specContainers.length;
  const ready = appStatuses.filter((c) => asBool(c.ready) === true).length;
  const restarts = appStatuses.reduce((sum, c) => sum + (asNumber(c.restartCount) ?? 0), 0);
  const initDone = initStatuses.filter(
    (c) => asNumber(asRecord(asRecord(c.state).terminated).exitCode) === 0,
  ).length;
  const qos = asString(status.qosClass);
  const phase = asString(status.phase, "Unknown");
  const nodeName = asString(spec.nodeName);
  const hostIP = asString(status.hostIP);
  const podIP = asString(status.podIP);
  const restartPolicy = asString(spec.restartPolicy, "Always");
  const { cpuMillis, memBytes } = sumPodRequests(spec);

  const stats: HeaderStat[] = [
    {
      k: state.label === phase ? "Phase" : "State",
      v: state.label,
      small: qos ? `QoS: ${qos}` : `phase: ${phase}`,
      color: toneColor(state.tone),
      tip: "Current Pod phase or container waiting reason, and Quality of Service class.",
    },
    {
      k: "Containers",
      v: `${ready} / ${total}`,
      small: initStatuses.length
        ? `${initDone}/${initStatuses.length} init succeeded`
        : ready === total && total > 0
          ? "all ready"
          : "not all ready",
      tip: "Ready app containers out of total app containers.",
    },
    {
      k: "Restarts",
      v: restarts > 0 ? `↻ ${restarts}` : "0",
      small: `policy: ${restartPolicy}`,
      color: restarts > 0 ? "var(--coral)" : undefined,
      tip: "Total container restarts across this Pod.",
    },
    {
      k: "Node",
      v: nodeName || "unscheduled",
      small: hostIP || "—",
      tip: "Cluster node where this Pod is scheduled.",
    },
    {
      k: "Pod IP",
      v: podIP || "—",
      small: asBool(spec.hostNetwork) ? "hostNetwork" : "cluster network",
      tip: "IP address assigned to this Pod inside the cluster.",
    },
  ];
  if (cpuMillis > 0 || memBytes > 0) {
    stats.push({
      k: "Requests",
      v: `${cpuMillis > 0 ? formatCpu(cpuMillis / 1000) : "—"} / ${memBytes > 0 ? formatBinaryBytes(memBytes) : "—"}`,
      small: "CPU / Memory",
      tip: "Sum of CPU and memory requests declared by app containers.",
    });
  } else {
    stats.push({
      k: "Age",
      v: relativeAge(createdAt),
      small: "since creation",
      tip: "Elapsed time since this Pod was created.",
    });
  }
  return stats;
}

function buildDeploymentStats({ detail, spec, status, annotations, createdAt }: StatsContext): HeaderStat[] {
  const desired = asNumber(spec.replicas) ?? 1;
  const ready = asNumber(status.readyReplicas) ?? 0;
  const updated = asNumber(status.updatedReplicas) ?? 0;
  const available = asNumber(status.availableReplicas) ?? 0;
  const unavailable = asNumber(status.unavailableReplicas) ?? Math.max(0, desired - available);
  const strategy = asRecord(spec.strategy);
  const strategyType = asString(strategy.type, "RollingUpdate");
  const rolling = asRecord(strategy.rollingUpdate);
  const rev = annotations["deployment.kubernetes.io/revision"];
  const sel = formatSelector(asRecord(spec.selector));
  return [
    {
      k: "Replicas",
      v: `${ready} / ${desired}`,
      small: desired === 0 ? "scaled down" : "ready",
      bar: replicaBar(ready, desired),
      tip: "Ready replicas versus desired replica count.",
    },
    {
      k: "Updated",
      v: `${updated} / ${desired}`,
      small: rev ? `revision #${rev}` : "template revision",
      tip: "Replicas running the latest Pod template.",
    },
    {
      k: "Available",
      v: String(available),
      small: `${unavailable} unavailable`,
      color: unavailable > 0 ? "var(--amber)" : undefined,
      tip: "Replicas available for at least minReadySeconds.",
    },
    {
      k: "Strategy",
      v: strategyType,
      small:
        strategyType === "RollingUpdate"
          ? `surge ${asString(rolling.maxSurge, "25%")} · unavail ${asString(rolling.maxUnavailable, "25%")}`
          : "replace all at once",
      tip: "Rollout update strategy.",
    },
    {
      k: "Selector",
      v: sel,
      small: `${Object.keys(asRecord(asRecord(spec.selector).matchLabels)).length} matchLabel(s)`,
      tip: "Label selector matching owned Pods.",
    },
    {
      k: "Age",
      v: relativeAge(createdAt),
      small: detail.related.replicaSets.length
        ? `${detail.related.replicaSets.length} revision(s)`
        : undefined,
      tip: "Time since Deployment creation.",
    },
  ];
}

function buildStatefulSetStats({ spec, status }: StatsContext): HeaderStat[] {
  const desired = asNumber(spec.replicas) ?? 1;
  const ready = asNumber(status.readyReplicas) ?? 0;
  const serviceName = asString(spec.serviceName, "—");
  const podPolicy = asString(spec.podManagementPolicy, "OrderedReady");
  const updateStrategy = asRecord(spec.updateStrategy);
  const updateType = asString(updateStrategy.type, "RollingUpdate");
  const partition = asNumber(asRecord(updateStrategy.rollingUpdate).partition);
  const vcts = asArray(spec.volumeClaimTemplates);
  const firstVct = vcts.length > 0 ? asRecord(vcts[0]) : null;
  const firstSize = firstVct
    ? asString(asRecord(asRecord(asRecord(firstVct.spec).resources).requests).storage)
    : "";
  return [
    {
      k: "Replicas",
      v: `${ready} / ${desired}`,
      small: desired === 0 ? "scaled down" : "ready",
      bar: replicaBar(ready, desired),
      tip: "Ready ordinal Pods versus desired replicas.",
    },
    {
      k: "Service Name",
      v: serviceName,
      small: "headless DNS",
      tip: "Governing headless Service providing stable Pod hostnames.",
    },
    {
      k: "Pod Policy",
      v: podPolicy,
      small: desired > 0 ? `ordinals 0..${desired - 1}` : "0 pods",
      tip: "Whether Pods launch in strict ordinal order or in parallel.",
    },
    {
      k: "Update",
      v: updateType,
      small: partition != null ? `partition: ${partition}` : "all ordinals",
      tip: "StatefulSet update strategy and canary partition ordinal.",
    },
    {
      k: "Claim Templates",
      v: String(vcts.length),
      small: firstSize ? `${firstSize} per ordinal` : "ephemeral only",
      tip: "volumeClaimTemplates provisioned per Pod ordinal.",
    },
  ];
}

function buildDaemonSetStats({ spec, status }: StatsContext): HeaderStat[] {
  const desired = asNumber(status.desiredNumberScheduled) ?? 0;
  const ready = asNumber(status.numberReady) ?? 0;
  const updated = asNumber(status.updatedNumberScheduled) ?? 0;
  const misscheduled = asNumber(status.numberMisscheduled) ?? 0;
  const updateStrategy = asRecord(spec.updateStrategy);
  const updateType = asString(updateStrategy.type, "RollingUpdate");
  const maxUnavail = asString(asRecord(updateStrategy.rollingUpdate).maxUnavailable, "1");
  const tolerations = asArray(asRecord(asRecord(spec.template).spec).tolerations);
  return [
    {
      k: "Desired",
      v: String(desired),
      small: "eligible nodes",
      tip: "Nodes that should run this DaemonSet Pod.",
    },
    {
      k: "Ready",
      v: `${ready} / ${desired}`,
      small: `${misscheduled} misscheduled`,
      bar: replicaBar(ready, desired),
      tip: "Nodes with a Ready DaemonSet Pod.",
    },
    {
      k: "Updated",
      v: String(updated),
      small: updateType,
      tip: "Nodes running the current Pod template.",
    },
    {
      k: "Max Unavail",
      v: maxUnavail,
      small: "update throttle",
      tip: "Maximum nodes allowed unavailable during rolling update.",
    },
    {
      k: "Tolerations",
      v: String(tolerations.length),
      small: tolerations.length
        ? asString(asRecord(tolerations[0]).key, "wildcard").split("/").pop()
        : "none",
      tip: "Taint tolerations configured on the Pod template.",
    },
  ];
}

function buildReplicaSetStats({ meta, spec, status, createdAt }: StatsContext): HeaderStat[] {
  const desired = asNumber(spec.replicas) ?? asNumber(status.replicas) ?? 0;
  const ready = asNumber(status.readyReplicas) ?? 0;
  const fullyLabeled = asNumber(status.fullyLabeledReplicas) ?? 0;
  const available = asNumber(status.availableReplicas) ?? 0;
  const ownerRefs = asArray(meta.ownerReferences).map(asRecord);
  const owner = ownerRefs[0];
  return [
    {
      k: "Replicas",
      v: `${ready} / ${desired}`,
      small: desired === 0 ? "scaled down" : "ready",
      bar: replicaBar(ready, desired),
      tip: "Ready Pods versus desired ReplicaSet count.",
    },
    {
      k: "Fully Labeled",
      v: String(fullyLabeled),
      small: `available: ${available}`,
      tip: "Pods matching the full template label set.",
    },
    {
      k: "Controller",
      v: owner ? `${asString(owner.kind)}/${asString(owner.name)}` : "Standalone",
      small: owner ? "managed owner" : "no Deployment owner",
      tip: "Parent controller managing this ReplicaSet.",
    },
    {
      k: "Selector",
      v: formatSelector(asRecord(spec.selector)),
      small: `age ${relativeAge(createdAt)}`,
      tip: "Label selector matching owned Pods.",
    },
  ];
}

function buildJobStats({ spec, status, state }: StatsContext): HeaderStat[] {
  const completions = asNumber(spec.completions) ?? 1;
  const parallelism = asNumber(spec.parallelism) ?? 1;
  const backoffLimit = asNumber(spec.backoffLimit) ?? 6;
  const ttl = asNumber(spec.ttlSecondsAfterFinished);
  const mode = asString(spec.completionMode, "NonIndexed");
  const succeeded = asNumber(status.succeeded) ?? 0;
  const failed = asNumber(status.failed) ?? 0;
  const startTime = asString(status.startTime);
  const completionTime = asString(status.completionTime);
  let durationNote = state.label === "Failed" ? "check Events / Pods" : "in progress";
  if (startTime && completionTime) {
    const ms = new Date(completionTime).getTime() - new Date(startTime).getTime();
    if (Number.isFinite(ms) && ms >= 0) durationNote = `completed in ${compactDuration(ms)}`;
  }
  const barColor = state.label === "Failed" ? "coral" : "teal";
  const bar =
    state.label === "Failed"
      ? Array.from({ length: Math.min(Math.max(failed, 1), 8) }, () => "coral")
      : replicaBar(succeeded, completions, barColor, "amber");
  return [
    {
      k: "Status",
      v: state.label,
      small: durationNote,
      color: toneColor(state.tone),
      tip: "Overall Job execution status and elapsed duration.",
    },
    {
      k: "Completions",
      v: `${succeeded} / ${completions}`,
      small: `${mode} mode`,
      bar,
      tip: "Successful completions out of desired completions.",
    },
    {
      k: "Parallelism",
      v: String(parallelism),
      small: "max concurrent pods",
      tip: "Maximum Pods that can run in parallel.",
    },
    {
      k: "Backoff Limit",
      v: String(backoffLimit),
      small: `${failed} failed attempt${failed === 1 ? "" : "s"}`,
      color: failed > 0 ? "var(--coral)" : undefined,
      tip: "Retries permitted before marking the Job failed.",
    },
    {
      k: "TTL Cleanup",
      v: ttl != null ? `${ttl}s` : "None",
      small: ttl != null ? "auto-delete after finish" : "kept until deleted",
      tip: "Automatic deletion delay after completion.",
    },
  ];
}

function buildCronJobStats({ detail, spec, status }: StatsContext): HeaderStat[] {
  const schedule = asString(spec.schedule, "—");
  const suspended = asBool(spec.suspend) === true;
  const concurrency = asString(spec.concurrencyPolicy, "Allow");
  const activeJobs = asArray(status.active).length;
  const lastSchedule = asString(status.lastScheduleTime) || null;
  const succLimit = asNumber(spec.successfulJobsHistoryLimit) ?? 3;
  const failLimit = asNumber(spec.failedJobsHistoryLimit) ?? 1;
  return [
    {
      k: "Schedule",
      v: schedule,
      small: describeCron(schedule),
      tip: "Cron schedule expression and plain-language summary.",
    },
    {
      k: "State",
      v: suspended ? "Suspended" : "Active",
      small: `suspend: ${suspended}`,
      color: suspended ? "var(--fog)" : "var(--green)",
      tip: "Whether scheduled Job creation is active or paused.",
    },
    {
      k: "Active Jobs",
      v: String(activeJobs),
      small: `policy: ${concurrency}`,
      tip: "Currently running Jobs and concurrency policy.",
    },
    {
      k: "Last Scheduled",
      v: lastSchedule ? `${relativeAge(lastSchedule)} ago` : "never",
      small: detail.related.jobs.length ? `${detail.related.jobs.length} recorded run(s)` : "—",
      tip: "Time elapsed since the most recent scheduled run.",
    },
    {
      k: "History Limits",
      v: `${succLimit} ok / ${failLimit} fail`,
      small: asString(spec.timeZone) || "controller timezone",
      tip: "Retained successful and failed Job history counts.",
    },
  ];
}

export const WORKLOAD_STATS_BUILDERS: Record<string, StatsBuilder> = {
  Pod: buildPodStats,
  Deployment: buildDeploymentStats,
  StatefulSet: buildStatefulSetStats,
  DaemonSet: buildDaemonSetStats,
  ReplicaSet: buildReplicaSetStats,
  Job: buildJobStats,
  CronJob: buildCronJobStats,
};
