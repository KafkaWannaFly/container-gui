import { Empty, Table } from "antd";
import type { ColumnsType } from "antd/es/table";
import { Mono } from "../../../components/ui";
import type { KubeNamespaceKindCount } from "../../../types/kubernetes";
import { KubeKindIcon } from "../KubeKindIcon";
import { kindColor, kindLabel } from "../model";
import { KubeObjectLink as ObjectLink } from "./KubeObjectLink";
import { LimitRangeTableCard, QuotaTableCard } from "./QuotaTabs";
import { asRecord, asString, type KubeDetailTabProps } from "./types";

/* ------------------------------------------------------------------ *
 * NamespaceResourcesTab (Namespace)
 * ------------------------------------------------------------------ */

export function NamespaceResourcesTab({ detail, onNavigateObject }: KubeDetailTabProps) {
  const inventory = detail.related.namespaceInventory;
  const totalObjects = inventory.reduce((sum, row) => sum + row.count, 0);

  const columns: ColumnsType<KubeNamespaceKindCount> = [
    {
      title: "Kind",
      dataIndex: "kind",
      width: 220,
      render: (kind: string) => (
        <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
          <KubeKindIcon kind={kind} size={14} color={kindColor(kind)} />
          <span style={{ color: "var(--paper)" }}>{kindLabel(kind)}</span>
        </span>
      ),
    },
    {
      title: "Count",
      dataIndex: "count",
      width: 90,
      align: "right",
      render: (count: number) => <Mono>{count}</Mono>,
    },
    {
      title: "Objects",
      dataIndex: "sampleNames",
      render: (samples: string[], row) =>
        samples.length > 0 ? (
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            {samples.map((name) => (
              <ObjectLink
                key={name}
                kind={row.kind}
                namespace={detail.name}
                name={name}
                onNavigate={onNavigateObject}
              />
            ))}
            {row.count > samples.length ? (
              <span className="dim note">+{row.count - samples.length} more</span>
            ) : null}
          </div>
        ) : (
          <span className="dim">—</span>
        ),
    },
  ];

  return (
    <div className="card">
      <div className="card-head" style={{ marginBottom: 12 }}>
        <h3 className="section-title">Namespace Resource Inventory</h3>
        <span className="dim note">
          {totalObjects} object{totalObjects === 1 ? "" : "s"} across {inventory.length} kind
          {inventory.length === 1 ? "" : "s"}
        </span>
      </div>
      <Table<KubeNamespaceKindCount>
        size="small"
        rowKey="kind"
        pagination={false}
        dataSource={inventory}
        columns={columns}
        scroll={{ x: "max-content" }}
        locale={{ emptyText: <Empty description="No resources found in this Namespace" /> }}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * NamespaceQuotasTab (Namespace)
 * ------------------------------------------------------------------ */

export function NamespaceQuotasTab({ detail, onNavigateObject }: KubeDetailTabProps) {
  const quotas = detail.related.quotas;
  const limitRanges = detail.related.limitRanges;

  if (quotas.length === 0 && limitRanges.length === 0) {
    return (
      <div className="card">
        <Empty description="No ResourceQuotas or LimitRanges configured in this Namespace" />
      </div>
    );
  }

  return (
    <div className="tab-stack">
      {quotas.length > 0 ? (
        quotas.map((rawQuota, idx) => {
          const meta = asRecord(rawQuota.metadata);
          const name = asString(meta.name, `quota-${idx + 1}`);
          const ns = asString(meta.namespace, detail.name);
          return (
            <QuotaTableCard
              key={`rq-${name}-${idx}`}
              quotaObj={rawQuota}
              title={`ResourceQuota · ${name}`}
              extra={
                <ObjectLink
                  kind="ResourceQuota"
                  namespace={ns}
                  name={name}
                  label={name}
                  onNavigate={onNavigateObject}
                />
              }
            />
          );
        })
      ) : (
        <div className="card">
          <span className="dim">
            No ResourceQuotas configured in namespace <Mono>{detail.name}</Mono>.
          </span>
        </div>
      )}

      {limitRanges.length > 0 ? (
        limitRanges.map((rawLr, idx) => {
          const meta = asRecord(rawLr.metadata);
          const name = asString(meta.name, `limit-range-${idx + 1}`);
          const ns = asString(meta.namespace, detail.name);
          return (
            <LimitRangeTableCard
              key={`lr-${name}-${idx}`}
              limitRangeObj={rawLr}
              title={`LimitRange · ${name}`}
              extra={
                <ObjectLink
                  kind="LimitRange"
                  namespace={ns}
                  name={name}
                  label={name}
                  onNavigate={onNavigateObject}
                />
              }
            />
          );
        })
      ) : (
        <div className="card">
          <span className="dim">
            No LimitRanges configured in namespace <Mono>{detail.name}</Mono>.
          </span>
        </div>
      )}
    </div>
  );
}
