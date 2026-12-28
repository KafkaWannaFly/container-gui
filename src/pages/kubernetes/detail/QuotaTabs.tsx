import { Empty, Progress, Table } from "antd";
import type { ColumnsType } from "antd/es/table";
import { type ReactNode, useMemo } from "react";
import { Mono, Pill } from "../../../components/ui";
import { parseKubeQuantity } from "./model";
import { utilizationColor } from "./PolicyShared";
import { asArray, asRecord, asString, asStringRecord, type KubeDetailTabProps } from "./types";

/* ------------------------------------------------------------------ *
 * QuotasTab (ResourceQuota) & reusable card for NamespaceQuotasTab
 * ------------------------------------------------------------------ */

interface QuotaRow {
  key: string;
  resource: string;
  used: string;
  hard: string;
  pct: number | null;
}

function parseQuotaRows(obj: Record<string, unknown>): QuotaRow[] {
  const status = asRecord(obj.status);
  const spec = asRecord(obj.spec);
  const statusHard = asStringRecord(status.hard);
  const hardMap = Object.keys(statusHard).length > 0 ? statusHard : asStringRecord(spec.hard);
  const usedMap = asStringRecord(status.used);
  const keys = [...new Set([...Object.keys(hardMap), ...Object.keys(usedMap)])].toSorted((a, b) =>
    a.localeCompare(b),
  );

  return keys.map((resource) => {
    const used = usedMap[resource] ?? "0";
    const hard = hardMap[resource] ?? "—";
    const usedNum = parseKubeQuantity(used);
    const hardNum = parseKubeQuantity(hard);
    let pct: number | null = null;
    if (usedNum != null && hardNum != null) {
      pct = hardNum > 0 ? Math.round((usedNum / hardNum) * 100) : usedNum > 0 ? 100 : 0;
    }
    return { key: resource, resource, used, hard, pct };
  });
}

export function QuotaTableCard({
  quotaObj,
  title = "Hard Limits vs Current Usage",
  extra,
}: {
  quotaObj: Record<string, unknown>;
  title?: string;
  extra?: ReactNode;
}) {
  const rows = useMemo(() => parseQuotaRows(quotaObj), [quotaObj]);

  const columns: ColumnsType<QuotaRow> = [
    {
      title: "Resource",
      dataIndex: "resource",
      render: (value: string) => (
        <span className="mono" style={{ color: "var(--paper)" }}>
          {value}
        </span>
      ),
    },
    {
      title: "Used / Hard",
      key: "ratio",
      width: 170,
      align: "right",
      render: (_, row) => (
        <Mono>
          {row.used} <span className="dim">/ {row.hard}</span>
        </Mono>
      ),
    },
    {
      title: "Utilization",
      dataIndex: "pct",
      width: 280,
      render: (pct: number | null) =>
        pct != null ? (
          <Progress
            percent={Math.min(100, pct)}
            size="small"
            strokeColor={utilizationColor(pct)}
            railColor="var(--graphite)"
            format={() => <span className="mono dim">{pct}%</span>}
          />
        ) : (
          <span className="dim">—</span>
        ),
    },
  ];

  return (
    <div className="card">
      <div className="card-head" style={{ marginBottom: 12 }}>
        <h3 className="section-title">{title}</h3>
        <span className="dim note">
          {rows.length} resource{rows.length === 1 ? "" : "s"}
        </span>
        {extra ? (
          <>
            <span className="spacer" />
            {extra}
          </>
        ) : null}
      </div>
      <Table<QuotaRow>
        size="small"
        rowKey="key"
        pagination={false}
        dataSource={rows}
        columns={columns}
        scroll={{ x: "max-content" }}
        locale={{ emptyText: <Empty description="No quota limits configured" /> }}
      />
    </div>
  );
}

export function QuotasTab({ detail }: KubeDetailTabProps) {
  return <QuotaTableCard quotaObj={detail.object} />;
}

/* ------------------------------------------------------------------ *
 * LimitRangeTab (LimitRange) & reusable card for NamespaceQuotasTab
 * ------------------------------------------------------------------ */

