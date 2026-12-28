import { App, Button, Empty, Table } from "antd";
import { type ReactNode, useMemo } from "react";
import { HistoryOutlined } from "../../../components/icons";
import { Mono } from "../../../components/ui";
import type { KubeRelatedReplicaSet } from "../../../types/kubernetes";
import { relativeAge } from "../model";
import { KubeObjectLink as ObjectLink } from "./KubeObjectLink";
import { asNumber, asRecord, type KubeDetailTabProps } from "./types";

function LimePill({ children }: { children: ReactNode }) {
  return (
    <span
      style={{
        display: "inline-block",
        padding: "0 6px",
        borderRadius: 4,
        fontSize: 12,
        lineHeight: "18px",
        background: "color-mix(in srgb, var(--lime) 14%, transparent)",
        color: "var(--lime)",
      }}
    >
      {children}
    </span>
  );
}

/* ============================================================================
 * 1. RolloutTab (Deployment)
 * ========================================================================== */

export function RolloutTab({ detail, onNavigateObject, onAction, actionPending }: KubeDetailTabProps) {
  const { modal } = App.useApp();
  const spec = asRecord(detail.object.spec);
  const historyLimit = asNumber(spec.revisionHistoryLimit) ?? 10;

  const revisions = useMemo(
    () => [...detail.related.replicaSets].toSorted((a, b) => b.revision - a.revision),
    [detail.related.replicaSets],
  );

  const confirmRollback = (rs: KubeRelatedReplicaSet) => {
    modal.confirm({
      title: `Rollback ${detail.name} to revision #${rs.revision}?`,
      centered: true,
      okText: "Rollback",
      content: (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span>
            This updates Deployment <Mono>{detail.name}</Mono> to match ReplicaSet <Mono>{rs.name}</Mono> and
            starts a rolling update.
          </span>
          {rs.images.length ? (
            <span className="dim" style={{ fontSize: 12 }}>
              Images: <Mono>{rs.images.join(", ")}</Mono>
            </span>
          ) : null}
        </div>
      ),
      onOk: () => onAction({ kind: "rollback", revision: rs.revision }),
    });
  };

  return (
    <div className="card">
      <div className="card-head" style={{ marginBottom: 12, flexWrap: "wrap" }}>
        <h3 className="section-title">Revision History (Owned ReplicaSets)</h3>
        <span className="note dim">
          {revisions.length} revision{revisions.length === 1 ? "" : "s"} · revisionHistoryLimit:{" "}
          {historyLimit}
        </span>
      </div>

      {revisions.length ? (
        <Table<KubeRelatedReplicaSet>
          size="small"
          rowKey="name"
          pagination={false}
          dataSource={revisions}
          scroll={{ x: "max-content" }}
          columns={[
            {
              title: "Revision",
              dataIndex: "revision",
              width: 132,
              render: (rev: number, row) => (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <span className="mono" style={{ color: "var(--paper)" }}>
                    #{rev}
                  </span>
                  {row.current ? <LimePill>current</LimePill> : null}
                </span>
              ),
            },
            {
              title: "ReplicaSet",
              dataIndex: "name",
              width: 240,
              render: (name: string) => (
                <ObjectLink
                  kind="ReplicaSet"
                  name={name}
                  onClick={() => onNavigateObject("ReplicaSet", detail.namespace, name)}
                />
              ),
            },
            {
              title: "Replicas",
              key: "replicas",
              width: 96,
              render: (_, row) => {
                const style =
                  row.desired === 0
                    ? { color: "var(--ash)" }
                    : row.ready < row.desired
                      ? { color: "var(--amber)" }
                      : { color: "var(--green)" };
                return (
                  <span className="mono" style={style}>
                    {row.ready}/{row.desired}
                  </span>
                );
              },
            },
            {
              title: "Images & Change Cause",
              key: "images",
              render: (_, row) => (
                <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  {row.images.length ? (
                    row.images.map((img, i) => (
                      <span key={`${img}-${i}`} className="mono" style={{ fontSize: 12 }}>
                        {img}
                      </span>
                    ))
                  ) : (
                    <span className="dim">—</span>
                  )}
                  {row.changeCause ? (
                    <span className="dim" style={{ fontSize: 12 }}>
                      {row.changeCause}
                    </span>
                  ) : null}
                </div>
              ),
            },
            {
              title: "Age",
              dataIndex: "createdAt",
              width: 86,
              render: (createdAt: string | null) => (
                <span className="mono dim">{relativeAge(createdAt)}</span>
              ),
            },
            {
              title: "",
              key: "action",
              width: 112,
              align: "right",
              render: (_, row) =>
                row.current ? (
                  <span className="dim" style={{ fontSize: 12 }}>
                    Active
                  </span>
                ) : (
                  <Button
                    size="small"
                    icon={<HistoryOutlined />}
                    disabled={actionPending}
                    onClick={() => confirmRollback(row)}
                  >
                    Rollback
                  </Button>
                ),
            },
          ]}
        />
      ) : (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description="No owned ReplicaSets found for this Deployment."
        />
      )}
    </div>
  );
}

/* ============================================================================
 * 2. TemplateTab (Deployment, StatefulSet, DaemonSet, ReplicaSet, Job, CronJob)
 * ========================================================================== */
