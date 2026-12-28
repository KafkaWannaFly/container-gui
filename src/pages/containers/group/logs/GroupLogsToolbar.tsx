import { Button, Segmented, Select, Tooltip } from "antd";
import type { ComponentProps } from "react";
import { ClearOutlined, SearchOutlined } from "../../../../components/icons";
import { FollowButton, type LevelCounts, LogDisplayMenu, LogLevelSelect } from "../../../../components/logs";
import type { Stamps } from "../../../../components/logs/logParse";
import { SearchInput } from "../../../../components/ui";
import { useSvcColor } from "../../../../hooks/useSvcColor";
import type { ContainerSummary } from "../../../../types/docker";
import { ContainerFilter } from "../components";

export function GroupLogsToolbar({
  searchInputProps,
  level,
  setLevel,
  counts,
  tail,
  setTail,
  stamps,
  zone,
  wrap,
  onUpdateLogs,
  follow,
  onToggleFollow,
  onClear,
  containers,
  hidden,
  setHidden,
  nameOf,
  events,
  onToggleEvents,
  view,
  setView,
}: {
  searchInputProps: ComponentProps<typeof SearchInput>;
  level: string;
  setLevel: (value: string) => void;
  counts: LevelCounts;
  tail: string;
  setTail: (value: string) => void;
  stamps: Stamps;
  zone: string | null;
  wrap: boolean;
  onUpdateLogs: (patch: { stamps?: Stamps; wrap?: boolean; pretty?: boolean }) => void;
  follow: boolean;
  onToggleFollow: () => void;
  onClear: () => void;
  containers: ContainerSummary[];
  hidden: string[];
  setHidden: (ids: string[]) => void;
  nameOf: Map<string, string>;
  events: boolean;
  onToggleEvents: () => void;
  view: string;
  setView: (value: string) => void;
}) {
  const svcColor = useSvcColor();
  return (
    <>
      <div className="toolbar" style={{ marginBottom: 10 }}>
        <SearchInput
          {...searchInputProps}
          placeholder="Search all containers"
          prefix={<SearchOutlined style={{ color: "var(--smoke)" }} />}
          style={{ width: 310 }}
        />
        <LogLevelSelect value={level} onChange={setLevel} counts={counts} />
        <Select
          value={tail}
          onChange={setTail}
          style={{ width: 150 }}
          options={[
            { value: "100", label: "Last 100 / ctr" },
            { value: "500", label: "Last 500 / ctr" },
            { value: "since", label: "Since last up" },
            { value: "all", label: "All lines" },
          ]}
        />
        <span className="spacer" />
        <LogDisplayMenu stamps={stamps} zone={zone} wrap={wrap} onUpdate={onUpdateLogs} />
        <FollowButton follow={follow} onToggle={onToggleFollow} />
        <Tooltip title="Clear">
          <Button icon={<ClearOutlined />} aria-label="Clear" onClick={onClear} />
        </Tooltip>
      </div>

      <div className="toolbar" style={{ marginBottom: 12, gap: 6 }}>
        <ContainerFilter
          containers={containers}
          hidden={hidden}
          setHidden={setHidden}
          nameOf={(ctr) => nameOf.get(ctr.id) ?? ""}
          colorOf={(ctr) => svcColor(ctr.composeService ?? "")}
        />
        <button
          type="button"
          className={`g-chip${events ? "" : " off"}`}
          onClick={onToggleEvents}
          aria-pressed={events}
        >
          Lifecycle events
        </button>
        <span className="spacer" />
        <Segmented
          value={view}
          onChange={(value) => setView(value)}
          options={[
            { label: "Merged", value: "merged" },
            { label: "Side by side", value: "split" },
          ]}
        />
      </div>
    </>
  );
}
