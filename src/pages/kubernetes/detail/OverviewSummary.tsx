import type { DescriptionsProps } from "antd";
import type { ReactNode } from "react";
import type { KubeObjectDetail } from "../../../types/kubernetes";
import { normalizeKubeKind } from "../model";
import { buildDefaultSummary, CLUSTER_SUMMARY_BUILDERS } from "./summary/cluster";
import { CONFIG_SUMMARY_BUILDERS } from "./summary/config";
import { NETWORKING_SUMMARY_BUILDERS } from "./summary/networking";
import { POLICY_SUMMARY_BUILDERS } from "./summary/policy";
import { RBAC_SUMMARY_BUILDERS } from "./summary/rbac";
import { STORAGE_SUMMARY_BUILDERS } from "./summary/storage";
import type { SummaryBuilder, SummaryContext, SummaryItems } from "./summary/types";
import { WORKLOAD_SUMMARY_BUILDERS } from "./summary/workloads";
import { asRecord, asStringRecord, type KubeDetailTabProps } from "./types";

export { conditionTone } from "./summary/conditionTone";

const SUMMARY_BUILDERS: Record<string, SummaryBuilder> = {
  ...WORKLOAD_SUMMARY_BUILDERS,
  ...NETWORKING_SUMMARY_BUILDERS,
  ...CONFIG_SUMMARY_BUILDERS,
  ...STORAGE_SUMMARY_BUILDERS,
  ...POLICY_SUMMARY_BUILDERS,
  ...RBAC_SUMMARY_BUILDERS,
  ...CLUSTER_SUMMARY_BUILDERS,
};

export function buildKindSummary(
  detail: KubeObjectDetail,
  onCopy: KubeDetailTabProps["onCopy"],
  onNavigate: KubeDetailTabProps["onNavigateObject"],
): DescriptionsProps["items"] {
  const kind = normalizeKubeKind(detail.kind);
  const obj = detail.object;
  const meta = asRecord(obj.metadata);
  const items: SummaryItems = [];
  const ctx: SummaryContext = {
    detail,
    kind,
    obj,
    meta,
    spec: asRecord(obj.spec),
    status: asRecord(obj.status),
    annotations: asStringRecord(meta.annotations),
    ns: detail.namespace,
    dash: <span className="dim">—</span>,
    onCopy,
    onNavigate,
    push: (key: string, label: string, children: ReactNode) => {
      items.push({ key, label, children });
    },
  };

  const builder = SUMMARY_BUILDERS[kind] ?? buildDefaultSummary;
  builder(ctx);
  return items;
}
