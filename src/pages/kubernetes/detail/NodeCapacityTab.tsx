import { Empty, Progress, Table, Tooltip } from "antd";
import type { ColumnsType } from "antd/es/table";
import { useMemo } from "react";
import { Section, useSections } from "../../../components/Section";
import { Mono, Pill } from "../../../components/ui";
import { relativeAge } from "../model";
import { formatBinaryBytes, formatCpu, parseKubeQuantity } from "./model";
import { utilizationColor } from "./PolicyShared";
import { asArray, asBool, asRecord, asString, asStringRecord, type KubeDetailTabProps } from "./types";

/* ------------------------------------------------------------------ *
 * NodeCapacityTab (Node)
 * ------------------------------------------------------------------ */

const NODE_SECTIONS = ["node-capacity", "node-taints"] as const;

const RESOURCE_ORDER = ["cpu", "memory", "pods", "ephemeral-storage"];

const RESOURCE_LABELS: Record<string, string> = {
  cpu: "CPU",
  memory: "Memory",
  pods: "Pods",
  "ephemeral-storage": "Ephemeral Storage",
};

interface NodeCapacityRow {
  key: string;
  label: string;
  allocatedText: string;
  allocatableText: string;
  capacityText: string;
  rawAllocatable: string;
  rawCapacity: string;
  pct: number | null;
  pctLabel: string;
  barColor: string;
}

interface NodeTaintRow {
  key: string;
  taintKey: string;
  value: string;
  effect: string;
  timeAdded: string | null;
}

function formatNodeQuantity(resource: string, raw: string): string {
  if (!raw) return "—";
  const val = parseKubeQuantity(raw);
  if (val == null) return raw;
  if (resource === "cpu") return formatCpu(val);
  if (resource === "memory" || resource === "ephemeral-storage" || resource.startsWith("hugepages-")) {
    return formatBinaryBytes(val);
  }
  return raw;
}

function taintEffectTone(effect: string): string {
  if (effect === "NoExecute") return "coral";
  if (effect === "NoSchedule") return "amber";
  if (effect === "PreferNoSchedule") return "teal";
  return "neutral";
}

