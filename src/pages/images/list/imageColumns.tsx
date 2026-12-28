import { type App, type MenuProps, Spin, type TableColumnsType, Tooltip } from "antd";
import { formatDistanceToNow } from "date-fns";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { DeleteOutlined, HistoryOutlined, InfoCircleOutlined, TagOutlined } from "../../../components/icons";
import { Mono, RowActions, StateDot } from "../../../components/ui";
import { formatBytes, middleEllipsis, shortId } from "../../../types/docker";
import type { ImageUsage, Row } from "./imageListUtils";

function UsageDot({ usage }: { usage?: ImageUsage | undefined }) {
  if (usage?.running) {
    return <StateDot state="running" label={`In use by ${usage.running} running container(s)`} />;
  }
  if (usage?.total) {
    return (
      <StateDot state="in-use" color="var(--amber)" label={`Used by ${usage.total} stopped container(s)`} />
    );
  }
  return <StateDot state="unused" label="Unused" />;
}

interface RowMenuDeps {
  pending: Set<string>;
  modal: ReturnType<typeof App.useApp>["modal"];
  onInspect: (id: string) => void;
  onHistory: (ref: string) => void;
  onTag: (row: Row) => void;
  onRemoveRef: (ref: string) => Promise<unknown>;
}

export function buildImageRowMenuGroups(row: Row, deps: RowMenuDeps): MenuProps["items"][] {
  if (row.isGroup) return [];
  return [
    [
      {
        key: "details",
        label: "Details",
        icon: <InfoCircleOutlined />,
        onClick: () => deps.onInspect(row.id),
      },
      {
        key: "history",
        label: "Layer history",
        icon: <HistoryOutlined />,
        onClick: () => deps.onHistory(row.ref),
      },
      { key: "tag", label: "Tag image", icon: <TagOutlined />, onClick: () => deps.onTag(row) },
    ],
    [
      {
        key: "delete",
        label: "Delete",
        icon: <DeleteOutlined />,
        danger: true,
        disabled: deps.pending.has(row.ref),
        onClick: () => {
          deps.modal.confirm({
            title: "Delete image?",
            centered: true,
            okText: "Delete",
            okType: "danger",
            content: (
              <span>
                <Mono>{row.dangling ? shortId(row.id) : row.ref}</Mono> will be deleted
                {row.sharedWith > 0 ? "; the image stays because it has other tags." : "."}
              </span>
            ),
            onOk: () => {
              void deps.onRemoveRef(row.ref).catch(() => undefined);
            },
          });
        },
      },
    ],
  ];
}

interface ColumnDeps {
  nameCol: { title: (label: string) => ReactNode; maxChars: (fallback: number) => number };
  pending: Set<string>;
  usageByImage: Map<string, ImageUsage>;
  rowMenuGroups: (row: Row) => MenuProps["items"][];
}

export function buildImageColumns({
  nameCol,
  pending,
  usageByImage,
  rowMenuGroups,
}: ColumnDeps): TableColumnsType<Row> {
  return [
    {
      title: nameCol.title("Name"),
      key: "name",
      render: (_, row) => {
        if (row.isGroup)
          return (
            <span style={{ display: "inline-flex", alignItems: "baseline", gap: 8 }}>
              <span className="row-link" style={row.dangling ? { color: "var(--ash)" } : undefined}>
                {row.repo}
              </span>
              <span className="mono dim">
                {row.count} {row.dangling ? "image" : "version"}
                {row.count > 1 ? "s" : ""}
              </span>
            </span>
          );
        const full = row.dangling ? "<none>" : `${row.repo}:${row.tag}`;
        const short = middleEllipsis(full, nameCol.maxChars(row.inGroup ? 56 : 36));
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
              {pending.has(row.ref) ? <Spin size="small" /> : <UsageDot usage={usageByImage.get(row.id)} />}
            </span>
            <div
              className="col-ellipsis-box"
              style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 2 }}
            >
              <Tooltip title={short !== full ? full : undefined}>
                <Link
                  to={`/images/${encodeURIComponent(row.id)}`}
                  className="row-link"
                  style={{ whiteSpace: "nowrap", ...(row.dangling ? { color: "var(--ash)" } : {}) }}
                >
                  {short}
                </Link>
              </Tooltip>
              <span className="mono dim">{shortId(row.id)}</span>
            </div>
          </div>
        );
      },
    },
    {
      title: "Tags",
      key: "tags",
      width: 80,
      render: (_, row) => {
        if (row.isGroup) return <span className="dim">—</span>;
        const count = row.dangling ? 0 : row.sharedWith + 1;
        return <span className={count ? "mono" : "mono dim"}>{count}</span>;
      },
    },
    {
      title: "Containers",
      key: "containers",
      width: 160,
      render: (_, row) => {
        if (row.isGroup) return <span className="dim">—</span>;
        const imageUsage = usageByImage.get(row.id);
        if (!imageUsage) return <span className="mono dim">0</span>;
        return (
          <span className="mono" style={{ whiteSpace: "nowrap" }}>
            {imageUsage.total}
            {imageUsage.running ? <span className="dim"> ({imageUsage.running} running)</span> : null}
          </span>
        );
      },
    },
    {
      title: "Size",
      dataIndex: "size",
      width: 110,
      render: (value: number, row) =>
        row.isGroup ? <span className="dim">—</span> : <span className="mono">{formatBytes(value)}</span>,
    },
    {
      title: "Created",
      dataIndex: "created",
      width: 170,
      render: (value: number) => (
        <span className="dim" style={{ whiteSpace: "nowrap" }}>
          {formatDistanceToNow(new Date(value * 1000), { addSuffix: true })}
        </span>
      ),
    },
    {
      title: "",
      key: "actions",
      width: 56,
      align: "right",
      render: (_, row) => (row.isGroup ? null : <RowActions groups={rowMenuGroups(row)} />),
    },
  ];
}
