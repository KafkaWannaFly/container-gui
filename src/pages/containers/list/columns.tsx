import { openUrl } from "@tauri-apps/plugin-opener";
import { Button, type MenuProps, Spin, type TableColumnsType, Tooltip } from "antd";
import { formatDistanceToNow } from "date-fns";
import { Link } from "react-router-dom";
import { MinusCircleOutlined, PlayCircleOutlined } from "../../../components/icons";
import { CopyButton, RowActions, StateDot, type useColumnMaxChars } from "../../../components/ui";
import {
  type ContainerStats,
  formatBytes,
  middleEllipsis,
  portLabel,
  portUrl,
  shortId,
} from "../../../types/docker";
import {
  actionApplies,
  type ActionKind,
  type ContainerRow,
  groupEligibleIds,
  groupTotals,
  type Row,
  uniquePorts,
} from "./model";

function NameCell({
  row,
  nameCol,
  pending,
}: {
  row: Row;
  nameCol: ReturnType<typeof useColumnMaxChars>;
  pending: Record<string, ActionKind>;
}) {
  if (row.kind === "group") {
    return (
      <span style={{ display: "inline-flex", alignItems: "baseline", gap: 8 }}>
        <Link to={`/containers/group/${encodeURIComponent(row.project)}`} className="row-link">
          {row.project}
        </Link>
        <span className="mono dim">
          {row.children.length} container{row.children.length === 1 ? "" : "s"}
        </span>
      </span>
    );
  }
  const reserved = row.composeProject ? 56 : 36;
  const full = row.names[0] ?? shortId(row.id);
  const short = middleEllipsis(full, nameCol.maxChars(reserved));
  const image = middleEllipsis(row.image, nameCol.maxChars(reserved, 7.8));
  return (
    <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
      <span
        style={{
          display: "inline-flex",
          alignSelf: "stretch",
          alignItems: "center",
          justifyContent: "center",
          minWidth: 10,
        }}
      >
        {pending[row.id] ? <Spin size="small" /> : <StateDot state={row.state} />}
      </span>
      <div
        className="col-ellipsis-box"
        style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 2 }}
      >
        <Tooltip title={short !== full ? full : undefined}>
          <Link to={`/containers/${row.id}`} className="row-link" style={{ whiteSpace: "nowrap" }}>
            {short}
          </Link>
        </Tooltip>
        <Tooltip title={image !== row.image ? row.image : undefined}>
          <span className="mono" style={{ whiteSpace: "nowrap" }}>
            {image}
          </span>
        </Tooltip>
        <span className="mono dim">{shortId(row.id)}</span>
      </div>
    </div>
  );
}

function PortsCell({ row }: { row: Row }) {
  if (row.kind === "group") {
    return (
      <span className="mono dim">
        {row.children.reduce((sum, child) => sum + uniquePorts(child.ports).length, 0)} port mappings
      </span>
    );
  }
  if (!row.ports.length) return <span className="dim">—</span>;
  return (
    <div style={{ display: "flex", flexDirection: "column" }}>
      {uniquePorts(row.ports).map((port) => {
        if (!port.publicPort || port.type !== "tcp") {
          return (
            <span key={portLabel(port)} className="mono dim">
              {portLabel(port)}
            </span>
          );
        }
        const url = portUrl(port.publicPort, port.privatePort);
        return (
          <span key={portLabel(port)} className="mono dim port-row">
            <Tooltip title={`Open ${url} in the browser`}>
              <button type="button" className="port-link" onClick={() => void openUrl(url)}>
                localhost:{port.publicPort}
              </button>
            </Tooltip>
            {" → "}
            {port.privatePort}/{port.type}
            <CopyButton text={url} what="URL" />
          </span>
        );
      })}
    </div>
  );
}