interface LimitRangeRow {
  key: string;
  type: string;
  resource: string;
  defaultRequest: string;
  defaultLimit: string;
  min: string;
  max: string;
  maxRatio: string;
}

function parseLimitRangeRows(obj: Record<string, unknown>): LimitRangeRow[] {
  const limits = asArray(asRecord(obj.spec).limits);
  const rows: LimitRangeRow[] = [];

  limits.forEach((rawLimit, idx) => {
    const rec = asRecord(rawLimit);
    const type = asString(rec.type, "Container");
    const defReq = asStringRecord(rec.defaultRequest);
    const defLim = asStringRecord(rec.default);
    const min = asStringRecord(rec.min);
    const max = asStringRecord(rec.max);
    const maxRatio = asStringRecord(rec.maxLimitRequestRatio);

    const resources = [
      ...new Set([
        ...Object.keys(defReq),
        ...Object.keys(defLim),
        ...Object.keys(min),
        ...Object.keys(max),
        ...Object.keys(maxRatio),
      ]),
    ].toSorted((a, b) => a.localeCompare(b));

    for (const resource of resources) {
      rows.push({
        key: `${idx}:${type}:${resource}`,
        type,
        resource,
        defaultRequest: defReq[resource] ?? "",
        defaultLimit: defLim[resource] ?? "",
        min: min[resource] ?? "",
        max: max[resource] ?? "",
        maxRatio: maxRatio[resource] ?? "",
      });
    }
  });

  return rows;
}

export function LimitRangeTableCard({
  limitRangeObj,
  title = "Admission Defaults & Bounds",
  extra,
}: {
  limitRangeObj: Record<string, unknown>;
  title?: string;
  extra?: ReactNode;
}) {
  const rows = useMemo(() => parseLimitRangeRows(limitRangeObj), [limitRangeObj]);

  const columns: ColumnsType<LimitRangeRow> = [
    {
      title: "Type",
      dataIndex: "type",
      width: 140,
      render: (value: string) => <Pill tone="violet">{value}</Pill>,
    },
    {
      title: "Resource",
      dataIndex: "resource",
      render: (value: string) => (
        <span className="mono" style={{ color: "var(--paper)" }}>
          {value}
        </span>
      ),
    },
    {
      title: "Default Request",
      dataIndex: "defaultRequest",
      render: (value: string) => (value ? <Mono>{value}</Mono> : <span className="dim">—</span>),
    },
    {
      title: "Default Limit",
      dataIndex: "defaultLimit",
      render: (value: string) => (value ? <Mono>{value}</Mono> : <span className="dim">—</span>),
    },
    {
      title: "Min",
      dataIndex: "min",
      render: (value: string) =>
        value ? <span className="mono dim">{value}</span> : <span className="dim">—</span>,
    },
    {
      title: "Max",
      dataIndex: "max",
      render: (value: string) =>
        value ? <span className="mono dim">{value}</span> : <span className="dim">—</span>,
    },
    {
      title: "Max Ratio",
      dataIndex: "maxRatio",
      render: (value: string) =>
        value ? <span className="mono dim">{value}</span> : <span className="dim">—</span>,
    },
  ];

  return (
    <div className="card">
      <div className="card-head" style={{ marginBottom: 12 }}>
        <h3 className="section-title">{title}</h3>
        <span className="dim note">
          {rows.length} rule{rows.length === 1 ? "" : "s"}
        </span>
        {extra ? (
          <>
            <span className="spacer" />
            {extra}
          </>
        ) : null}
      </div>
      <Table<LimitRangeRow>
        size="small"
        rowKey="key"
        pagination={false}
        dataSource={rows}
        columns={columns}
        scroll={{ x: "max-content" }}
        locale={{ emptyText: <Empty description="No LimitRange bounds configured" /> }}
      />
    </div>
  );
}

export function LimitRangeTab({ detail }: KubeDetailTabProps) {
  return <LimitRangeTableCard limitRangeObj={detail.object} />;
}
