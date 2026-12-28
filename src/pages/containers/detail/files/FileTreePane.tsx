import { Tree, type TreeDataNode } from "antd";
import { type ReactNode, useMemo } from "react";
import { FileEntryIcon, FolderEntryIcon } from "../../../../components/icons";
import type { FsEntry } from "../../../../types/docker";
import { join, sortEntries } from "../fsPath";
import type { DirState } from "./model";
import { useHeight } from "./useDirListing";

export function FileTreePane({
  running,
  dirs,
  showHidden,
  expanded,
  loadedKeys,
  selectedPath,
  onExpand,
  onLoadDir,
  onVisit,
  renderName,
  renderMenu,
}: {
  running: boolean;
  dirs: Record<string, DirState>;
  showHidden: boolean;
  expanded: string[];
  loadedKeys: string[];
  selectedPath: string;
  onExpand: (keys: string[]) => void;
  onLoadDir: (path: string) => void;
  onVisit: (path: string, entry?: FsEntry) => void;
  renderName: (path: string, entry: FsEntry) => ReactNode;
  renderMenu: (path: string, entry: FsEntry) => ReactNode;
}) {
  const [treeRef, treeHeight] = useHeight<HTMLDivElement>();

  const treeData = useMemo(() => {
    const build = (path: string, entry: FsEntry): TreeDataNode & { entry: FsEntry } => {
      const state = dirs[path];
      const kids =
        entry.kind === "dir" && state?.listing
          ? sortEntries(state.listing.entries)
              .filter((e) => showHidden || !e.name.startsWith("."))
              .map((child) => build(join(path, child.name), child))
          : undefined;
      return {
        key: path,
        entry,
        isLeaf: entry.kind !== "dir" || (state?.error != null && !state.listing),
        icon:
          entry.kind === "dir" ? (
            ({ expanded: isOpen }: { expanded?: boolean }) => (
              <FolderEntryIcon name={entry.name} open={isOpen} isRoot={path === "/"} />
            )
          ) : (
            <FileEntryIcon entry={entry} />
          ),
        title: path,
        ...(kids !== undefined ? { children: kids } : {}),
      };
    };
    const root: FsEntry = { name: "/", kind: "dir", size: 0, mode: "", owner: "", mtime: 0, target: null };
    return [build("/", root)];
  }, [dirs, showHidden]);

  return (
    <div className="fs-tree" ref={treeRef}>
      {running ? (
        <Tree
          showIcon
          blockNode
          height={treeHeight - 16}
          treeData={treeData}
          expandedKeys={expanded}
          loadedKeys={loadedKeys}
          onExpand={(keys) => onExpand(keys.map(String))}
          loadData={async (node) => onLoadDir(String(node.key))}
          selectedKeys={[selectedPath]}
          onSelect={(_, info) => {
            const node = info.node as unknown as { key: string; entry: FsEntry };
            onVisit(node.key, node.entry);
          }}
          titleRender={(node) => {
            const n = node as unknown as { key: string; entry: FsEntry };
            return (
              <span className="fs-tnode">
                {n.key === "/" ? (
                  <span className="fs-name">
                    <span className="mono" style={{ color: "var(--paper)" }}>
                      /
                    </span>
                  </span>
                ) : (
                  renderName(n.key, n.entry)
                )}
                {n.key === "/" ? null : renderMenu(n.key, n.entry)}
              </span>
            );
          }}
        />
      ) : (
        <div className="dim" style={{ padding: 10, fontSize: 12 }}>
          Start the container to browse.
        </div>
      )}
    </div>
  );
}
