import { Button, Switch, Tooltip } from "antd";
import { format } from "date-fns";
import { Fragment } from "react";
import {
  ArrowUpOutlined,
  DownloadOutlined,
  LinkOutlined,
  ReloadOutlined,
  SearchOutlined,
} from "../../../../components/icons";
import { Pill, SearchInput, type useSearch } from "../../../../components/ui";
import { type FileContent, type FsChange, formatBytes } from "../../../../types/docker";
import { parentOf } from "../fsPath";
import { DiffPill } from "./FileBadges";
import { type ContainerMount, MOUNT_TONE, type Opened, pathSegments } from "./model";

export function FileMetaBar({
  file,
  data,
  linked,
  lineCount,
  lang,
  diff,
  mount,
  onVisit,
}: {
  file: FileContent | null;
  data: Opened | undefined;
  linked: Opened | null;
  lineCount: number;
  lang: string | null;
  diff: FsChange["kind"] | undefined;
  mount: ContainerMount | undefined;
  onVisit: (path: string) => void;
}) {
  return (
    <>
      {linked ? (
        <div className="fs-meta mono">
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "var(--teal)" }}>
            <LinkOutlined /> symlink → {data?.path}
          </span>
          {data?.kind === "content" ? (
            <Button type="text" size="small" onClick={() => onVisit(data.path)}>
              Go to {data.path}
            </Button>
          ) : null}
        </div>
      ) : null}
      {file ? (
        <div className="fs-meta mono">
          <span>{file.mode}</span>
          <span>{formatBytes(file.size) === "—" ? "0 B" : formatBytes(file.size)}</span>
          {file.content ? <span>{lineCount.toLocaleString()} lines</span> : null}
          {file.mtime ? (
            <span>modified {format(new Date(file.mtime * 1000), "yyyy-MM-dd HH:mm")}</span>
          ) : null}
          {lang ? <span>{lang}</span> : null}
          {diff ? <DiffPill kind={diff} /> : null}
          {mount ? (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <Pill tone={MOUNT_TONE[mount.Type ?? ""] ?? "neutral"}>{mount.Type}</Pill>
              {mount.Type === "volume" ? mount.Name : mount.Source || mount.Destination} (
              {mount.RW === false ? "ro" : "rw"})
            </span>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

export function FileToolbar({
  cwd,
  open,
  shownPath,
  file,
  wrap,
  showHidden,
  searchInputProps,
  onGo,
  onSetFiles,
  onDownload,
  onRefresh,
}: {
  cwd: string;
  open: string | null;
  shownPath: string;
  file: FileContent | null;
  wrap: boolean;
  showHidden: boolean;
  searchInputProps: ReturnType<typeof useSearch>["inputProps"];
  onGo: (path: string) => void;
  onSetFiles: (patch: { hidden?: boolean; wrap?: boolean }) => void;
  onDownload: () => void;
  onRefresh: () => void;
}) {
  const segs = pathSegments(shownPath);

  return (
    <div className="fs-bar">
      <div className="fs-crumb mono">
        <button type="button" className={`seg${shownPath === "/" ? " cur" : ""}`} onClick={() => onGo("/")}>
          /
        </button>
        {segs.map((s, i) => {
          const p = `/${segs.slice(0, i + 1).join("/")}`;
          const last = i === segs.length - 1;
          return (
            <Fragment key={p}>
              {i > 0 ? <span className="sep">/</span> : null}
              <button type="button" className={`seg${last ? " cur" : ""}`} onClick={() => !last && onGo(p)}>
                {s}
              </button>
            </Fragment>
          );
        })}
      </div>

      {open ? (
        <>
          {file?.content ? (
            <span className="switch-label" style={{ marginRight: 4 }}>
              <Switch size="small" checked={wrap} onChange={(value) => onSetFiles({ wrap: value })} />
              <span className="dim">Wrap</span>
            </span>
          ) : null}
          {file?.kind === "file" ? (
            <Button size="small" icon={<DownloadOutlined />} onClick={onDownload}>
              Download
            </Button>
          ) : null}
        </>
      ) : (
        <>
          <SearchInput
            {...searchInputProps}
            size="small"
            placeholder="Filter"
            prefix={<SearchOutlined style={{ color: "var(--ash)" }} />}
            style={{ width: 250 }}
          />
          <span className="switch-label">
            <Switch size="small" checked={showHidden} onChange={(value) => onSetFiles({ hidden: value })} />
            <span className="dim">Hidden</span>
          </span>
          <Tooltip title="Parent folder">
            <Button
              type="text"
              size="small"
              icon={<ArrowUpOutlined />}
              aria-label="Parent folder"
              disabled={cwd === "/"}
              onClick={() => onGo(parentOf(cwd))}
            />
          </Tooltip>
        </>
      )}
      <Tooltip title="Refresh">
        <Button type="text" size="small" icon={<ReloadOutlined />} aria-label="Refresh" onClick={onRefresh} />
      </Tooltip>
    </div>
  );
}
