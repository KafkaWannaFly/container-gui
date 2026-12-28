import { asNumber, asRecord, asString, asStringRecord } from "../types";

export function formatToleration(raw: Record<string, unknown>): string {
  const key = asString(raw.key) || "*";
  const op = asString(raw.operator) || "Equal";
  const value = asString(raw.value);
  const effect = asString(raw.effect) || "AllEffects";
  const seconds = asNumber(raw.tolerationSeconds);
  const expr = op === "Exists" ? `${key}:Exists` : `${key}=${value}`;
  return `${expr} (${effect}${seconds !== null ? `, ${seconds}s` : ""})`;
}

export function formatResourceMap(map: Record<string, string>): string {
  const entries = Object.entries(map);
  return entries.length ? entries.map(([k, v]) => `${k}: ${v}`).join(", ") : "none";
}

export function formatResourcesPair(resources: Record<string, unknown>): string {
  return `Req: ${formatResourceMap(asStringRecord(resources.requests))} · Lim: ${formatResourceMap(asStringRecord(resources.limits))}`;
}

export function formatJobPolicyBits(jobSpec: Record<string, unknown>): string[] {
  const bits: string[] = [];
  const completions = asNumber(jobSpec.completions);
  const parallelism = asNumber(jobSpec.parallelism);
  const backoff = asNumber(jobSpec.backoffLimit);
  const ttl = asNumber(jobSpec.ttlSecondsAfterFinished);
  if (completions !== null) bits.push(`completions: ${completions}`);
  if (parallelism !== null) bits.push(`parallelism: ${parallelism}`);
  if (backoff !== null) bits.push(`backoffLimit: ${backoff}`);
  if (ttl !== null) bits.push(`ttlAfterFinished: ${ttl}s`);
  return bits;
}

export function resolvePodTemplate(
  spec: Record<string, unknown>,
  isCronJob: boolean,
): { jobSpec: Record<string, unknown> | null; template: Record<string, unknown> } {
  if (isCronJob) {
    const jtSpec = asRecord(asRecord(spec.jobTemplate).spec);
    return { jobSpec: jtSpec, template: asRecord(jtSpec.template) };
  }
  return { jobSpec: null, template: asRecord(spec.template) };
}