export function NodeCapacityTab({ detail }: KubeDetailTabProps) {
  const { section } = useSections("k8s.node.capacity", NODE_SECTIONS);

  const { capacityRows, taints, unschedulable, activePodCount } = useMemo(() => {
    const status = asRecord(detail.object.status);
    const spec = asRecord(detail.object.spec);
    const capMap = asStringRecord(status.capacity);
    const allocMap = asStringRecord(status.allocatable);

    const activePods = detail.related.pods.filter(
      (p) => p.state !== "Succeeded" && p.state !== "Failed",
    ).length;

    const allResources = [...new Set([...Object.keys(capMap), ...Object.keys(allocMap)])].toSorted((a, b) => {
      const ai = RESOURCE_ORDER.indexOf(a);
      const bi = RESOURCE_ORDER.indexOf(b);
      if (ai !== -1 || bi !== -1) {
        return (ai === -1 ? RESOURCE_ORDER.length : ai) - (bi === -1 ? RESOURCE_ORDER.length : bi);
      }
      return a.localeCompare(b);
    });

    const rows: NodeCapacityRow[] = allResources.map((resource) => {
      const rawAlloc = allocMap[resource] ?? "";
      const rawCap = capMap[resource] ?? "";
      const allocNum = parseKubeQuantity(rawAlloc);
      const capNum = parseKubeQuantity(rawCap);

      let allocatedText = "—";
      let pct: number | null = null;
      let pctLabel = "";
      let barColor = "var(--teal)";

      if (resource === "pods") {
        allocatedText = `${activePods} scheduled`;
        if (allocNum != null && allocNum > 0) {
          pct = Math.round((activePods / allocNum) * 100);
          pctLabel = `${pct}%`;
          barColor = utilizationColor(pct);
        }
      } else if (allocNum != null && capNum != null && capNum > 0) {
        const reserved = Math.max(0, capNum - allocNum);
        if (reserved > 0) {
          allocatedText =
            resource === "cpu"
              ? `${formatCpu(reserved)} reserved`
              : resource === "memory" || resource === "ephemeral-storage" || resource.startsWith("hugepages-")
                ? `${formatBinaryBytes(reserved)} reserved`
                : `${reserved} reserved`;
        } else {
          allocatedText = "0 reserved";
        }
        pct = Math.min(100, Math.round((allocNum / capNum) * 100));
        pctLabel = `${pct}% alloc`;
        barColor = "var(--teal)";
      }

      return {
        key: resource,
        label: RESOURCE_LABELS[resource] ?? resource,
        allocatedText,
        allocatableText: formatNodeQuantity(resource, rawAlloc),
        capacityText: formatNodeQuantity(resource, rawCap),
        rawAllocatable: rawAlloc,
        rawCapacity: rawCap,
        pct,
        pctLabel,
        barColor,
      };
    });

    const parsedTaints: NodeTaintRow[] = asArray(spec.taints).map((raw, i) => {
      const t = asRecord(raw);
      return {
        key: `${asString(t.key)}-${asString(t.effect)}-${i}`,
        taintKey: asString(t.key),
        value: asString(t.value),
        effect: asString(t.effect),
        timeAdded: t.timeAdded ? asString(t.timeAdded) : null,
      };
    });

    return {
      capacityRows: rows,
      taints: parsedTaints,
      unschedulable: asBool(spec.unschedulable) === true,
      activePodCount: activePods,
    };
  }, [detail.object.spec, detail.object.status, detail.related.pods]);

  const capColumns: ColumnsType<NodeCapacityRow> = [
    {
      title: "Resource",
      dataIndex: "label",
      render: (value: string) => <span style={{ color: "var(--paper)", fontWeight: 510 }}>{value}</span>,
    },
    {
      title: "Scheduled / Reserved",
      dataIndex: "allocatedText",
      align: "right",
      render: (value: string) => <span className="mono muted">{value}</span>,
    },
    {
      title: "Allocatable",
      dataIndex: "allocatableText",
      align: "right",
      render: (value: string, row) => (
        <Tooltip title={row.rawAllocatable || undefined}>
          <span>
            <Mono>{value}</Mono>
          </span>
        </Tooltip>
      ),
    },
    {
      title: "Capacity",
      dataIndex: "capacityText",
      align: "right",
      render: (value: string, row) => (
        <Tooltip title={row.rawCapacity || undefined}>
          <span className="mono dim">{value}</span>
        </Tooltip>
      ),
    },
    {
      title: "Utilization / Allocatable",
      dataIndex: "pct",
      width: 230,
      render: (pct: number | null, row) =>
        pct != null ? (
          <Progress
            percent={Math.min(100, pct)}
            size="small"
            strokeColor={row.barColor}
            railColor="var(--graphite)"
            format={() => <span className="mono dim">{row.pctLabel}</span>}
          />
        ) : (
          <span className="dim">—</span>
        ),
    },
  ];

  const taintColumns: ColumnsType<NodeTaintRow> = [
    {
      title: "Key",
      dataIndex: "taintKey",
      render: (value: string) => (
        <span className="mono" style={{ color: "var(--paper)" }}>
          {value}
        </span>
      ),
    },
    {
      title: "Value",
      dataIndex: "value",
      render: (value: string) => (value ? <Mono>{value}</Mono> : <span className="dim">—</span>),
    },
    {
      title: "Effect",
      dataIndex: "effect",
      width: 170,
      render: (value: string) => <Pill tone={taintEffectTone(value)}>{value || "—"}</Pill>,
    },
    {
      title: "Added",
      dataIndex: "timeAdded",
      width: 110,
      render: (value: string | null) =>
        value ? <span className="mono dim">{relativeAge(value)} ago</span> : <span className="dim">—</span>,
    },
  ];

  return (
    <div className="tab-stack">
      <Section
        id="node-capacity"
        title="Capacity & Allocatable"
        {...section}
        extra={
          <span className="dim note">
            {activePodCount} active pod{activePodCount === 1 ? "" : "s"} on this node
          </span>
        }
      >
        <Table<NodeCapacityRow>
          size="small"
          rowKey="key"
          pagination={false}
          dataSource={capacityRows}
          columns={capColumns}
          scroll={{ x: "max-content" }}
          locale={{ emptyText: <Empty description="No capacity or allocatable stats reported" /> }}
        />
      </Section>

      <Section
        id="node-taints"
        title="Node Taints"
        {...section}
        extra={
          <>
            <span className="dim note">
              {taints.length} taint{taints.length === 1 ? "" : "s"}
            </span>
            {unschedulable ? <Pill tone="amber">Unschedulable (Cordoned)</Pill> : null}
          </>
        }
      >
        <Table<NodeTaintRow>
          size="small"
          rowKey="key"
          pagination={false}
          dataSource={taints}
          columns={taintColumns}
          scroll={{ x: "max-content" }}
          locale={{ emptyText: <Empty description="No taints configured on this Node" /> }}
        />
      </Section>
    </div>
  );
}
