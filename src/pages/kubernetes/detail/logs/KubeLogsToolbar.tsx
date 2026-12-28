import { Alert, Button, Segmented, Select, Tooltip } from "antd";
import type { ComponentProps } from "react";
import { ClearOutlined, DownloadOutlined, SearchOutlined } from "../../../../components/icons";
import { FollowButton, type LevelCounts, LogDisplayMenu, LogLevelSelect } from "../../../../components/logs";
import type { Stamps } from "../../../../components/logs/logParse";
import { SearchInput } from "../../../../components/ui";
import type { LevelFilter, LogSource, ViewMode } from "./kubeLogModel";
import { SourceFilter } from "./SourceFilter";

export interface KubeLogsToolbarProps {
  searchInputProps: ComponentProps<typeof SearchInput>;
  sources: LogSource[];
  isPod: boolean;
  noun: string;
  nounLower: string;
  level: LevelFilter;
  setLevel: (value: LevelFilter) => void;
  counts: LevelCounts;
  tail: string;
  setTail: (value: string) => void;
  stamps: Stamps;
  zone: string | null;
  wrap: boolean;
  pretty: boolean;
  hasJson: boolean;
  onUpdateLogs: (patch: { stamps?: Stamps; wrap?: boolean; pretty?: boolean }) => void;
  follow: boolean;
  onToggleFollow: () => void;
  canClear: boolean;
  onClear: () => void;
  canSave: boolean;
  onSave: () => void;
  hiddenSources: string[];
  setHiddenSources: (keys: string[]) => void;
  previous: boolean;
  onTogglePrevious: () => void;
  view: ViewMode;
  setView: (value: ViewMode) => void;
  warnings: string[];
  endedError: string | null;
  clearedCount: number;
  onUnclear: () => void;
}

export function KubeLogsToolbar(props: KubeLogsToolbarProps) {
  const {
    searchInputProps,
    sources,
    isPod,
    noun,
    nounLower,
    level,
    setLevel,
    counts,
    tail,
    setTail,
    stamps,
    zone,
    wrap,
    pretty,
    hasJson,
    onUpdateLogs,
    follow,
    onToggleFollow,
    canClear,
    onClear,
    canSave,
    onSave,
    hiddenSources,
    setHiddenSources,
    previous,
    onTogglePrevious,
    view,
    setView,
    warnings,
    endedError,
    clearedCount,
    onUnclear,
  } = props;

  return (
    <>
      <div className="toolbar" style={{ marginBottom: 10 }}>
        <SearchInput
          {...searchInputProps}
          placeholder={sources.length > 1 ? `Search all ${nounLower}` : "Search in logs"}
          prefix={<SearchOutlined style={{ color: "var(--smoke)" }} />}
          style={{ width: 310 }}
        />
        <LogLevelSelect value={level} onChange={setLevel} counts={counts} />
        <Select
          value={tail}
          onChange={setTail}
          style={{ width: 150 }}
          options={[
            { value: "100", label: isPod ? "Last 100 / ctr" : "Last 100 / pod" },
            { value: "500", label: isPod ? "Last 500 / ctr" : "Last 500 / pod" },
            { value: "2000", label: isPod ? "Last 2000 / ctr" : "Last 2000 / pod" },
            { value: "all", label: "All lines" },
          ]}
        />
        <span className="spacer" />
        <LogDisplayMenu
          stamps={stamps}
          zone={zone}
          wrap={wrap}
          pretty={pretty}
          hasJson={hasJson}
          prettyMode="when-json"
          onUpdate={onUpdateLogs}
        />
        <FollowButton follow={follow} onToggle={onToggleFollow} />
        <Tooltip title="Clear — hides current lines from this view">
          <Button icon={<ClearOutlined />} aria-label="Clear" disabled={!canClear} onClick={onClear} />
        </Tooltip>
        <Tooltip title="Save visible logs to file">
          <Button icon={<DownloadOutlined />} aria-label="Save logs" disabled={!canSave} onClick={onSave} />
        </Tooltip>
      </div>

      {sources.length > 1 || isPod ? (
        <div className="toolbar" style={{ marginBottom: 12, gap: 6 }}>
          {sources.length > 1 ? (
            <SourceFilter sources={sources} hidden={hiddenSources} setHidden={setHiddenSources} noun={noun} />
          ) : null}
          {isPod ? (
            <Tooltip title="Read logs from the previously terminated container instance (--previous)">
              <button
                type="button"
                className={`g-chip${previous ? "" : " off"}`}
                aria-pressed={previous}
                onClick={onTogglePrevious}
              >
                Previous container
              </button>
            </Tooltip>
          ) : null}
          <span className="spacer" />
          {sources.length > 1 ? (
            <Segmented<ViewMode>
              value={view}
              onChange={(val) => setView(val)}
              options={[
                { label: "Merged", value: "merged" },
                { label: "Side by side", value: "split" },
              ]}
            />
          ) : null}
        </div>
      ) : null}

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
          title="Log stream interrupted"
          description={endedError}
        />
      ) : null}

      {clearedCount > 0 ? (
        <div className="dim lg-hidden">
          {clearedCount} earlier line{clearedCount === 1 ? "" : "s"} hidden by Clear ·{" "}
          <button type="button" className="link-btn" onClick={onUnclear}>
            Show
          </button>
        </div>
      ) : null}
    </>
  );
}
