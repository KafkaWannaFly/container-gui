import { Button, Select, Tooltip } from "antd";
import { VerticalAlignBottomOutlined } from "../icons";
import { formatTimestamp } from "./logParse";

export interface LevelCounts {
  info: number;
  warn: number;
  error: number;
}

export function LogLevelSelect<T extends string>({
  value,
  onChange,
  counts,
}: {
  value: T;
  onChange: (value: T) => void;
  counts: LevelCounts;
}) {
  return (
    <Select<T>
      value={value}
      onChange={onChange}
      style={{ width: 136 }}
      options={[
        { value: "all", label: "All levels" },
        { value: "info", label: `Info (${counts.info})` },
        { value: "warn", label: `Warn (${counts.warn})` },
        { value: "error", label: `Error (${counts.error})` },
      ]}
    />
  );
}

export function FollowButton({ follow, onToggle }: { follow: boolean; onToggle: () => void }) {
  return (
    <Tooltip
      title={
        follow
          ? "Following: the view stays on the newest line as output arrives. Click or scroll up to pause."
          : "Paused: click to jump to the newest line and keep up with new output."
      }
    >
      <Button icon={<VerticalAlignBottomOutlined />} type={follow ? "primary" : "default"} onClick={onToggle}>
        Follow
      </Button>
    </Tooltip>
  );
}

export function AnchorNotice({
  anchor,
  zone,
  onClear,
}: {
  anchor: string;
  zone: string | null;
  onClear: () => void;
}) {
  return (
    <span style={{ fontSize: 12, color: "var(--teal)" }}>
      Highlighting ±2s around {formatTimestamp(anchor, zone ?? "UTC")}
      <button type="button" className="link-btn" style={{ marginLeft: 8 }} onClick={onClear}>
        clear
      </button>
    </span>
  );
}
