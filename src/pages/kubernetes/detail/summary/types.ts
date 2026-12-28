import type { DescriptionsProps } from "antd";
import type { ReactNode } from "react";
import type { KubeObjectDetail } from "../../../../types/kubernetes";
import type { KubeDetailTabProps } from "../types";

export type SummaryItems = NonNullable<DescriptionsProps["items"]>;

export interface SummaryContext {
  detail: KubeObjectDetail;
  kind: string;
  obj: Record<string, unknown>;
  meta: Record<string, unknown>;
  spec: Record<string, unknown>;
  status: Record<string, unknown>;
  annotations: Record<string, string>;
  ns: string | null;
  dash: ReactNode;
  onCopy: KubeDetailTabProps["onCopy"];
  onNavigate: KubeDetailTabProps["onNavigateObject"];
  push: (key: string, label: string, children: ReactNode) => void;
}

export type SummaryBuilder = (ctx: SummaryContext) => void;
