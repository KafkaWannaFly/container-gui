import { Alert, Button, Dropdown, Select, Tooltip } from "antd";
import { type ComponentProps, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Virtuoso, type VirtuosoHandle } from "react-virtuoso";
import { ClearOutlined, DownloadOutlined, MoreOutlined, SearchOutlined } from "../icons";
import { SearchInput, StateDot } from "../ui";
import { AnchorNotice, FollowButton, type LevelCounts, LogLevelSelect } from "./LogControls";
import { LogDisplayMenu, type PrettyMenuMode } from "./LogDisplayMenu";
import { type LogLine, type LogSource } from "./logModel";
import { type Level, type Stamps } from "./logParse";
import { LogRow } from "./LogRow";
import { SourceFilter } from "./SourceFilter";

const NO_WARNINGS: string[] = [];

export type LogViewMode = "merged" | "split";
export type LogLevelFilter = "all" | Level;

export interface LogsPanelProps {
  sources: LogSource[];
  rows: LogLine[];
  counts: Record<Level, number>;
  searchInputProps: ComponentProps<typeof SearchInput>;
  searchPlaceholder?: string | undefined;
  highlight: (text: string) => ReactNode;
  level: LogLevelFilter;
  setLevel: (value: LogLevelFilter) => void;
  tail: string;
  setTail: (value: string) => void;
  tailOptions: { value: string; label: string }[];
  tailWidth?: number | undefined;
  searchWidth?: number | undefined;
  stamps: Stamps;
  zone: string | null;
  wrap: boolean;
  pretty: boolean;
  hasJson: boolean;
  prettyMode?: PrettyMenuMode | undefined;
  onUpdateLogs: ComponentProps<typeof LogDisplayMenu>["onUpdate"];
  follow: boolean;
  setFollow: (value: boolean) => void;
  view: LogViewMode;
  setView: (value: LogViewMode) => void;
  showViewToggle?: boolean | undefined;
  showSourceFilter?: boolean | undefined;
  /** Custom source picker replacing the default flat SourceFilter. */
  sourceFilterNode?: ReactNode;
  showSourceTag?: boolean | undefined;
  sourceNoun: string;
  sourceNounLower?: string | undefined;
  hiddenSources: string[];
  setHiddenSources: (ids: string[]) => void;
  canClear?: boolean | undefined;
  onClear: () => void;
  /** Collapse Clear and the download action into one overflow menu. */
  actionsInMenu?: boolean | undefined;
  download?:
    | {
        onClick: () => void;
        disabled?: boolean | undefined;
        title?: string | undefined;
        ariaLabel?: string | undefined;
        menuLabel?: string | undefined;
      }
    | undefined;
  events?:
    | {
        enabled: boolean;
        onToggle: () => void;
        label?: string | undefined;
      }
    | undefined;
  previous?:
    | {
        enabled: boolean;
        onToggle: () => void;
        label?: string | undefined;
        title?: string | undefined;
      }
    | undefined;
  warnings?: string[] | undefined;
  endedError?: { title: string; description: string } | null | undefined;
  clearedCount?: number | undefined;
  onUnclear?: (() => void) | undefined;
  summary: ReactNode;
  hint?: ReactNode;
  emptyText?: string | undefined;
  emptySources?: ReactNode;
}

