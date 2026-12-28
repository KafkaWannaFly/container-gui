import type { KubeObjectDetail } from "../../../../types/kubernetes";
import type { objectState } from "../state";

export interface HeaderStat {
  k: string;
  v: string;
  small?: string | undefined;
  color?: string | undefined;
  bar?: string[] | undefined;
  tip?: string | undefined;
}

export interface StatsContext {
  detail: KubeObjectDetail;
  kind: string;
  obj: Record<string, unknown>;
  meta: Record<string, unknown>;
  spec: Record<string, unknown>;
  status: Record<string, unknown>;
  labels: Record<string, string>;
  annotations: Record<string, string>;
  createdAt: string | null;
  state: ReturnType<typeof objectState>;
}

export type StatsBuilder = (ctx: StatsContext) => HeaderStat[];
