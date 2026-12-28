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

export function conditionTone(type: string, status: string): string {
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