function PowerCell({
  row,
  pending,
  runAction,
  runGroupBatch,
}: {
  row: Row;
  pending: Record<string, ActionKind>;
  runAction: (id: string, action: ActionKind) => void;
  runGroupBatch: (children: ContainerRow[], action: ActionKind) => void;
}) {
  if (row.kind === "group") {
    const stoppable = groupEligibleIds(row.children, "stop");
    const startable = groupEligibleIds(row.children, "start");
    if (stoppable.length) {
      return (
        <Tooltip title={`Stop ${stoppable.length} running`}>
          <Button
            type="text"
            size="small"
            aria-label="Stop group"
            icon={<MinusCircleOutlined />}
            onClick={() => runGroupBatch(row.children, "stop")}
          />
        </Tooltip>
      );
    }
    if (startable.length) {
      return (
        <Tooltip title={`Start ${startable.length} stopped`}>
          <Button
            type="text"
            size="small"
            aria-label="Start group"
            icon={<PlayCircleOutlined />}
            onClick={() => runGroupBatch(row.children, "start")}
          />
        </Tooltip>
      );
    }
    return null;
  }
  if (pending[row.id]) return <Spin size="small" />;
  if (actionApplies("stop", row.state)) {
    return (
      <Tooltip title="Stop">
        <Button
          type="text"
          size="small"
          aria-label="Stop"
          icon={<MinusCircleOutlined />}
          onClick={() => runAction(row.id, "stop")}
        />
      </Tooltip>
    );
  }
  if (actionApplies("start", row.state)) {
    return (
      <Tooltip title="Start">
        <Button
          type="text"
          size="small"
          aria-label="Start"
          icon={<PlayCircleOutlined />}
          onClick={() => runAction(row.id, "start")}
        />
      </Tooltip>
    );
  }
  return null;
}

export function createContainerColumns({
  nameCol,
  pending,
  statsById,
  rowMenuGroups,
  runAction,
  runGroupBatch,
}: {
  nameCol: ReturnType<typeof useColumnMaxChars>;
  pending: Record<string, ActionKind>;
  statsById: Map<string, ContainerStats>;
  rowMenuGroups: (row: Row) => MenuProps["items"][];
  runAction: (id: string, action: ActionKind) => void;
  runGroupBatch: (children: ContainerRow[], action: ActionKind) => void;
}): TableColumnsType<Row> {
  return [
    {
      title: nameCol.title("Name"),
      key: "name",
      render: (_, row) => <NameCell row={row} nameCol={nameCol} pending={pending} />,
    },
    {
      title: "CPU",
      key: "cpu",
      width: 90,
      align: "right",
      render: (_, row) => {
        const value =
          row.kind === "group" ? groupTotals(row.children, statsById).cpu : statsById.get(row.id)?.cpuPercent;
        return <span className="mono">{value == null ? "—" : (value / 100).toFixed(2)}</span>;
      },
    },
    {
      title: "Memory",
      key: "memory",
      width: 110,
      align: "right",
      render: (_, row) => {
        const value =
          row.kind === "group"
            ? groupTotals(row.children, statsById).memory
            : statsById.get(row.id)?.memoryUsage;
        return <span className="mono">{value ? formatBytes(value, 2) : "—"}</span>;
      },
    },
    {
      title: "Ports",
      key: "ports",
      render: (_, row) => <PortsCell row={row} />,
    },
    {
      title: "Created",
      key: "created",
      width: 130,
      render: (_, row) =>
        row.kind === "container" ? (
          <span className="dim">
            {formatDistanceToNow(new Date(row.created * 1000), { addSuffix: true })}
          </span>
        ) : null,
    },
    {
      title: "",
      key: "power",
      width: 48,
      align: "right",
      render: (_, row) => (
        <PowerCell row={row} pending={pending} runAction={runAction} runGroupBatch={runGroupBatch} />
      ),
    },
    {
      title: "",
      key: "actions",
      width: 56,
      align: "right",
      render: (_, row) => <RowActions groups={rowMenuGroups(row)} />,
    },
  ];
}