export function LogsPanel({
  sources,
  rows,
  counts,
  searchInputProps,
  searchPlaceholder,
  highlight,
  level,
  setLevel,
  tail,
  setTail,
  tailOptions,
  tailWidth = 150,
  searchWidth = 368,
  stamps,
  zone,
  wrap,
  pretty,
  hasJson,
  prettyMode = "always",
  onUpdateLogs,
  follow,
  setFollow,
  view,
  setView,
  showViewToggle,
  showSourceFilter,
  sourceFilterNode,
  showSourceTag,
  sourceNoun,
  sourceNounLower = sourceNoun.toLowerCase(),
  hiddenSources,
  setHiddenSources,
  canClear = true,
  onClear,
  actionsInMenu = false,
  download,
  events,
  previous,
  warnings = NO_WARNINGS,
  endedError,
  clearedCount = 0,
  onUnclear,
  summary,
  hint,
  emptyText = "No log lines match the current filter.",
  emptySources,
}: LogsPanelProps) {
  const [anchor, setAnchor] = useState<string | null>(null);
  const listRef = useRef<VirtuosoHandle>(null);
  const paneRef = useRef<HTMLDivElement>(null);
  const splitRefs = useRef(new Map<string, VirtuosoHandle | null>());
  const sourceMap = useMemo(() => new Map(sources.map((src) => [src.id, src])), [sources]);
  const shownSources = useMemo(
    () => sources.filter((src) => !hiddenSources.includes(src.id)),
    [sources, hiddenSources],
  );
  const rowsBySource = useMemo(() => {
    const map = new Map<string, LogLine[]>();
    for (const line of rows) {
      const list = map.get(line.sourceId);
      if (list) list.push(line);
      else map.set(line.sourceId, [line]);
    }
    return map;
  }, [rows]);
  const filterVisible = showSourceFilter ?? sources.length > 1;
  const viewToggleVisible = showViewToggle ?? sources.length > 1;
  const tagVisible = showSourceTag ?? sources.length > 1;
  const hasSecondToolbar = events != null || previous != null;
  const resolvedPlaceholder =
    searchPlaceholder ?? (sources.length > 1 ? `Search all ${sourceNounLower}` : "Search in logs");
  const resolvedPrettyMode = prettyMode ?? "always";

  useEffect(() => {
    if (!follow) return;
    if (view === "split") {
      for (const handle of splitRefs.current.values()) handle?.scrollToIndex({ index: "LAST" });
    } else listRef.current?.scrollToIndex({ index: "LAST" });
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- `rows` intentionally triggers auto-scroll on new lines
  }, [rows, follow, view]);

  const soloSource = (id: string) => {
    const others = sources.filter((src) => src.id !== id).map((src) => src.id);
    const alreadySolo = hiddenSources.length === others.length && !hiddenSources.includes(id);
    setHiddenSources(alreadySolo ? [] : others);
  };

  return (
    <>
      <LogsPanelToolbar
        searchInputProps={searchInputProps}
        searchPlaceholder={resolvedPlaceholder}
        tail={tail}
        setTail={setTail}
        tailOptions={tailOptions}
        tailWidth={tailWidth}
        searchWidth={searchWidth}
        level={level}
        setLevel={setLevel}
        counts={counts}
        stamps={stamps}
        zone={zone}
        wrap={wrap}
        pretty={pretty}
        hasJson={hasJson}
        prettyMode={resolvedPrettyMode}
        onUpdateLogs={onUpdateLogs}
        follow={follow}
        setFollow={setFollow}
        canClear={canClear}
        onClear={onClear}
        actionsInMenu={actionsInMenu}
        download={download}
        filterVisible={filterVisible}
        sourceFilterNode={sourceFilterNode}
        viewToggleVisible={viewToggleVisible}
        hasSecondToolbar={hasSecondToolbar}
        sources={sources}
        hiddenSources={hiddenSources}
        setHiddenSources={setHiddenSources}
        sourceNoun={sourceNoun}
        events={events}
        previous={previous}
        view={view}
        setView={setView}
      />

      {warnings.length > 0 ? (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          title="Some log targets failed"
          description={
            <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              {warnings.map((warning, index) => (
                <span key={`${warning}-${index}`}>{warning}</span>
              ))}
            </div>
          }
        />
      ) : null}

      {endedError ? (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          title={endedError.title}
          description={endedError.description}
        />
      ) : null}

      {clearedCount > 0 && onUnclear ? (
        <div className="dim lg-hidden">
          {clearedCount} earlier line{clearedCount === 1 ? "" : "s"} hidden by Clear -{" "}
          <button type="button" className="link-btn" onClick={onUnclear}>
            Show
          </button>
        </div>
      ) : null}

      <div ref={paneRef}>
        {view === "merged" ? (
          <div className={`g-log g-log-virt panel${wrap ? "" : " nowrap"}`} role="log" aria-live="off">
            {rows.length === 0 ? (
              <span className="dim" style={{ padding: "0 12px" }}>
                {emptyText}
              </span>
            ) : (
              <Virtuoso
                ref={listRef}
                className="lg-list"
                data={rows}
                computeItemKey={(_, line) => line.seq}
                initialTopMostItemIndex={rows.length - 1}
                followOutput={follow ? "auto" : false}
                atBottomStateChange={(atBottom) => {
                  if (!atBottom && follow) setFollow(false);
                }}
                itemContent={(_, line) => (
                  <LogRow
                    line={line}
                    withTag={tagVisible}
                    sources={sourceMap}
                    opts={{
                      zone,
                      pretty,
                      anchor,
                      highlight,
                      onToggleAnchor: (ts) => setAnchor((prev) => (prev === ts ? null : ts)),
                      onSolo: soloSource,
                    }}
                  />
                )}
              />
            )}
          </div>
        ) : shownSources.length === 0 ? (
          <div className={`g-log panel${wrap ? "" : " nowrap"}`}>
            <span className="dim" style={{ padding: "0 12px" }}>
              {emptyText}
            </span>
          </div>
        ) : (
          <div className="g-split">
            {shownSources.map((src) => {
              const mine = rowsBySource.get(src.id) ?? [];
              return (
                <div key={src.id} className="g-col panel">
                  <div className="g-col-h" style={{ borderTop: `2px solid ${src.color}` }}>
                    {src.kind ? (
                      <span
                        className={
                          src.kind === "k8s" ? "g-kind-badge g-kind-k8s" : "g-kind-badge g-kind-docker"
                        }
                        aria-hidden="true"
                      >
                        {src.kind === "k8s" ? "K" : "D"}
                      </span>
                    ) : null}
                    {src.state ? (
                      <StateDot
                        state={src.state}
                        {...(src.stateColor ? { color: src.stateColor } : {})}
                        size={6}
                      />
                    ) : null}
                    <span
                      style={{ color: "var(--paper)", overflow: "hidden", textOverflow: "ellipsis" }}
                      title={src.label}
                    >
                      {src.label}
                    </span>
                    {src.secondary && !src.label.endsWith(`/${src.secondary}`) ? (
                      <span className="mono dim">{src.secondary}</span>
                    ) : null}
                    <span style={{ flex: 1 }} />
                    <span className="mono dim">{mine.length}</span>
                  </div>
                  <div className={`g-log g-log-virt${wrap ? "" : " nowrap"}`} data-pane="1">
                    {mine.length ? (
                      <Virtuoso
                        ref={(handle) => {
                          if (handle) splitRefs.current.set(src.id, handle);
                          else splitRefs.current.delete(src.id);
                        }}
                        className="lg-list"
                        data={mine}
                        computeItemKey={(_, line) => line.seq}
                        initialTopMostItemIndex={mine.length - 1}
                        followOutput={follow ? "auto" : false}
                        atBottomStateChange={(atBottom) => {
                          if (!atBottom && follow) setFollow(false);
                        }}
                        itemContent={(_, line) => (
                          <LogRow
                            line={line}
                            withTag={false}
                            sources={sourceMap}
                            opts={{
                              zone,
                              pretty,
                              anchor,
                              highlight,
                              onToggleAnchor: (ts) => setAnchor((prev) => (prev === ts ? null : ts)),
                              onSolo: soloSource,
                            }}
                          />
                        )}
                      />
                    ) : (
                      <span className="dim" style={{ padding: "0 12px" }}>
                        No matching lines.
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="toolbar" style={{ marginTop: 10 }}>
        <span className="dim" style={{ fontSize: 12 }}>
          {summary}
        </span>
        <span className="spacer" />
        {anchor ? (
          <AnchorNotice anchor={anchor} zone={zone} onClear={() => setAnchor(null)} />
        ) : hint ? (
          <span className="dim" style={{ fontSize: 12 }}>
            {hint}
          </span>
        ) : null}
      </div>

      {emptySources}
    </>
  );
}

function LogsPanelToolbar({
  searchInputProps,
  searchPlaceholder,
  tail,
  setTail,
  tailOptions,
  tailWidth,
  searchWidth,
  level,
  setLevel,
  counts,
  stamps,
  zone,
  wrap,
  pretty,
  hasJson,
  prettyMode,
  onUpdateLogs,
  follow,
  setFollow,
  canClear,
  onClear,
  actionsInMenu,
  download,
  filterVisible,
  viewToggleVisible,
  hasSecondToolbar,
  sources,
  hiddenSources,
  setHiddenSources,
  sourceNoun,
  sourceFilterNode,
  events,
  previous,
  view,
  setView,
}: {
  searchInputProps: ComponentProps<typeof SearchInput>;
  searchPlaceholder: string;
  tail: string;
  setTail: (value: string) => void;
  tailOptions: { value: string; label: string }[];
  tailWidth: number;
  searchWidth: number;
  level: LogLevelFilter;
  setLevel: (value: LogLevelFilter) => void;
  counts: Record<Level, number>;
  stamps: Stamps;
  zone: string | null;
  wrap: boolean;
  pretty: boolean;
  hasJson: boolean;
  prettyMode: PrettyMenuMode;
  onUpdateLogs: ComponentProps<typeof LogDisplayMenu>["onUpdate"];
  follow: boolean;
  setFollow: (value: boolean) => void;
  canClear: boolean;
  onClear: () => void;
  actionsInMenu: boolean;
  download: LogsPanelProps["download"];
  filterVisible: boolean;
  sourceFilterNode?: ReactNode | undefined;
  viewToggleVisible: boolean;
  hasSecondToolbar: boolean;
  sources: LogSource[];
  hiddenSources: string[];
  setHiddenSources: (ids: string[]) => void;
  sourceNoun: string;
  events: LogsPanelProps["events"];
  previous: LogsPanelProps["previous"];
  view: LogViewMode;
  setView: (value: LogViewMode) => void;
}) {
  const countsForSelect: LevelCounts = {
    info: counts.info,
    warn: counts.warn,
    error: counts.error,
  };
  return (
    <>
      <div className="toolbar" style={{ marginBottom: 10 }}>
        <SearchInput
          {...searchInputProps}
          placeholder={searchPlaceholder}
          prefix={<SearchOutlined style={{ color: "var(--smoke)" }} />}
          style={{ width: searchWidth }}
        />
        <LogLevelSelect value={level} onChange={setLevel} counts={countsForSelect} />
        {sourceFilterNode ??
          (filterVisible ? (
            <SourceFilter
              sources={sources}
              hidden={hiddenSources}
              setHidden={setHiddenSources}
              noun={sourceNoun}
            />
          ) : null)}
        <Select value={tail} onChange={setTail} style={{ width: tailWidth }} options={tailOptions} />
        <span className="spacer" />
        <LogDisplayMenu
          stamps={stamps}
          zone={zone}
          wrap={wrap}
          pretty={pretty}
          hasJson={hasJson}
          prettyMode={prettyMode}
          view={view}
          showViewToggle={viewToggleVisible}
          onViewChange={setView}
          onUpdate={onUpdateLogs}
        />
        <FollowButton follow={follow} onToggle={() => setFollow(!follow)} />
        {actionsInMenu ? (
          <Dropdown
            trigger={["click"]}
            placement="bottomRight"
            menu={{
              items: [
                { key: "clear", label: "Clear logs", icon: <ClearOutlined />, disabled: !canClear },
                ...(download
                  ? [
                      {
                        key: "download",
                        label: download.menuLabel ?? "Download logs",
                        icon: <DownloadOutlined />,
                        disabled: download.disabled ?? false,
                      },
                    ]
                  : []),
              ],
              onClick: ({ key }) => {
                if (key === "clear") onClear();
                else if (key === "download") download?.onClick();
              },
            }}
          >
            <Tooltip title="More actions">
              <Button aria-label="More actions" icon={<MoreOutlined />} />
            </Tooltip>
          </Dropdown>
        ) : (
          <>
            <Tooltip title="Clear - hides current lines from this view">
              <Button aria-label="Clear" icon={<ClearOutlined />} onClick={onClear} disabled={!canClear} />
            </Tooltip>
            {download ? (
              <Tooltip title={download.title ?? "Save logs to file"}>
                <Button
                  icon={<DownloadOutlined />}
                  aria-label={download.ariaLabel ?? "Save logs"}
                  onClick={download.onClick}
                  disabled={download.disabled ?? false}
                />
              </Tooltip>
            ) : null}
          </>
        )}
      </div>

      {hasSecondToolbar ? (
        <div className="toolbar" style={{ marginBottom: 12, gap: 6 }}>
          {events ? (
            <button
              type="button"
              className={`g-chip${events.enabled ? "" : " off"}`}
              aria-pressed={events.enabled}
              onClick={events.onToggle}
            >
              {events.label ?? "Lifecycle events"}
            </button>
          ) : null}
          {previous ? (
            <Tooltip title={previous.title ?? ""}>
              <button
                type="button"
                className={`g-chip${previous.enabled ? "" : " off"}`}
                aria-pressed={previous.enabled}
                onClick={previous.onToggle}
              >
                {previous.label ?? "Previous container"}
              </button>
            </Tooltip>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
