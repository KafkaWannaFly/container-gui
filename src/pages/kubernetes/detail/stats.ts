import { compactDuration } from "../../../lib/format";
import type { KubeObjectDetail } from "../../../types/kubernetes";
import { normalizeKubeKind, relativeAge } from "../model";
import {
  abbreviateAccessMode,
  describeCron,
  extractNodeRoles,
  formatBinaryBytes,
  formatCpu,
  formatSelector,
  parseKubeQuantity,
  quotaUsagePct,
  replicaBar,
  sumPodRequests,
  toneColor,
} from "./formatting";
import { objectState } from "./state";
import { asArray, asBool, asNumber, asRecord, asString, asStringRecord } from "./types";

export interface HeaderStat {
  k: string;
  v: string;
  small?: string;
  color?: string;
  bar?: string[];
  tip?: string;
}

export function buildHeaderStats(detail: KubeObjectDetail): HeaderStat[] {
  const kind = normalizeKubeKind(detail.kind);
  const obj = detail.object;
  const meta = asRecord(obj.metadata);
  const spec = asRecord(obj.spec);
  const status = asRecord(obj.status);
  const labels = asStringRecord(meta.labels);
  const annotations = asStringRecord(meta.annotations);
  const createdAt = asString(meta.creationTimestamp) || null;
  const state = objectState(detail);

  switch (kind) {
    case "Pod": {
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

    case "Deployment": {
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

    case "StatefulSet": {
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

    case "DaemonSet": {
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

    case "ReplicaSet": {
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

    case "Job": {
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

    case "CronJob": {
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

    case "Ingress": {
      const className =
        asString(spec.ingressClassName) || annotations["kubernetes.io/ingress.class"] || "default";
      const lbIngress = asArray(asRecord(status.loadBalancer).ingress).map(asRecord);
      const addr = lbIngress.map((i) => asString(i.ip || i.hostname)).filter(Boolean)[0] ?? "";
      const rules = asArray(spec.rules).map(asRecord);
      const hosts = rules.map((r) => asString(r.host, "*"));
      const totalPaths = rules.reduce((sum, r) => sum + asArray(asRecord(r.http).paths).length, 0);
      const broken = detail.related.backendHealth.filter((b) => !b.exists).length;
      const tls = asArray(spec.tls).map(asRecord);
      const tlsSecrets = tls.map((t) => asString(t.secretName)).filter(Boolean);
      return [
        {
          k: "Class",
          v: className,
          small: "ingressClassName",
          tip: "Ingress controller class handling this Ingress.",
        },
        {
          k: "Address",
          v: addr || "Pending",
          small: addr ? "load balancer" : "awaiting controller",
          tip: "External IP or hostname assigned by the Ingress controller.",
        },
        {
          k: "Hosts",
          v: String(hosts.length),
          small: hosts.slice(0, 2).join(" · ") || "wildcard",
          tip: "Configured virtual hosts.",
        },
        {
          k: "Paths",
          v: String(totalPaths),
          small: broken > 0 ? `${broken} broken backend${broken === 1 ? "" : "s"}` : "all backends valid",
          color: broken > 0 ? "var(--coral)" : undefined,
          tip: "Total HTTP path rules and backend validation status.",
        },
        {
          k: "TLS",
          v: tls.length ? `${tls.length} cert${tls.length === 1 ? "" : "s"}` : "None",
          small: tlsSecrets.length ? tlsSecrets.slice(0, 2).join(", ") : "HTTP only",
          color: tls.length ? "var(--teal)" : undefined,
          tip: "TLS certificates bound to this Ingress.",
        },
      ];
    }

    case "Service": {
      const svcType = asString(spec.type, "ClusterIP");
      const clusterIP = asString(spec.clusterIP, "None");
      const ports = asArray(spec.ports).map(asRecord);
      const portSummary =
        ports.length === 0
          ? "—"
          : ports.length === 1
            ? `${asString(ports[0].port)} → ${asString(ports[0].targetPort || ports[0].port)}`
            : `${ports.length} ports`;
      const protos = [...new Set(ports.map((p) => asString(p.protocol, "TCP")))].join(", ");
      const eps = detail.related.endpoints;
      const readyEps = eps.filter((e) => e.ready).length;
      const isExt = svcType === "ExternalName";
      return [
        {
          k: "Type",
          v: svcType,
          small: isExt
            ? "DNS CNAME alias"
            : clusterIP === "None"
              ? "headless service"
              : svcType === "ClusterIP"
                ? "internal VIP"
                : svcType === "NodePort"
                  ? "node-level port"
                  : "external LB",
          color: isExt ? "var(--lav)" : undefined,
          tip: "Kubernetes Service exposure type.",
        },
        isExt
          ? {
              k: "External Name",
              v: asString(spec.externalName, "—"),
              small: "resolved by CoreDNS",
              tip: "CNAME target returned by cluster DNS.",
            }
          : {
              k: "Cluster IP",
              v: clusterIP,
              small: asString(spec.ipFamilyPolicy, "SingleStack"),
              tip: "Cluster-internal virtual IP address.",
            },
        {
          k: "Ports",
          v: portSummary,
          small: protos || "no ports",
          tip: "Service port to target container port mapping.",
        },
        {
          k: "Endpoints",
          v: isExt ? "N/A" : `${readyEps} / ${eps.length}`,
          small: isExt
            ? "no selector"
            : eps.length === 0
              ? "no pods matched"
              : readyEps === eps.length
                ? "all ready"
                : `${eps.length - readyEps} not ready`,
          color: isExt
            ? undefined
            : readyEps === 0
              ? "var(--amber)"
              : readyEps === eps.length
                ? "var(--green)"
                : "var(--amber)",
          tip: "Ready backend endpoints out of total EndpointSlice addresses.",
        },
        {
          k: "Session Affinity",
          v: asString(spec.sessionAffinity, "None"),
          small: asString(spec.internalTrafficPolicy, "Cluster"),
          tip: "Client session stickiness and internal traffic routing policy.",
        },
      ];
    }

    case "NetworkPolicy": {
      const types = asArray(spec.policyTypes).map((t) => asString(t));
      const effectiveTypes = types.length ? types : ["Ingress"];
      const sel = formatSelector(asRecord(spec.podSelector));
      const ingressRules = asArray(spec.ingress);
      const egressRules = asArray(spec.egress);
      const hasIngress = effectiveTypes.includes("Ingress");
      const hasEgress = effectiveTypes.includes("Egress");
      return [
        {
          k: "Policy Types",
          v: effectiveTypes.join(", "),
          small: hasIngress && hasEgress ? "both directions isolated" : "single direction",
          tip: "Traffic directions restricted by this NetworkPolicy.",
        },
        {
          k: "Pod Selector",
          v: sel === "{}" ? "{} (All Pods)" : sel,
          small: sel === "{}" ? "namespace-wide" : "selected pods",
          color: sel === "{}" ? "var(--amber)" : undefined,
          tip: "Label selector choosing which Pods this policy isolates.",
        },
        {
          k: "Affected Pods",
          v: String(detail.related.pods.length),
          small: detail.namespace ? `in ${detail.namespace}` : undefined,
          tip: "Pods currently matched by podSelector.",
        },
        {
          k: "Ingress Rules",
          v: hasIngress ? String(ingressRules.length) : "Open",
          small: hasIngress
            ? ingressRules.length === 0
              ? "deny all inbound"
              : "allow rule(s)"
            : "not isolated",
          color: hasIngress && ingressRules.length === 0 ? "var(--coral)" : undefined,
          tip: "Number of allowed inbound rules.",
        },
        {
          k: "Egress Rules",
          v: hasEgress ? String(egressRules.length) : "Open",
          small: hasEgress
            ? egressRules.length === 0
              ? "deny all outbound"
              : "allow rule(s)"
            : "not isolated",
          color: hasEgress && egressRules.length === 0 ? "var(--coral)" : undefined,
          tip: "Number of allowed outbound rules.",
        },
      ];
    }

    case "ConfigMap": {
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

    case "Secret": {
      const secType = asString(obj.type, "Opaque");
      const shortType = secType.startsWith("kubernetes.io/")
        ? secType.slice("kubernetes.io/".length)
        : secType;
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

    case "PVC": {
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
          small: consumers.length ? consumers[0].name : "unused",
          tip: "Pods currently mounting this claim.",
        },
      ];
    }

    case "PV": {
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

    case "StorageClass": {
      const isDefault =
        annotations["storageclass.kubernetes.io/is-default-class"] === "true" ||
        annotations["storageclass.beta.kubernetes.io/is-default-class"] === "true";
      const provisioner = asString(obj.provisioner, "—");
      const shortProv = provisioner.includes("/")
        ? (provisioner.split("/").pop() ?? provisioner)
        : provisioner;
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

    case "HPA": {
      const minReplicas = asNumber(spec.minReplicas) ?? 1;
      const maxReplicas = asNumber(spec.maxReplicas) ?? 1;
      const current = asNumber(status.currentReplicas) ?? 0;
      const desired = asNumber(status.desiredReplicas) ?? 0;
      const target = asRecord(spec.scaleTargetRef);
      const lastScale = asString(status.lastScaleTime) || null;
      const specMetrics = asArray(spec.metrics).map(asRecord);
      const curMetrics = asArray(status.currentMetrics).map(asRecord);

      const stats: HeaderStat[] = [
        {
          k: "Replicas",
          v: String(current),
          small: `range: ${minReplicas} – ${maxReplicas}`,
          tip: "Current replica count and min/max bounds.",
        },
        {
          k: "Desired",
          v: String(desired),
          small: target.name ? `target: ${asString(target.kind)}/${asString(target.name)}` : undefined,
          tip: "Replica count calculated by the autoscaler.",
        },
      ];

      for (let i = 0; i < Math.min(specMetrics.length, 2); i++) {
        const sm = specMetrics[i];
        const res = asRecord(sm.resource);
        const name = asString(res.name || sm.type, `Metric ${i + 1}`);
        const targetObj = asRecord(res.target);
        const targetStr =
          targetObj.averageUtilization != null
            ? `${asString(targetObj.averageUtilization)}%`
            : asString(targetObj.averageValue || targetObj.value, "—");
        const cm = curMetrics[i] ? asRecord(asRecord(curMetrics[i]).resource) : {};
        const curObj = asRecord(cm.current);
        const curStr =
          curObj.averageUtilization != null
            ? `${asString(curObj.averageUtilization)}%`
            : asString(curObj.averageValue || curObj.value, "—");
        stats.push({
          k: `${name.toUpperCase()} Metric`,
          v: `${curStr} / ${targetStr}`,
          small: asString(targetObj.type, asString(sm.type)),
          color: curStr !== "—" ? "var(--green)" : undefined,
          tip: `Current versus target value for ${name}.`,
        });
      }

      stats.push({
        k: "Last Scale",
        v: lastScale ? `${relativeAge(lastScale)} ago` : "never",
        small: `${specMetrics.length} metric rule(s)`,
        tip: "Time since the last autoscaling adjustment.",
      });
      return stats;
    }

    case "PDB": {
      const minAvail = spec.minAvailable;
      const maxUnavail = spec.maxUnavailable;
      const current = asNumber(status.currentHealthy) ?? 0;
      const desired = asNumber(status.desiredHealthy) ?? 0;
      const expected = asNumber(status.expectedPods) ?? 0;
      const allowed = asNumber(status.disruptionsAllowed) ?? 0;
      return [
        {
          k: minAvail != null ? "Min Available" : "Max Unavailable",
          v: minAvail != null ? asString(minAvail) : maxUnavail != null ? asString(maxUnavail) : "—",
          small: "budget rule",
          tip: "Configured disruption budget threshold.",
        },
        {
          k: "Current Healthy",
          v: `${current} / ${expected}`,
          small: `desired healthy ≥ ${desired}`,
          color: current >= desired ? "var(--green)" : "var(--amber)",
          tip: "Healthy Pods out of expected matched Pods.",
        },
        {
          k: "Allowed Disruptions",
          v: String(allowed),
          small: allowed > 0 ? "drain safe" : "evictions blocked",
          color: allowed > 0 ? "var(--green)" : "var(--amber)",
          tip: "Voluntary evictions currently permitted by this PDB.",
        },
        {
          k: "Selector",
          v: formatSelector(asRecord(spec.selector)),
          small: `${detail.related.pods.length} pod(s) matched`,
          tip: "Label selector choosing protected Pods.",
        },
      ];
    }

    case "ResourceQuota": {
      const hard = asStringRecord(status.hard ?? spec.hard);
      const used = asStringRecord(status.used);
      const entries = Object.entries(hard).slice(0, 5);
      if (entries.length === 0) {
        return [
          { k: "Tracked Resources", v: "0", small: "no hard limits" },
          { k: "Age", v: relativeAge(createdAt) },
        ];
      }
      return entries.map(([resource, hardVal]) => {
        const usedVal = used[resource] ?? "0";
        const pct = quotaUsagePct(usedVal, hardVal);
        const label = resource
          .replace(/^count\//, "")
          .replace("persistentvolumeclaims", "PVCs")
          .replace(/^requests\./, "Req ");
        return {
          k: label,
          v: `${usedVal} / ${hardVal}`,
          small: pct != null ? `${pct}% used` : undefined,
          color:
            pct != null && pct >= 90 ? "var(--coral)" : pct != null && pct >= 75 ? "var(--amber)" : undefined,
          tip: `Quota usage for ${resource}.`,
        };
      });
    }

    case "LimitRange": {
      const limits = asArray(spec.limits).map(asRecord);
      const types = [...new Set(limits.map((l) => asString(l.type, "Container")))];
      const containerLimit = limits.find((l) => asString(l.type) === "Container") ?? limits[0] ?? {};
      const defReq = asStringRecord(containerLimit.defaultRequest);
      const defLim = asStringRecord(containerLimit.default);
      const min = asStringRecord(containerLimit.min);
      const max = asStringRecord(containerLimit.max);
      return [
        {
          k: "Scope Type",
          v: types.join(", ") || "—",
          small: `${limits.length} limit rule${limits.length === 1 ? "" : "s"}`,
          tip: "Object types constrained by this LimitRange.",
        },
        {
          k: "Default CPU",
          v: defReq.cpu || defLim.cpu ? `${defReq.cpu || "—"} / ${defLim.cpu || "—"}` : "—",
          small: "req / limit",
          tip: "Default CPU request and limit injected at admission.",
        },
        {
          k: "Default Mem",
          v: defReq.memory || defLim.memory ? `${defReq.memory || "—"} / ${defLim.memory || "—"}` : "—",
          small: "req / limit",
          tip: "Default memory request and limit injected at admission.",
        },
        {
          k: "Bounds",
          v: max.cpu || max.memory ? `${max.cpu || "—"} · ${max.memory || "—"}` : "—",
          small: min.cpu || min.memory ? `min ${min.cpu || "—"} · ${min.memory || "—"}` : "max cpu · mem",
          tip: "Minimum and maximum permitted resource bounds.",
        },
      ];
    }

    case "ServiceAccount": {
      const automount = asBool(obj.automountServiceAccountToken);
      const pullSecrets = asArray(obj.imagePullSecrets)
        .map((s) => asString(asRecord(s).name))
        .filter(Boolean);
      const bindings = detail.related.roleBindings;
      const consumers = detail.related.consumers;
      return [
        {
          k: "Token Automount",
          v: automount === false ? "false" : "true",
          small: automount == null ? "default behavior" : "explicitly set",
          tip: "Whether Pods using this ServiceAccount automatically mount an API token.",
        },
        {
          k: "ImagePullSecrets",
          v: String(pullSecrets.length),
          small: pullSecrets.slice(0, 2).join(", ") || "none",
          tip: "Registry credential Secrets inherited by Pods.",
        },
        {
          k: "Bound Roles",
          v: String(bindings.length),
          small: bindings[0]?.roleName || "none",
          tip: "RoleBindings and ClusterRoleBindings referencing this ServiceAccount.",
        },
        {
          k: "Used By",
          v: String(consumers.length),
          small: consumers.length ? "workload(s) / pod(s)" : "unused",
          tip: "Workloads and Pods running as this ServiceAccount.",
        },
      ];
    }

    case "Role":
    case "ClusterRole": {
      const rules = asArray(obj.rules).map(asRecord);
      const apiGroups = new Set<string>();
      const writeVerbs = new Set<string>();
      for (const rule of rules) {
        for (const group of asArray(rule.apiGroups)) apiGroups.add(asString(group) || "core");
        for (const verb of asArray(rule.verbs)) {
          const v = asString(verb);
          if (["*", "create", "update", "patch", "delete", "deletecollection"].includes(v)) {
            writeVerbs.add(v);
          }
        }
      }
      const writes = [...writeVerbs];
      const destructive = writes.some((v) => v === "*" || v === "delete" || v === "deletecollection");
      return [
        {
          k: "Scope",
          v: kind === "ClusterRole" ? "Cluster" : "Namespace",
          small: detail.namespace ?? "cluster-wide",
          tip: "RBAC scope of this Role.",
        },
        {
          k: "Policy Rules",
          v: String(rules.length),
          small: `${apiGroups.size} API group${apiGroups.size === 1 ? "" : "s"}`,
          tip: "Number of RBAC policy rules declared.",
        },
        {
          k: "Write Access",
          v: writes.length ? writes.slice(0, 3).join(", ") : "Read-only",
          small: writes.length > 3 ? `+${writes.length - 3} more verbs` : undefined,
          color: destructive ? "var(--coral)" : writes.length ? "var(--amber)" : "var(--green)",
          tip: "Mutating or destructive verbs granted by this Role.",
        },
        {
          k: "Bindings",
          v: String(detail.related.roleBindings.length),
          small: "referencing this role",
          tip: "Bindings granting this Role to subjects.",
        },
      ];
    }

    case "RoleBinding":
    case "ClusterRoleBinding": {
      const roleRef = asRecord(obj.roleRef);
      const subjects = asArray(obj.subjects).map(asRecord);
      const kinds = [...new Set(subjects.map((s) => asString(s.kind)))].filter(Boolean);
      return [
        {
          k: "Scope",
          v: kind === "ClusterRoleBinding" ? "Cluster" : "Namespace",
          small: detail.namespace ?? "cluster-wide",
          tip: "Scope where granted permissions apply.",
        },
        {
          k: "Role Ref",
          v: asString(roleRef.name, "—"),
          small: asString(roleRef.kind, "Role"),
          tip: "Role or ClusterRole referenced by this binding.",
        },
        {
          k: "Subjects",
          v: String(subjects.length),
          small: kinds.join(", ") || "none",
          tip: "Users, Groups, or ServiceAccounts bound to the role.",
        },
        {
          k: "Age",
          v: relativeAge(createdAt),
          small: `rv ${asString(meta.resourceVersion, "—")}`,
          tip: "Elapsed time since creation.",
        },
      ];
    }

    case "Namespace": {
      const inv = detail.related.namespaceInventory;
      const countOf = (kinds: string[]) =>
        inv.filter((item) => kinds.includes(normalizeKubeKind(item.kind))).reduce((s, i) => s + i.count, 0);
      const workloads = countOf(["Deployment", "StatefulSet", "DaemonSet", "ReplicaSet", "Job", "CronJob"]);
      const pods = countOf(["Pod"]) || detail.related.pods.length;
      const services = countOf(["Service"]);
      const ingresses = countOf(["Ingress"]);
      return [
        {
          k: "Phase",
          v: state.label,
          small: state.label === "Active" ? "healthy" : "terminating",
          color: toneColor(state.tone),
          tip: "Current Namespace lifecycle phase.",
        },
        {
          k: "Workloads",
          v: String(workloads),
          small: "controllers & jobs",
          tip: "Total workload controllers in this namespace.",
        },
        {
          k: "Pods",
          v: String(pods),
          small: `${inv.reduce((s, i) => s + i.count, 0)} total objects`,
          tip: "Pods currently running or pending in this namespace.",
        },
        {
          k: "Services",
          v: String(services),
          small: ingresses ? `${ingresses} Ingress${ingresses === 1 ? "" : "es"}` : "no Ingresses",
          tip: "Services and Ingresses in this namespace.",
        },
        {
          k: "Quotas",
          v: `${detail.related.quotas.length} quota · ${detail.related.limitRanges.length} limit`,
          small: "namespace governance",
          tip: "ResourceQuota and LimitRange policies active in this namespace.",
        },
      ];
    }

    case "Node": {
      const roles = extractNodeRoles(labels);
      const alloc = asStringRecord(status.allocatable);
      const cap = asStringRecord(status.capacity);
      const info = asRecord(status.nodeInfo);
      const allocMemBytes = parseKubeQuantity(alloc.memory ?? "");
      const capMemBytes = parseKubeQuantity(cap.memory ?? "");
      const unschedulable = asBool(spec.unschedulable) === true;
      return [
        {
          k: "Status",
          v: state.label,
          small: unschedulable ? "cordoned" : "schedulable",
          color: toneColor(state.tone),
          tip: "Kubelet readiness and scheduling availability.",
        },
        {
          k: "Roles",
          v: roles.join(", ") || "worker",
          small: asString(info.architecture, "amd64"),
          tip: "Node roles from node-role.kubernetes.io/* labels.",
        },
        {
          k: "CPU Alloc",
          v: alloc.cpu ? `${alloc.cpu} cpus` : "—",
          small: cap.cpu ? `cap ${cap.cpu}` : undefined,
          tip: "Allocatable CPU versus total node capacity.",
        },
        {
          k: "Mem Alloc",
          v: allocMemBytes != null ? formatBinaryBytes(allocMemBytes) : alloc.memory || "—",
          small: capMemBytes != null ? `cap ${formatBinaryBytes(capMemBytes)}` : undefined,
          tip: "Allocatable memory versus total node capacity.",
        },
        {
          k: "Pods",
          v: `${detail.related.pods.length} / ${alloc.pods || cap.pods || "—"}`,
          small: "scheduled / capacity",
          tip: "Scheduled Pods versus maximum Pod capacity on this node.",
        },
        {
          k: "Kubelet",
          v: asString(info.kubeletVersion, "—"),
          small: `${asString(info.operatingSystem, "linux")}/${asString(info.architecture, "amd64")}`,
          tip: "Kubelet version and node OS/architecture.",
        },
      ];
    }

    default:
      return [
        {
          k: "Kind",
          v: detail.kind,
          small: detail.apiVersion,
          tip: "Custom Resource kind and API version.",
        },
        {
          k: "State",
          v: state.label,
          color: toneColor(state.tone),
          tip: "Derived from status.conditions or status.phase.",
        },
        {
          k: "Scope",
          v: detail.namespace ?? "Cluster",
          small: detail.namespace ? "namespaced" : "cluster-scoped",
          tip: "Resource scope.",
        },
        {
          k: "Age",
          v: relativeAge(createdAt),
          small: `rv ${asString(meta.resourceVersion, "—")}`,
          tip: "Elapsed time since creation.",
        },
      ];
  }
}

/* ------------------------------------------------------------------ *
 * Diagnostic Banner Detection
 * ------------------------------------------------------------------ */
