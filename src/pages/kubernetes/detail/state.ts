import type { KubeObjectDetail } from "../../../types/kubernetes";
import { normalizeKubeKind } from "../model";
import { asArray, asBool, asNumber, asRecord, asString } from "./types";

export interface ParsedCondition {
  type: string;
  status: string;
  reason: string;
  message: string;
  lastTransitionTime: string;
}

export function readConditions(obj: Record<string, unknown>): ParsedCondition[] {
  const status = asRecord(obj.status);
  return asArray(status.conditions).map((entry) => {
    const rec = asRecord(entry);
    return {
      type: asString(rec.type),
      status: asString(rec.status),
      reason: asString(rec.reason),
      message: asString(rec.message),
      lastTransitionTime: asString(rec.lastTransitionTime || rec.lastUpdateTime),
    };
  });
}

export const CONTAINER_ERROR_REASONS = new Set([
  "CrashLoopBackOff",
  "ImagePullBackOff",
  "ErrImagePull",
  "InvalidImageName",
  "CreateContainerConfigError",
  "CreateContainerError",
  "RunContainerError",
  "OOMKilled",
]);

export interface PodContainerProblem {
  container: string;
  reason: string;
  message: string;
  exitCode: number | null;
  isInit: boolean;
}

export function inspectPodContainerProblem(obj: Record<string, unknown>): PodContainerProblem | null {
  const status = asRecord(obj.status);
  const scan = (list: unknown[], isInit: boolean): PodContainerProblem | null => {
    for (const item of list) {
      const rec = asRecord(item);
      const name = asString(rec.name, "container");
      const state = asRecord(rec.state);
      const waiting = asRecord(state.waiting);
      const waitReason = asString(waiting.reason);
      if (waitReason && CONTAINER_ERROR_REASONS.has(waitReason)) {
        const lastTerm = asRecord(asRecord(rec.lastState).terminated);
        return {
          container: name,
          reason: waitReason,
          message: asString(waiting.message),
          exitCode: asNumber(lastTerm.exitCode),
          isInit,
        };
      }
      const terminated = asRecord(state.terminated);
      const termReason = asString(terminated.reason);
      const exitCode = asNumber(terminated.exitCode);
      if (termReason && (termReason === "OOMKilled" || (termReason === "Error" && exitCode !== 0))) {
        return {
          container: name,
          reason: termReason,
          message: asString(terminated.message),
          exitCode,
          isInit,
        };
      }
    }
    return null;
  };
  return scan(asArray(status.initContainerStatuses), true) ?? scan(asArray(status.containerStatuses), false);
}

/* ------------------------------------------------------------------ *
 * Headline Object State
 * ------------------------------------------------------------------ */

