import { shellJoin } from "../../../lib/format";
import { asArray, asNumber, asRecord, asString } from "./types";

export function formatProbeHandler(probe: Record<string, unknown>): string {
  if ("httpGet" in probe && probe.httpGet) {
    const http = asRecord(probe.httpGet);
    const scheme = asString(http.scheme) || "HTTP";
    const host = asString(http.host);
    const port = asString(http.port);
    const path = asString(http.path) || "/";
    return `${scheme} GET ${host}:${port}${path}`;
  }
  if ("tcpSocket" in probe && probe.tcpSocket) {
    const tcp = asRecord(probe.tcpSocket);
    const host = asString(tcp.host);
    const port = asString(tcp.port);
    return `TCP ${host}:${port}`;
  }
  if ("exec" in probe && probe.exec) {
    const cmd = asArray(asRecord(probe.exec).command).map((v) => asString(v));
    return `EXEC ${shellJoin(cmd) || "(empty)"}`;
  }
  if ("grpc" in probe && probe.grpc) {
    const grpc = asRecord(probe.grpc);
    const port = asString(grpc.port);
    const service = asString(grpc.service);
    return `gRPC :${port}${service ? `/${service}` : ""}`;
  }
  return "Custom probe";
}

export function formatProbeTiming(probe: Record<string, unknown>): string {
  const parts: string[] = [];
  const delay = asNumber(probe.initialDelaySeconds);
  const period = asNumber(probe.periodSeconds) ?? 10;
  const timeout = asNumber(probe.timeoutSeconds) ?? 1;
  const success = asNumber(probe.successThreshold);
  const failure = asNumber(probe.failureThreshold) ?? 3;
  if (delay != null && delay > 0) parts.push(`delay ${delay}s`);
  parts.push(`every ${period}s`);
  parts.push(`timeout ${timeout}s`);
  if (success != null && success > 1) parts.push(`ok ${success}`);
  parts.push(`fail ${failure}`);
  return parts.join(" · ");
}

export function formatProbeBrief(probe: Record<string, unknown>): string {
  return `${formatProbeHandler(probe)} (${formatProbeTiming(probe)})`;
}
