import { Button, Popconfirm, Select, Tooltip } from "antd";
import {
  DeleteOutlined,
  ExpandAltOutlined,
  MinusCircleOutlined,
  PauseCircleOutlined,
  PlayCircleOutlined,
  ReloadOutlined,
  ShrinkOutlined,
  SyncOutlined,
} from "../../../components/icons";
import { SearchInput, type useSearch } from "../../../components/ui";
import type { ActionKind } from "./model";

export function ContainerToolbar({
  searchInputProps,
  state,
  onStateChange,
  allExpanded,
  hasGroups,
  onToggleAll,
  selectedCount,
  eligibleCount,
  onRefresh,
  onBatch,
}: {
  searchInputProps: ReturnType<typeof useSearch>["inputProps"];
  state: string;
  onStateChange: (value: string) => void;
  allExpanded: boolean;
  hasGroups: boolean;
  onToggleAll: () => void;
  selectedCount: number;
  eligibleCount: (action: ActionKind) => number;
  onRefresh: () => void;
  onBatch: (action: ActionKind) => void;
}) {
  return (
    <div className="toolbar" style={{ marginBottom: 16 }}>
      <SearchInput {...searchInputProps} placeholder="Search containers" style={{ width: 300 }} />
      <Select
        value={state}
        onChange={onStateChange}
        style={{ width: 150 }}
        options={[
          { label: "All statuses", value: "all" },
          { label: "Running", value: "running" },
          { label: "Paused", value: "paused" },
          { label: "Exited", value: "exited" },
        ]}
      />
      <Tooltip title={allExpanded ? "Collapse all" : "Expand all"}>
        <Button
          icon={allExpanded ? <ShrinkOutlined /> : <ExpandAltOutlined />}
          disabled={!hasGroups}
          onClick={onToggleAll}
        />
      </Tooltip>
      <span className="spacer" />
      <span
        className="dim"
        style={{
          fontSize: 12,
          minWidth: 76,
          textAlign: "right",
          visibility: selectedCount > 0 ? "visible" : "hidden",
        }}
      >
        {selectedCount} selected
      </span>
      <div style={{ display: "flex", gap: 8 }}>
        <Tooltip title="Refresh">
          <Button icon={<SyncOutlined />} onClick={onRefresh} />
        </Tooltip>
        <Tooltip title="Start">
          <Button
            icon={<PlayCircleOutlined />}
            disabled={!eligibleCount("start")}
            onClick={() => onBatch("start")}
          />
        </Tooltip>
        <Tooltip title="Stop">
          <Button
            icon={<MinusCircleOutlined />}
            disabled={!eligibleCount("stop")}
            onClick={() => onBatch("stop")}
          />
        </Tooltip>
        <Tooltip title="Pause">
          <Button
            icon={<PauseCircleOutlined />}
            disabled={!eligibleCount("pause")}
            onClick={() => onBatch("pause")}
          />
        </Tooltip>
        <Tooltip title="Restart">
          <Button
            icon={<ReloadOutlined />}
            disabled={!eligibleCount("restart")}
            onClick={() => onBatch("restart")}
          />
        </Tooltip>
        <Popconfirm
          title={`Remove ${selectedCount} container(s)?`}
          okText="Remove"
          okType="danger"
          onConfirm={() => onBatch("remove")}
          disabled={!selectedCount}
        >
          <Tooltip title="Remove">
            <Button danger icon={<DeleteOutlined />} disabled={!selectedCount} />
          </Tooltip>
        </Popconfirm>
      </div>
    </div>
  );
}