export function objectState(detail: KubeObjectDetail): { label: string; tone: string } {
  const kind = normalizeKubeKind(detail.kind);
  const obj = detail.object;
  const meta = asRecord(obj.metadata);
  const spec = asRecord(obj.spec);
  const status = asRecord(obj.status);
  const conditions = readConditions(obj);

  if (meta.deletionTimestamp) {
    return { label: "Terminating", tone: "amber" };
  }

  switch (kind) {
    case "Pod": {
      const problem = inspectPodContainerProblem(obj);
      if (problem) {
        return {
          label: problem.isInit ? `Init:${problem.reason}` : problem.reason,
          tone: "coral",
        };
      }
      for (const item of [...asArray(status.initContainerStatuses), ...asArray(status.containerStatuses)]) {
        const waitReason = asString(asRecord(asRecord(asRecord(item).state).waiting).reason);
        if (waitReason === "ContainerCreating" || waitReason === "PodInitializing") {
          return { label: waitReason, tone: "amber" };
        }
      }
      const phase = asString(status.phase, "Unknown");
      if (phase === "Running") return { label: "Running", tone: "green" };
      if (phase === "Succeeded") return { label: "Succeeded", tone: "teal" };
      if (phase === "Failed") return { label: "Failed", tone: "coral" };
      if (phase === "Pending") return { label: "Pending", tone: "amber" };
      return { label: phase, tone: "neutral" };
    }

    case "Deployment":
    case "StatefulSet":
    case "ReplicaSet": {
      const desired =
        asNumber(spec.replicas) ?? (kind === "ReplicaSet" ? (asNumber(status.replicas) ?? 0) : 1);
      const ready = asNumber(status.readyReplicas) ?? 0;
      const available = asNumber(status.availableReplicas);
      const updated = asNumber(status.updatedReplicas);
      if (desired === 0) return { label: "Scaled to 0", tone: "neutral" };
      const allReady =
        ready >= desired &&
        (available == null || available >= desired) &&
        (updated == null || updated >= desired);
      if (allReady) return { label: "Healthy", tone: "green" };
      if (conditions.some((c) => c.type === "ReplicaFailure" && c.status === "True")) {
        return { label: "Degraded", tone: "coral" };
      }
      if (
        updated != null &&
        updated < desired &&
        conditions.some((c) => c.type === "Progressing" && c.status === "True")
      ) {
        return { label: "Progressing", tone: "amber" };
      }
      return { label: "Degraded", tone: "amber" };
    }

    case "DaemonSet": {
      const desired = asNumber(status.desiredNumberScheduled) ?? 0;
      const ready = asNumber(status.numberReady) ?? 0;
      const misscheduled = asNumber(status.numberMisscheduled) ?? 0;
      if (desired === 0) return { label: "Scaled to 0", tone: "neutral" };
      if (ready >= desired && misscheduled === 0) return { label: "Healthy", tone: "green" };
      return { label: "Degraded", tone: "amber" };
    }

    case "Job": {
      if (asBool(spec.suspend) === true) return { label: "Suspended", tone: "neutral" };
      if (conditions.some((c) => c.type === "Complete" && c.status === "True")) {
        return { label: "Succeeded", tone: "teal" };
      }
      if (conditions.some((c) => c.type === "Failed" && c.status === "True")) {
        return { label: "Failed", tone: "coral" };
      }
      if (conditions.some((c) => c.type === "Suspended" && c.status === "True")) {
        return { label: "Suspended", tone: "neutral" };
      }
      const succeeded = asNumber(status.succeeded) ?? 0;
      const failed = asNumber(status.failed) ?? 0;
      const active = asNumber(status.active) ?? 0;
      const completions = asNumber(spec.completions) ?? 1;
      if (failed > 0 && active === 0) return { label: "Failed", tone: "coral" };
      if (succeeded >= completions && completions > 0) return { label: "Succeeded", tone: "teal" };
      if (active > 0) return { label: "Active", tone: "green" };
      return { label: "Pending", tone: "amber" };
    }

    case "CronJob":
      return asBool(spec.suspend) === true
        ? { label: "Suspended", tone: "neutral" }
        : { label: "Active", tone: "green" };

    case "Ingress": {
      const health = detail.related.backendHealth;
      if (health.some((b) => !b.exists)) return { label: "Missing Backend", tone: "coral" };
      if (health.some((b) => b.totalEndpoints === 0 || b.readyEndpoints === 0)) {
        return { label: "Degraded", tone: "amber" };
      }
      return { label: "Healthy", tone: "green" };
    }

    case "Service": {
      const svcType = asString(spec.type, "ClusterIP");
      const clusterIP = asString(spec.clusterIP);
      if (svcType === "ExternalName") return { label: "ExternalName", tone: "lav" };
      const hasSelector = Object.keys(asRecord(spec.selector)).length > 0;
      if (hasSelector) {
        const total = detail.related.endpoints.length;
        const ready = detail.related.endpoints.filter((e) => e.ready).length;
        if (total === 0) return { label: "0/0 Endpoints", tone: "amber" };
        if (ready === 0) return { label: `0/${total} Endpoints`, tone: "amber" };
      }
      if (clusterIP === "None") return { label: "Headless", tone: "neutral" };
      if (svcType === "LoadBalancer") return { label: "LoadBalancer", tone: "teal" };
      if (svcType === "NodePort") return { label: "NodePort", tone: "teal" };
      return { label: "ClusterIP", tone: "teal" };
    }

    case "ConfigMap":
    case "Secret":
      return asBool(obj.immutable) === true
        ? { label: "Immutable", tone: "violet" }
        : { label: "Active", tone: "green" };

    case "PVC": {
      const phase = asString(status.phase, "Pending");
      if (phase === "Bound") return { label: "Bound", tone: "green" };
      if (phase === "Pending") return { label: "Pending", tone: "amber" };
      if (phase === "Lost") return { label: "Lost", tone: "coral" };
      return { label: phase, tone: "neutral" };
    }

    case "PV": {
      const phase = asString(status.phase, "Available");
      if (phase === "Bound") return { label: "Bound", tone: "green" };
      if (phase === "Available") return { label: "Available", tone: "teal" };
      if (phase === "Released") return { label: "Released", tone: "amber" };
      if (phase === "Failed") return { label: "Failed", tone: "coral" };
      return { label: phase, tone: "neutral" };
    }

    case "HPA": {
      const degraded = conditions.some(
        (c) => (c.type === "ScalingActive" || c.type === "AbleToScale") && c.status === "False",
      );
      return degraded ? { label: "Degraded", tone: "amber" } : { label: "Active", tone: "green" };
    }

    case "PDB": {
      const expected = asNumber(status.expectedPods) ?? 0;
      const current = asNumber(status.currentHealthy) ?? 0;
      const desired = asNumber(status.desiredHealthy) ?? 0;
      if (expected > 0 && current < desired) return { label: "Degraded", tone: "amber" };
      return { label: "Healthy", tone: "green" };
    }

    case "Namespace": {
      const phase = asString(status.phase, "Active");
      return phase === "Active"
        ? { label: "Active", tone: "green" }
        : { label: phase, tone: phase === "Terminating" ? "amber" : "neutral" };
    }

    case "Node": {
      const readyCond = conditions.find((c) => c.type === "Ready");
      if (readyCond && readyCond.status !== "True") return { label: "NotReady", tone: "coral" };
      if (asBool(spec.unschedulable) === true) return { label: "SchedulingDisabled", tone: "amber" };
      return { label: "Ready", tone: "green" };
    }

    case "NetworkPolicy":
    case "StorageClass":
    case "ResourceQuota":
    case "LimitRange":
    case "ServiceAccount":
    case "Role":
    case "ClusterRole":
    case "RoleBinding":
    case "ClusterRoleBinding":
      return { label: "Active", tone: "green" };

    default: {
      const readyCond = conditions.find((c) => c.type === "Ready" || c.type === "Available");
      if (readyCond) {
        if (readyCond.status === "True") return { label: "Ready", tone: "green" };
        if (readyCond.status === "False") return { label: "NotReady", tone: "coral" };
      }
      const phase = asString(status.phase || status.state);
      if (phase) {
        const lower = phase.toLowerCase();
        if (["ready", "running", "active", "bound", "healthy", "synced"].includes(lower)) {
          return { label: phase, tone: "green" };
        }
        if (["failed", "error", "degraded", "lost"].includes(lower)) {
          return { label: phase, tone: "coral" };
        }
        if (["pending", "progressing", "waiting"].includes(lower)) {
          return { label: phase, tone: "amber" };
        }
        return { label: phase, tone: "neutral" };
      }
      return { label: "Active", tone: "neutral" };
    }
  }
}

/* ------------------------------------------------------------------ *
 * Header KPI Stats (4-6 per kind)
 * ------------------------------------------------------------------ */
