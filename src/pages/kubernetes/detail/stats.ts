import type { KubeObjectDetail } from "../../../types/kubernetes";
import { normalizeKubeKind } from "../model";
import { objectState } from "./state";
import { buildDefaultStats, CLUSTER_STATS_BUILDERS } from "./stats/cluster";
import { CONFIG_STATS_BUILDERS } from "./stats/config";
import { NETWORKING_STATS_BUILDERS } from "./stats/networking";
import { POLICY_STATS_BUILDERS } from "./stats/policy";
import { RBAC_STATS_BUILDERS } from "./stats/rbac";
import { STORAGE_STATS_BUILDERS } from "./stats/storage";
import type { HeaderStat, StatsBuilder, StatsContext } from "./stats/types";
import { WORKLOAD_STATS_BUILDERS } from "./stats/workloads";
import { asRecord, asString, asStringRecord } from "./types";

export type { HeaderStat } from "./stats/types";

const STATS_BUILDERS: Record<string, StatsBuilder> = {
  ...WORKLOAD_STATS_BUILDERS,
  ...NETWORKING_STATS_BUILDERS,
  ...CONFIG_STATS_BUILDERS,
  ...STORAGE_STATS_BUILDERS,
  ...POLICY_STATS_BUILDERS,
  ...RBAC_STATS_BUILDERS,
  ...CLUSTER_STATS_BUILDERS,
};

export function buildHeaderStats(detail: KubeObjectDetail): HeaderStat[] {
  const kind = normalizeKubeKind(detail.kind);
  const obj = detail.object;
  const meta = asRecord(obj.metadata);
  const ctx: StatsContext = {
    detail,
    kind,
    obj,
    meta,
    spec: asRecord(obj.spec),
    status: asRecord(obj.status),
    labels: asStringRecord(meta.labels),
    annotations: asStringRecord(meta.annotations),
    createdAt: asString(meta.creationTimestamp) || null,
    state: objectState(detail),
  };

  const builder = STATS_BUILDERS[kind] ?? buildDefaultStats;
  return builder(ctx);
}
