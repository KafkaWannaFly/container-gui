import { App, Button, Dropdown, Tooltip } from "antd";
import type { ReactNode } from "react";
import {
  CopyOutlined,
  DownloadOutlined,
  FileEntryIcon,
  FileTextOutlined,
  MoreOutlined,
} from "../../../../components/icons";
import { Pill } from "../../../../components/ui";
import { saveContainerPath, toError } from "../../../../services/tauriApi";
import type { FsChange, FsEntry } from "../../../../types/docker";
import { baseName, type ContainerMount, MOUNT_TONE } from "./model";
import { readResolved } from "./useDirListing";

export function DiffPill({ kind }: { kind: FsChange["kind"] }) {
  const [tone, label, tip] =
    kind === "A"
      ? ["green", "added", "Added since the container was created"]
      : kind === "D"
        ? ["coral", "deleted", "Deleted since the container was created"]
        : ["amber", "changed", "Changed since the container was created"];
  return (
    <Tooltip title={tip}>
      <span>
        <Pill tone={tone}>{label}</Pill>
      </span>
    </Tooltip>
  );
}

export function FsNote({
  icon,
  title,
  sub,
  children,
}: {
  icon: ReactNode;
  title: ReactNode;
  sub?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="fs-empty">
      <span style={{ fontSize: 22, color: "var(--ash)" }}>{icon}</span>
      <div style={{ color: "var(--bone)" }}>{title}</div>
      {sub ? (
        <div className="dim" style={{ fontSize: 12, maxWidth: 440 }}>
          {sub}
        </div>
      ) : null}
      {children ? <div style={{ marginTop: 6 }}>{children}</div> : null}
    </div>
  );
}

export function FileNameCell({
  path,
  entry,
  inTree,
  mount,
  diff,
  changedDirs,
}: {
  path: string;
  entry: FsEntry;
  inTree: boolean;
  mount: ContainerMount | undefined;
  diff: FsChange["kind"] | undefined;
  changedDirs: Set<string>;
}) {
  return (
    <span className="fs-name">
      {inTree ? null : <FileEntryIcon entry={entry} />}
      <span className={`mono fs-label${entry.kind === "dir" ? " dir" : inTree ? " tree" : ""}`}>
        {entry.name}
      </span>
      {!inTree && entry.kind === "link" && entry.target ? (
        <span className="mono dim">→ {entry.target}</span>
      ) : null}
      {mount ? <Pill tone={MOUNT_TONE[mount.Type ?? ""] ?? "neutral"}>{mount.Type}</Pill> : null}
      {diff ? (
        inTree ? (
          <span className={`fs-dot d-${diff}`} />
        ) : (
          <DiffPill kind={diff} />
        )
      ) : entry.kind === "dir" && changedDirs.has(path) && inTree ? (
        <span className="fs-dot d-C" />
      ) : null}
    </span>
  );
}

/* per-row menu; links act on their target, the wrapper keeps clicks from opening the row */
export function FileRowMenu({
  id,
  path,
  entry,
  onCopy,
  save,
}: {
  id: string;
  path: string;
  entry: FsEntry;
  onCopy: (text: string, label: string) => void;
  save: (defaultName: string, writer: (dest: string) => Promise<string>) => Promise<void>;
}) {
  const { message } = App.useApp();
  const isDir = entry.kind === "dir";

  const copyContents = async () => {
    try {
      const result = await readResolved(id, path);
      if (result.kind !== "content" || result.file.content == null) {
        message.info("Only text files can be copied");
        return;
      }
      onCopy(result.file.content, entry.name);
    } catch (err) {
      message.error(toError(err).message);
    }
  };

  const download = async () => {
    let target = path;
    let archive = isDir;
    if (entry.kind === "link") {
      const result = await readResolved(id, path).catch(() => null);
      if (!result || result.kind === "special") {
        message.info("Nothing to download at the link target");
        return;
      }
      target = result.path;
      archive = result.kind === "dir";
    }
    const base = baseName(target);
    await save(archive ? `${base}.tar` : base, (dest) => saveContainerPath(id, target, archive, dest));
  };

  return (
    <Dropdown
      trigger={["click"]}
      placement="bottomRight"
      menu={{
        items: [
          { key: "path", label: "Copy path", icon: <CopyOutlined /> },
          {
            key: "content",
            label: "Copy contents",
            icon: <FileTextOutlined />,
            disabled: isDir || (entry.kind !== "file" && entry.kind !== "link"),
          },
          {
            key: "download",
            label: isDir ? "Download as .tar" : "Download",
            icon: <DownloadOutlined />,
            disabled: !["file", "dir", "link"].includes(entry.kind),
          },
        ],
        onClick: ({ key, domEvent }) => {
          domEvent.stopPropagation();
          if (key === "path") onCopy(path, "Path");
          if (key === "content") void copyContents();
          if (key === "download") void download();
        },
      }}
    >
      <Button
        className="fs-act"
        type="text"
        size="small"
        icon={<MoreOutlined />}
        aria-label={`Actions for ${entry.name}`}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      />
    </Dropdown>
  );
}
