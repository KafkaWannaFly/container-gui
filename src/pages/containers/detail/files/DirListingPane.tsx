import { Button, Empty, Input, Spin, Table } from "antd";
import { format } from "date-fns";
import type { ReactNode } from "react";
import { FolderOutlined, ReloadOutlined } from "../../../../components/icons";
import { type FsEntry, formatBytes } from "../../../../types/docker";
import { classify } from "../fsPath";
import { FsNote } from "./FileBadges";
import { type DirState, type FileRow, isNoShellError, MAX_PAGE } from "./model";

function createListingColumns(
  renderName: (path: string, entry: FsEntry) => ReactNode,
  renderMenu: (path: string, entry: FsEntry) => ReactNode,
) {
  return [
    {
      title: "Name",
      key: "name",
      render: (_: unknown, r: FileRow) => renderName(r.path, r.entry),
    },
    {
      title: "Size",
      key: "size",
      width: 100,
      align: "right" as const,
      render: (_: unknown, r: FileRow) =>
        r.entry.kind === "dir" ? (
          <span className="dim">—</span>
        ) : (
          <span className="mono dim">
            {formatBytes(r.entry.size) === "—" ? "0 B" : formatBytes(r.entry.size)}
          </span>
        ),
    },
    {
      title: "Permissions",
      key: "mode",
      width: 120,
      render: (_: unknown, r: FileRow) => <span className="mono dim">{r.entry.mode}</span>,
    },
    {
      title: "Owner",
      key: "owner",
      width: 90,
      render: (_: unknown, r: FileRow) => <span className="mono dim">{r.entry.owner}</span>,
    },
    {
      title: "Modified",
      key: "mtime",
      width: 140,
      render: (_: unknown, r: FileRow) => (
        <span className="mono dim">
          {r.entry.mtime ? format(new Date(r.entry.mtime * 1000), "yyyy-MM-dd HH:mm") : "—"}
        </span>
      ),
    },
    {
      title: "",
      key: "act",
      width: 44,
      align: "right" as const,
      render: (_: unknown, r: FileRow) => renderMenu(r.path, r.entry),
    },
  ];
}

export function DirListingPane({
  running,
  cwd,
  cwdState,
  rows,
  bodyHeight,
  growing,
  pathInput,
  searchActive,
  hiddenCount,
  showHidden,
  onPathInputChange,
  onVisit,
  onOpenTab,
  onReloadDirs,
  onLoadMore,
  renderName,
  renderMenu,
}: {
  running: boolean;
  cwd: string;
  cwdState: DirState | undefined;
  rows: FileRow[];
  bodyHeight: number;
  growing: string | null;
  pathInput: string;
  searchActive: boolean;
  hiddenCount: number;
  showHidden: boolean;
  onPathInputChange: (value: string) => void;
  onVisit: (path: string, entry?: FsEntry) => void;
  onOpenTab: (tab: string) => void;
  onReloadDirs: () => void;
  onLoadMore: (path: string) => void;
  renderName: (path: string, entry: FsEntry) => ReactNode;
  renderMenu: (path: string, entry: FsEntry) => ReactNode;
}) {
  if (!running) {
    return (
      <FsNote
        icon={<FolderOutlined />}
        title="Browsing needs a running container"
        sub="Directory listings run find/stat inside the container. You can still open a file you know the path of — reading uses the archive API, which works on stopped containers."
      >
        <Input.Search
          placeholder="/etc/nginx/nginx.conf"
          value={pathInput}
          onChange={(e) => onPathInputChange(e.target.value)}
          onSearch={(value) => value.startsWith("/") && onVisit(value.trim())}
          enterButton="Open"
          style={{ width: 360 }}
        />
      </FsNote>
    );
  }
  if (classify(cwd) === "virtual" && cwd !== "/") {
    return (
      <FsNote
        icon={<FolderOutlined />}
        title={`${cwd} is a kernel-generated filesystem`}
        sub="Its contents are produced on read and are not listed here. Use the Exec tab to inspect it."
      >
        <Button onClick={() => onOpenTab("exec")}>Open Exec tab</Button>
      </FsNote>
    );
  }
  if (!cwdState || (cwdState.loading && !cwdState.listing)) {
    return (
      <div className="fs-empty">
        <Spin />
      </div>
    );
  }
  if (cwdState.error) {
    const noShell = isNoShellError(cwdState.error);
    return (
      <FsNote
        icon={<FolderOutlined />}
        title={noShell ? "This image has no shell" : `Could not list ${cwd}`}
        sub={
          noShell
            ? "Listing runs sh, find and stat inside the container, and this image (likely distroless or scratch) does not ship them. Files with a known path can still be opened."
            : cwdState.error
        }
      >
        {noShell ? (
          <Input.Search
            placeholder="/app/config.json"
            value={pathInput}
            onChange={(e) => onPathInputChange(e.target.value)}
            onSearch={(value) => value.startsWith("/") && onVisit(value.trim())}
            enterButton="Open"
            style={{ width: 360 }}
          />
        ) : (
          <Button icon={<ReloadOutlined />} onClick={onReloadDirs}>
            Retry
          </Button>
        )}
      </FsNote>
    );
  }

  const cols = createListingColumns(renderName, renderMenu);

  return (
    <>
      {cwdState.listing?.truncated ? (
        <div className="fs-trunc">
          Showing the first {cwdState.limit.toLocaleString()} entries of a large directory (unsorted sample).
          {cwdState.limit < MAX_PAGE ? (
            <Button
              type="link"
              size="small"
              loading={cwdState.loading || growing === cwd}
              onClick={() => onLoadMore(cwd)}
            >
              Load up to {MAX_PAGE.toLocaleString()}
            </Button>
          ) : (
            <span> Use the Exec tab for the rest.</span>
          )}
        </div>
      ) : null}
      <Table
        size="small"
        virtual
        scroll={{ x: 560, y: bodyHeight - 40 - (cwdState.listing?.truncated ? 34 : 0) }}
        columns={cols}
        dataSource={rows}
        pagination={false}
        onRow={(r) => ({
          onClick: () => onVisit(r.path, r.entry),
          onKeyDown: (e) => e.key === "Enter" && onVisit(r.path, r.entry),
          tabIndex: 0,
        })}
        locale={{
          emptyText: (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={
                searchActive
                  ? "No matching entries"
                  : hiddenCount && !showHidden
                    ? `Only hidden files (${hiddenCount})`
                    : "Empty directory"
              }
            />
          ),
        }}
      />
    </>
  );
}
