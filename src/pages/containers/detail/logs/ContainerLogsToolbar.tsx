import { Button, Select, Tooltip } from "antd";
import type { ComponentProps } from "react";
import { ClearOutlined, DownloadOutlined, SearchOutlined } from "../../../../components/icons";
import { FollowButton, type LevelCounts, LogDisplayMenu, LogLevelSelect } from "../../../../components/logs";
import type { Level, Stamps } from "../../../../components/logs/logParse";
import { SearchInput } from "../../../../components/ui";

export type ContainerLevelFilter = "all" | Level;

export function ContainerLogsToolbar({
  searchInputProps,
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
  onDownload,
}: {
  searchInputProps: ComponentProps<typeof SearchInput>;
  level: ContainerLevelFilter;
  setLevel: (value: ContainerLevelFilter) => void;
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
  onDownload: () => void;
}) {
  return (
    <div className="toolbar" style={{ marginBottom: 12 }}>
      <SearchInput
        {...searchInputProps}
        placeholder="Search in logs"
        prefix={<SearchOutlined style={{ color: "var(--ash)" }} />}
        style={{ width: 300 }}
      />
      <Tooltip title="Levels are inferred from the text; Docker does not record them.">
        <LogLevelSelect value={level} onChange={setLevel} counts={counts} />
      </Tooltip>
      <Select
        value={tail}
        onChange={setTail}
        style={{ width: 116 }}
        options={[
          { value: "100", label: "Last 100" },
          { value: "500", label: "Last 500" },
          { value: "5000", label: "Last 5000" },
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
        prettyMode="always"
        onUpdate={onUpdateLogs}
      />
      <FollowButton follow={follow} onToggle={onToggleFollow} />
      <Tooltip title="Clear — hides the current lines from this view. Container logs are not deleted.">
        <Button aria-label="Clear" icon={<ClearOutlined />} onClick={onClear} disabled={!canClear} />
      </Tooltip>
      <Tooltip title="Save the full log (all lines, both streams).">
        <Button aria-label="Download" icon={<DownloadOutlined />} onClick={onDownload} />
      </Tooltip>
    </div>
  );
}
