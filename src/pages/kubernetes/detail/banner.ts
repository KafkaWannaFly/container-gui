import YAML from "yaml";
import type { KubeObjectDetail } from "../../../types/kubernetes";
import { normalizeKubeKind } from "../model";
import { formatSelector } from "./formatting";
import { readConditions, inspectPodContainerProblem } from "./state";
import { isKnownKubeKind } from "./tabs";
import { asArray, asBool, asNumber, asRecord, asString } from "./types";

export interface DiagnosticBanner {
  tone: "warn" | "error" | "info";
  title: string;
  text: string;
}

export function diagnosticBanner(detail: KubeObjectDetail): DiagnosticBanner | null {
  const kind = normalizeKubeKind(detail.kind);
  const obj = detail.object;
  const meta = asRecord(obj.metadata);
  const spec = asRecord(obj.spec);
  const status = asRecord(obj.status);
  const conditions = readConditions(obj);

  if (!isKnownKubeKind(detail.kind)) {
    return {
      tone: "info",
      title: "Generic CRD Fallback — Shared Tabs Only",
      text: `No specialized view is registered for "${detail.apiVersion} ${detail.kind}", so Container GUI renders the 4 universal Shared Tabs (Overview, Relationships, Events, and YAML).`,
    };
  }

  switch (kind) {
    case "Pod": {
      const problem = inspectPodContainerProblem(obj);
      if (problem) {
        const exitNote = problem.exitCode != null ? ` (exit code ${problem.exitCode})` : "";
        if (problem.reason === "CrashLoopBackOff") {
          return {
            tone: "error",
            title: "Container crashing repeatedly (CrashLoopBackOff)",
            text:
              problem.message ||
              `Container "${problem.container}" exited${exitNote} and kubelet is backing off before restarting it.`,
          };
        }
        if (
          problem.reason === "ImagePullBackOff" ||
          problem.reason === "ErrImagePull" ||
          problem.reason === "InvalidImageName"
        ) {
          return {
            tone: "error",
            title: `Container image cannot be pulled (${problem.reason})`,
            text:
              problem.message ||
              `Container "${problem.container}" failed to pull its image. Check image name, tag, and imagePullSecrets.`,
          };
        }
        return {
          tone: "error",
          title: `Container failure (${problem.reason})`,
          text: problem.message || `Container "${problem.container}" entered ${problem.reason}${exitNote}.`,
        };
      }
      const phase = asString(status.phase);
      const schedCond = conditions.find((c) => c.type === "PodScheduled" && c.status === "False");
      if (schedCond) {
        return {
          tone: "warn",
          title: `Pod cannot be scheduled (${schedCond.reason || "Unschedulable"})`,
          text:
            schedCond.message || "Waiting for a cluster node with sufficient capacity and matching rules.",
        };
      }
      if (phase === "Pending") {
        const lastWarn = detail.events.find((e) => e.type === "Warning");
        return {
          tone: "warn",
          title: "Pod is Pending",
          text: lastWarn?.message || "Waiting for scheduling, image pull, or volume attachment to complete.",
        };
      }
      if (phase === "Failed") {
        return {
          tone: "error",
          title: `Pod failed${status.reason ? ` (${asString(status.reason)})` : ""}`,
          text: asString(
            status.message,
            "Pod terminated with an error. Inspect Logs and Events for details.",
          ),
        };
      }
      return null;
    }

    case "Deployment":
    case "StatefulSet":
    case "ReplicaSet": {
      const desired =
        asNumber(spec.replicas) ?? (kind === "ReplicaSet" ? (asNumber(status.replicas) ?? 0) : 1);
      const ready = asNumber(status.readyReplicas) ?? 0;
      if (desired === 0) {
        return {
          tone: "info",
          title: "Workload is scaled to 0 replicas",
          text: "No Pods are currently running. Inspect the Pod Template tab to verify images and config before scaling up.",
        };
      }
      if (ready < desired) {
        const failCond = conditions.find(
          (c) =>
            (c.type === "Available" && c.status === "False") ||
            (c.type === "ReplicaFailure" && c.status === "True"),
        );
        return {
          tone: "warn",
          title: `${detail.kind} has ${ready} of ${desired} replicas ready`,
          text:
            failCond?.message ||
            "Some replicas are not yet ready. Check the Pods and Events tabs to diagnose startup issues.",
        };
      }
      if (kind === "ReplicaSet" && asArray(meta.ownerReferences).length === 0) {
        return {
          tone: "info",
          title: "Standalone ReplicaSet (no Deployment controller)",
          text: "This ReplicaSet has no ownerReferences, so it manages its own Pods directly without rolling-update revision history.",
        };
      }
      return null;
    }

    case "Job": {
      const failCond = conditions.find((c) => c.type === "Failed" && c.status === "True");
      const failed = asNumber(status.failed) ?? 0;
      const active = asNumber(status.active) ?? 0;
      if (failCond || (failed > 0 && active === 0)) {
        return {
          tone: "error",
          title: `Job failed${failCond?.reason ? ` (${failCond.reason})` : ""}`,
          text:
            failCond?.message ||
            `${failed} Pod attempt${failed === 1 ? "" : "s"} failed and no active Pods remain.`,
        };
      }
      return null;
    }

    case "CronJob": {
      if (asBool(spec.suspend) === true) {
        return {
          tone: "info",
          title: "CronJob is suspended",
          text: "Subsequent scheduled runs are paused. Click Resume in the header to re-enable scheduled runs, or Trigger now for an ad-hoc run.",
        };
      }
      return null;
    }

    case "Ingress": {
      const missing = detail.related.backendHealth.filter((b) => !b.exists);
      if (missing.length > 0) {
        const names = missing.map((b) => `"${b.serviceName}"`).join(", ");
        return {
          tone: "error",
          title: `${missing.length} backend Service${missing.length === 1 ? " does" : "s do"} not exist`,
          text: `Backend Service${missing.length === 1 ? "" : "s"} ${names} could not be found in ${detail.namespace ?? "this namespace"}. Requests to affected paths will fail with 503.`,
        };
      }
      const unready = detail.related.backendHealth.filter((b) => b.readyEndpoints === 0);
      if (unready.length > 0) {
        const names = unready.map((b) => `"${b.serviceName}"`).join(", ");
        return {
          tone: "warn",
          title: `${unready.length} backend Service${unready.length === 1 ? " has" : "s have"} 0 ready endpoints`,
          text: `Service${unready.length === 1 ? "" : "s"} ${names} currently have no ready backing Pods.`,
        };
      }
      return null;
    }

    case "Service": {
      const svcType = asString(spec.type, "ClusterIP");
      if (svcType === "ExternalName") return null;
      const selector = asRecord(spec.selector);
      if (Object.keys(selector).length === 0) return null;
      const eps = detail.related.endpoints;
      const ready = eps.filter((e) => e.ready).length;
      if (eps.length === 0) {
        return {
          tone: "warn",
          title: "No backing Pods match this Service selector",
          text: `Selector ${formatSelector(selector)} matched 0 endpoints in namespace ${detail.namespace ?? "default"}. Connections to this Service will fail until matching Pods become ready.`,
        };
      }
      if (ready === 0) {
        return {
          tone: "warn",
          title: `0 of ${eps.length} Service endpoints are ready`,
          text: "Matching Pods exist in EndpointSlices but none are passing readiness checks.",
        };
      }
      return null;
    }

    case "NetworkPolicy": {
      const sel = formatSelector(asRecord(spec.podSelector));
      const types = asArray(spec.policyTypes).map((t) => asString(t));
      const effectiveTypes = types.length ? types : ["Ingress"];
      const denyIngress = effectiveTypes.includes("Ingress") && asArray(spec.ingress).length === 0;
      const denyEgress = effectiveTypes.includes("Egress") && asArray(spec.egress).length === 0;
      if (sel === "{}" && (denyIngress || denyEgress)) {
        const dirs = [denyIngress ? "Ingress" : null, denyEgress ? "Egress" : null].filter(Boolean);
        return {
          tone: "warn",
          title: `Default-Deny ${dirs.join(" & ")} Policy (matches EVERY Pod in ${detail.namespace ?? "namespace"})`,
          text: `podSelector is empty ({}) and ${dirs.join(" / ").toLowerCase()} rules are empty — all matching traffic is blocked unless explicitly allowed by another NetworkPolicy.`,
        };
      }
      return null;
    }

    case "PVC": {
      const phase = asString(status.phase);
      if (phase === "Pending") {
        const provWarn = detail.events.find((e) => e.type === "Warning");
        const scName = asString(spec.storageClassName);
        return {
          tone: "warn",
          title: "Claim is stuck in Pending",
          text:
            provWarn?.message ||
            `Volume has not been bound yet${scName ? ` (StorageClass "${scName}")` : ""}. Check StorageClass availability and Events.`,
        };
      }
      if (phase === "Lost") {
        return {
          tone: "error",
          title: "PersistentVolumeClaim is Lost",
          text: "The underlying PersistentVolume was deleted or is no longer available.",
        };
      }
      return null;
    }

    case "Node": {
      const readyCond = conditions.find((c) => c.type === "Ready");
      if (readyCond && readyCond.status !== "True") {
        return {
          tone: "error",
          title: "Node is NotReady",
          text: readyCond.message || "Kubelet is not reporting Ready status for this node.",
        };
      }
      const pressures = conditions
        .filter((c) => c.type.endsWith("Pressure") && c.status === "True")
        .map((c) => c.type);
      if (pressures.length > 0) {
        return {
          tone: "warn",
          title: `Node reporting ${pressures.join(", ")}`,
          text: "Kubelet has detected resource pressure on this node; new Pods may be rejected or evicted.",
        };
      }
      if (asBool(spec.unschedulable) === true) {
        return {
          tone: "warn",
          title: "Node is cordoned (SchedulingDisabled)",
          text: "New Pods will not be scheduled onto this node until it is uncordoned.",
        };
      }
      return null;
    }

    default:
      return null;
  }
}

/* ------------------------------------------------------------------ *
 * Manifest Stripping & Formatting (YAML / JSON)
 * ------------------------------------------------------------------ */

export function stripManifest(
  obj: Record<string, unknown>,
  opts: { hideStatus: boolean; hideManaged: boolean },
): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...obj };
  if (opts.hideStatus) {
    delete copy.status;
  }
  if (
    opts.hideManaged &&
    copy.metadata &&
    typeof copy.metadata === "object" &&
    !Array.isArray(copy.metadata)
  ) {
    const metaCopy = { ...(copy.metadata as Record<string, unknown>) };
    delete metaCopy.managedFields;
    copy.metadata = metaCopy;
  }
  return copy;
}

export function formatManifest(
  obj: Record<string, unknown>,
  fmt: "yaml" | "json",
  opts: { hideStatus: boolean; hideManaged: boolean },
): string {
  const stripped = stripManifest(obj, opts);
  if (fmt === "json") return JSON.stringify(stripped, null, 2);
  return YAML.stringify(stripped, { indent: 2, lineWidth: 0 });
}
