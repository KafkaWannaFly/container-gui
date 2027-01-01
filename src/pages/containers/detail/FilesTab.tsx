import { useEffect, useRef, useState } from "react";
import { ArrowUpOutlined, DownloadOutlined, ReloadOutlined } from "../../../components/icons";
import { Mono, useSearch } from "../../../components/ui";
import { usePageCommands } from "../../../hooks/usePageCommands";
import { useSaveFile } from "../../../hooks/useSaveFile";
import { saveContainerPath } from "../../../services/tauriApi";
import { useFilesPreferences } from "../../../stores/preferencesStore";
import type { FsEntry } from "../../../types/docker";
import { DirListingPane } from "./files/DirListingPane";
import { FileNameCell, FileRowMenu } from "./files/FileBadges";
import { FilePreviewPane } from "./files/FilePreviewPane";
import { FileMetaBar, FileToolbar } from "./files/FileToolbar";
import { FileTreePane } from "./files/FileTreePane";
import { baseName, mountAtPath, mountForPath } from "./files/model";
import { useDirListing, useFilesNavigation, useHeight } from "./files/useDirListing";
import { join, parentOf, sortEntries } from "./fsPath";
import { containerName, type TabProps } from "./model";

export default function FilesTab({ ctr, onCopy, onOpenTab }: TabProps) {
  const id = ctr.Id;
  const running = !!ctr.State?.Running;
  const search = useSearch();
  const [pathInput, setPathInput] = useState("");
  const { hidden: showHidden, wrap, setFiles } = useFilesPreferences();
  const [bodyRef, bodyHeight] = useHeight<HTMLDivElement>();
  const save = useSaveFile();

  const nav = useFilesNavigation(id, () => search.setQuery(""));
  const { dirs, loadedKeys, growing, requestDir, reloadDirs, loadMore } = useDirListing({
    id,
    startedAt: ctr.State?.StartedAt,
    running,
    cwd: nav.cwd,
  });

  const mounts = ctr.Mounts ?? [];
  const cwdState = dirs[nav.cwd];
  const allEntries = cwdState?.listing?.entries ?? [];
  const hiddenCount = allEntries.filter((e) => e.name.startsWith(".")).length;
  const rows = sortEntries(allEntries)
    .filter((e) => showHidden || !e.name.startsWith("."))
    .filter((e) => search.match(e.name))
    .map((entry) => ({ key: join(nav.cwd, entry.name), path: join(nav.cwd, entry.name), entry }));
  const shownPath = nav.open ?? nav.cwd;

  // Scroll back to the top when switching what's shown.
  const prevShownPathRef = useRef<string | null>(null);
  useEffect(() => {
    if (prevShownPathRef.current === shownPath) return;
    prevShownPathRef.current = shownPath;
    bodyRef.current?.scrollTo(0, 0);
  }, [shownPath, bodyRef]);

  const refresh = () => {
    void reloadDirs();
    void nav.changes.refetch();
    if (nav.open) void nav.opened.refetch();
  };

  const downloadOpened = () => {
    const data = nav.data;
    if (data?.kind !== "content") return;
    const base = baseName(data.path);
    void save(base, (dest) => saveContainerPath(id, data.path, false, dest));
  };

  usePageCommands([
    {
      id: "container.files.refresh",
      group: "Files",
      label: "Refresh files",
      keywords: "refresh reload files directory",
      icon: <ReloadOutlined />,
      action: refresh,
    },
    {
      id: "container.files.parent",
      group: "Files",
      label: "Go to parent folder",
      keywords: "parent folder up files directory",
      icon: <ArrowUpOutlined />,
      disabled: nav.cwd === "/",
      action: () => nav.go(parentOf(nav.cwd)),
    },
    {
      id: "container.files.toggle-hidden",
      group: "Files",
      label: showHidden ? "Hide hidden files" : "Show hidden files",
      keywords: "hidden dotfiles files toggle",
      icon: <ReloadOutlined />,
      badge: showHidden ? "shown" : "hidden",
      action: () => setFiles({ hidden: !showHidden }),
    },
    {
      id: "container.files.toggle-wrap",
      group: "Files",
      label: wrap ? "Disable line wrap" : "Enable line wrap",
      keywords: "wrap lines file preview",
      icon: <ReloadOutlined />,
      disabled: !nav.file?.content,
      badge: wrap ? "wrapped" : undefined,
      action: () => setFiles({ wrap: !wrap }),
    },
    {
      id: "container.files.download",
      group: "Files",
      label: "Download current file",
      keywords: "download save copy file",
      icon: <DownloadOutlined />,
      disabled: nav.data?.kind !== "content",
      action: downloadOpened,
    },
  ]);

  const renderName = (path: string, entry: FsEntry, inTree: boolean) => (
    <FileNameCell
      path={path}
      entry={entry}
      inTree={inTree}
      mount={mountAtPath(mounts, path)}
      diff={nav.changeMap.get(path)}
      changedDirs={nav.changedDirs}
    />
  );

  const renderMenu = (path: string, entry: FsEntry) => (
    <FileRowMenu id={id} path={path} entry={entry} onCopy={onCopy} save={save} />
  );

  return (
    <div className="card">
      <div className="fs panel">
        <FileTreePane
          running={running}
          dirs={dirs}
          showHidden={showHidden}
          expanded={nav.expanded}
          loadedKeys={loadedKeys}
          selectedPath={shownPath}
          onExpand={nav.setExpanded}
          onLoadDir={requestDir}
          onVisit={nav.visit}
          renderName={(path, entry) => renderName(path, entry, true)}
          renderMenu={renderMenu}
        />

        <div className="fs-main">
          <FileToolbar
            cwd={nav.cwd}
            open={nav.open}
            shownPath={shownPath}
            file={nav.file}
            wrap={wrap}
            showHidden={showHidden}
            searchInputProps={search.inputProps}
            onGo={nav.go}
            onSetFiles={setFiles}
            onDownload={downloadOpened}
            onRefresh={refresh}
          />
          <FileMetaBar
            file={nav.file}
            data={nav.data}
            linked={nav.linked}
            lineCount={nav.lines.length}
            lang={nav.lang}
            diff={nav.changeMap.get(nav.data?.path ?? "")}
            mount={mountForPath(mounts, shownPath)}
            onVisit={nav.visit}
          />

          <div className="fs-body" ref={bodyRef}>
            {nav.open ? (
              <FilePreviewPane
                open={nav.open}
                isLoading={nav.opened.isLoading}
                error={nav.opened.error}
                data={nav.data}
                masked={nav.masked}
                lang={nav.lang}
                wrap={wrap}
                onOpenTab={onOpenTab}
                onReveal={() => nav.setRevealed(true)}
                onDownload={downloadOpened}
              />
            ) : (
              <DirListingPane
                running={running}
                cwd={nav.cwd}
                cwdState={cwdState}
                rows={rows}
                bodyHeight={bodyHeight}
                growing={growing}
                pathInput={pathInput}
                searchActive={search.active}
                hiddenCount={hiddenCount}
                showHidden={showHidden}
                onPathInputChange={setPathInput}
                onVisit={nav.visit}
                onOpenTab={onOpenTab}
                onReloadDirs={() => void reloadDirs()}
                onLoadMore={(path) => void loadMore(path)}
                renderName={(path, entry) => renderName(path, entry, false)}
                renderMenu={renderMenu}
              />
            )}
          </div>
        </div>
      </div>

      <div className="toolbar" style={{ marginTop: 10 }}>
        <span className="dim" style={{ fontSize: 12 }}>
          <Mono>
            docker cp {nav.linked ? "-L " : ""}
            {containerName(ctr)}:{shownPath} .
          </Mono>
        </span>
        <span className="spacer" />
        <span className="dim" style={{ fontSize: 12 }}>
          Read-only ·{" "}
          {nav.changes.data ? `${nav.changes.data.length} paths differ from the image` : "checking changes…"}
        </span>
      </div>
    </div>
  );
}
