import { Button, Popconfirm, Select, Tooltip } from "antd";
import type { ComponentProps } from "react";
import {
  ClearOutlined,
  CloudDownloadOutlined,
  DeleteOutlined,
  ExpandAltOutlined,
  ShrinkOutlined,
} from "../../../components/icons";
import { Pill, SearchInput } from "../../../components/ui";

interface ImageListToolbarProps {
  searchInputProps: ComponentProps<typeof SearchInput>;
  usage: string;
  onUsageChange: (value: string) => void;
  allExpanded: boolean;
  hasGroups: boolean;
  onToggleAll: () => void;
  selectedCount: number;
  unusedCount: number;
  pruning: boolean;
  onDeleteSelected: () => void;
  onPrune: () => void;
  onPullOpen: () => void;
}

export default function ImageListToolbar({
  searchInputProps,
  usage,
  onUsageChange,
  allExpanded,
  hasGroups,
  onToggleAll,
  selectedCount,
  unusedCount,
  pruning,
  onDeleteSelected,
  onPrune,
  onPullOpen,
}: ImageListToolbarProps) {
  return (
    <div className="toolbar" style={{ marginBottom: 16 }}>
      <SearchInput {...searchInputProps} placeholder="Search repository or tag" style={{ width: 320 }} />
      <Select
        value={usage}
        onChange={onUsageChange}
        style={{ width: 150 }}
        options={[
          { label: "All", value: "all" },
          { label: "In use", value: "in-use" },
          { label: "Not in use", value: "unused" },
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
      {selectedCount > 0 ? (
        <span className="dim" style={{ fontSize: 12 }}>
          {selectedCount} selected
        </span>
      ) : null}
      <Popconfirm
        title={`Delete ${selectedCount} image(s)?`}
        okText="Delete"
        okType="danger"
        onConfirm={onDeleteSelected}
        disabled={!selectedCount}
      >
        <Button danger icon={<DeleteOutlined />} disabled={!selectedCount}>
          Delete
        </Button>
      </Popconfirm>
      <Popconfirm
        title={`Prune ${unusedCount} unused image(s)?`}
        okText="Prune"
        okType="danger"
        onConfirm={onPrune}
        disabled={!unusedCount || pruning}
      >
        <Button icon={<ClearOutlined />} disabled={!unusedCount || pruning}>
          Prune unused
          {unusedCount ? (
            <span style={{ marginLeft: 6 }}>
              <Pill>{unusedCount}</Pill>
            </span>
          ) : null}
        </Button>
      </Popconfirm>
      <Button type="primary" icon={<CloudDownloadOutlined />} onClick={onPullOpen}>
        Pull image
      </Button>
    </div>
  );
}
