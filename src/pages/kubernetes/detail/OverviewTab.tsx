import { Alert, Button, Descriptions, type DescriptionsProps, Table, Tooltip } from "antd";
import { CopyOutlined, InfoCircleOutlined } from "../../../components/icons";
import { CollapseAllButton, Section, useSections } from "../../../components/Section";
import { Mono, Pill } from "../../../components/ui";
import { localTime } from "../../../lib/format";
import { kindLabel, relativeAge } from "../model";
import { KubeObjectLink as ObjectRefLink } from "./KubeObjectLink";
import { diagnosticBanner } from "./model";
import { buildKindSummary, conditionTone } from "./OverviewSummary";
import {
  asArray,
  asBool,
  asNumber,
  asRecord,
  asString,
  asStringRecord,
  type KubeDetailTabProps,
} from "./types";

const OVERVIEW_SECTIONS = ["summary", "metadata", "conditions", "labels", "annotations"] as const;

interface ConditionRow {
  key: string;
  type: string;
  status: string;
  reason: string;
  message: string;
  lastTransitionTime: string;
}

interface KvRow {
  key: string;
  k: string;
  v: string;
}

export default function OverviewTab({ detail, onCopy, onNavigateObject }: KubeDetailTabProps) {
  const { section, allClosed, toggleAll } = useSections("k8s-detail.overview", OVERVIEW_SECTIONS);
  const banner = diagnosticBanner(detail);
  const meta = asRecord(detail.object.metadata);
  const status = asRecord(detail.object.status);

  const uid = asString(meta.uid);
  const rv = asString(meta.resourceVersion);
  const generation = asNumber(meta.generation);
  const createdAt = asString(meta.creationTimestamp) || null;
  const ownerRefs = asArray(meta.ownerReferences).map(asRecord);
  const finalizers = asArray(meta.finalizers)
    .map((f) => asString(f))
    .filter(Boolean);

  const summaryItems = buildKindSummary(detail, onCopy, onNavigateObject);

  const metadataItems: NonNullable<DescriptionsProps["items"]> = [
    {
      key: "name",
      label: "Name",
      children: (
        <button type="button" className="copyable mono" onClick={() => onCopy(detail.name, "Name")}>
          {detail.name}
          <CopyOutlined />
        </button>
      ),
    },
    {
      key: "kind",
      label: "Kind / API Version",
      children: (
        <Mono>
          {kindLabel(detail.kind)} · {detail.apiVersion}
        </Mono>
      ),
    },
    {
      key: "scope",
      label: detail.namespace ? "Namespace" : "Scope",
      children: detail.namespace ? (
        <ObjectRefLink
          kind="Namespace"
          namespace={null}
          name={detail.namespace}
          onNavigate={onNavigateObject}
        />
      ) : (
        <Pill tone="neutral">Cluster-scoped</Pill>
      ),
    },
    {
      key: "uid",
      label: "UID",
      children: uid ? (
        <button type="button" className="copyable mono" onClick={() => onCopy(uid, "UID")}>
          {uid}
          <CopyOutlined />
        </button>
      ) : (
        <span className="dim">—</span>
      ),
    },
    {
      key: "rv",
      label: "Resource Version",
      children: rv ? <Mono>{rv}</Mono> : <span className="dim">—</span>,
    },
    ...(generation != null ? [{ key: "gen", label: "Generation", children: <Mono>{generation}</Mono> }] : []),
    {
      key: "created",
      label: "Created",
      children: createdAt ? (
        <span>
          <Mono>{localTime(createdAt)}</Mono> <span className="dim">({relativeAge(createdAt)} ago)</span>
        </span>
      ) : (
        <span className="dim">—</span>
      ),
    },
    ...(ownerRefs.length
      ? [
          {
            key: "owners",
            label: "Controlled By",
            children: (
              <span style={{ display: "inline-flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                {ownerRefs.map((owner, idx) => {
                  const oKind = asString(owner.kind);
                  const oName = asString(owner.name);
                  if (!oKind || !oName) return null;
                  return (
                    <span
                      key={`${oKind}-${oName}-${idx}`}
                      style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                    >
                      <ObjectRefLink
                        kind={oKind}
                        namespace={detail.namespace}
                        name={oName}
                        label={`${oKind}/${oName}`}
                        onNavigate={onNavigateObject}
                      />
                      {asBool(owner.controller) ? <Pill tone="neutral">controller</Pill> : null}
                    </span>
                  );
                })}
              </span>
            ),
          },
        ]
      : []),
    ...(finalizers.length
      ? [
          {
            key: "finalizers",
            label: "Finalizers",
            children: (
              <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
                {finalizers.map((fin) => (
                  <Pill key={fin} tone="neutral">
                    <span className="mono">{fin}</span>
                  </Pill>
                ))}
              </span>
            ),
          },
        ]
      : []),
  ];

  const conditions: ConditionRow[] = asArray(status.conditions).map((raw, idx) => {
    const rec = asRecord(raw);
    const type = asString(rec.type, `Condition-${idx}`);
    return {
      key: `${type}-${idx}`,
      type,
      status: asString(rec.status, "Unknown"),
      reason: asString(rec.reason),
      message: asString(rec.message),
      lastTransitionTime: asString(rec.lastTransitionTime || rec.lastUpdateTime),
    };
  });

  const labels: KvRow[] = Object.entries(asStringRecord(meta.labels))
    .toSorted(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => ({ key: k, k, v }));

  const annotations: KvRow[] = Object.entries(asStringRecord(meta.annotations))
    .toSorted(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => ({ key: k, k, v }));

  return (
    <div className="tab-stack">
      {banner ? (
        <Alert
          type={banner.tone === "warn" ? "warning" : banner.tone}
          showIcon
          title={banner.title}
          description={banner.text}
        />
      ) : null}

      <div className="toolbar">
        <span className="dim note">
          <InfoCircleOutlined /> Structured identity, spec highlights, conditions & metadata
        </span>
        <span className="spacer" />
        <CollapseAllButton allClosed={allClosed} onClick={toggleAll} />
      </div>

      <Section id="summary" title={`${kindLabel(detail.kind)} Summary`} {...section}>
        <Descriptions column={1} size="small" bordered items={summaryItems ?? []} />
      </Section>

      <Section
        id="metadata"
        title="Metadata & Identity"
        {...section}
        extra={
          uid ? (
            <>
              <span style={{ flex: 1 }} />
              <Button type="text" size="small" icon={<CopyOutlined />} onClick={() => onCopy(uid, "UID")}>
                Copy UID
              </Button>
            </>
          ) : undefined
        }
      >
        <Descriptions column={1} size="small" bordered items={metadataItems} />
      </Section>

      <Section
        id="conditions"
        title="Conditions"
        {...section}
        extra={<span className="dim note">{conditions.length}</span>}
      >
        {conditions.length > 0 ? (
          <Table<ConditionRow>
            size="small"
            pagination={false}
            rowKey="key"
            dataSource={conditions}
            scroll={{ x: "max-content" }}
            columns={[
              {
                title: "Type",
                dataIndex: "type",
                width: 210,
                render: (v: string) => (
                  <span className="mono" style={{ color: "var(--paper)" }}>
                    {v}
                  </span>
                ),
              },
              {
                title: "Status",
                dataIndex: "status",
                width: 96,
                render: (v: string, row) => <Pill tone={conditionTone(row.type, v)}>{v}</Pill>,
              },
              {
                title: "Reason",
                dataIndex: "reason",
                width: 200,
                render: (v: string) => <span className="mono muted">{v || "—"}</span>,
              },
              {
                title: "Message",
                dataIndex: "message",
                render: (v: string) => <span className="muted">{v || "—"}</span>,
              },
              {
                title: "Last Transition",
                dataIndex: "lastTransitionTime",
                width: 120,
                render: (v: string) =>
                  v ? (
                    <Tooltip title={localTime(v)}>
                      <span className="mono dim">{relativeAge(v)} ago</span>
                    </Tooltip>
                  ) : (
                    <span className="dim">—</span>
                  ),
              },
            ]}
          />
        ) : (
          <span className="dim">This object kind does not report status.conditions (or none are set).</span>
        )}
      </Section>

      <Section
        id="labels"
        title="Labels"
        {...section}
        extra={<span className="dim note">{labels.length}</span>}
      >
        {labels.length > 0 ? (
          <Table<KvRow>
            size="small"
            pagination={false}
            showHeader={false}
            rowKey="key"
            dataSource={labels}
            scroll={{ x: "max-content" }}
            columns={[
              {
                title: "Key",
                dataIndex: "k",
                width: 310,
                render: (v: string) => <span className="mono muted">{v}</span>,
              },
              {
                title: "Value",
                dataIndex: "v",
                render: (v: string) =>
                  v ? (
                    <span className="mono" style={{ overflowWrap: "anywhere" }}>
                      {v}
                    </span>
                  ) : (
                    <span className="mono dim">""</span>
                  ),
              },
              {
                title: "",
                key: "copy",
                width: 44,
                align: "right",
                render: (_, row) => (
                  <Tooltip title="Copy key=value">
                    <Button
                      type="text"
                      size="small"
                      aria-label={`Copy label ${row.k}`}
                      icon={<CopyOutlined />}
                      onClick={() => onCopy(`${row.k}=${row.v}`, "Label")}
                    />
                  </Tooltip>
                ),
              },
            ]}
          />
        ) : (
          <span className="dim">No labels on this object.</span>
        )}
      </Section>

      <Section
        id="annotations"
        title="Annotations"
        {...section}
        extra={<span className="dim note">{annotations.length}</span>}
      >
        {annotations.length > 0 ? (
          <Table<KvRow>
            size="small"
            pagination={false}
            showHeader={false}
            rowKey="key"
            dataSource={annotations}
            scroll={{ x: "max-content" }}
            columns={[
              {
                title: "Key",
                dataIndex: "k",
                width: 310,
                render: (v: string) => <span className="mono muted">{v}</span>,
              },
              {
                title: "Value",
                dataIndex: "v",
                render: (v: string) => {
                  if (!v) return <span className="mono dim">""</span>;
                  const long = v.length > 140 || v.includes("\n");
                  if (!long) {
                    return (
                      <span className="mono" style={{ overflowWrap: "anywhere" }}>
                        {v}
                      </span>
                    );
                  }
                  const preview = `${v.replace(/\s+/g, " ").slice(0, 140)}…`;
                  const fullTip = v.length > 800 ? `${v.slice(0, 800)}…` : v;
                  return (
                    <Tooltip
                      title={
                        <pre
                          className="mono"
                          style={{
                            margin: 0,
                            maxWidth: 420,
                            whiteSpace: "pre-wrap",
                            wordBreak: "break-word",
                            fontSize: 11.5,
                          }}
                        >
                          {fullTip}
                        </pre>
                      }
                    >
                      <span className="mono" style={{ overflowWrap: "anywhere", cursor: "help" }}>
                        {preview}
                      </span>
                    </Tooltip>
                  );
                },
              },
              {
                title: "",
                key: "copy",
                width: 44,
                align: "right",
                render: (_, row) => (
                  <Tooltip title="Copy annotation value">
                    <Button
                      type="text"
                      size="small"
                      aria-label={`Copy annotation ${row.k}`}
                      icon={<CopyOutlined />}
                      onClick={() => onCopy(row.v, row.k)}
                    />
                  </Tooltip>
                ),
              },
            ]}
          />
        ) : (
          <span className="dim">No annotations on this object.</span>
        )}
      </Section>
    </div>
  );
}
