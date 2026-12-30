import { useQuery } from "@tanstack/react-query";
import { App, Empty, Table } from "antd";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAnimatedTree } from "../../components/AnimatedTree";
import { MetricCard, useColumnMaxChars, useRowContextMenu, useSearch } from "../../components/ui";
import { queryKeys } from "../../lib/queryClient";
import { listContainers, listImages } from "../../services/tauriApi";
import { formatBytes } from "../../types/docker";
import LayerHistoryModal from "./components/LayerHistoryModal";
import PullImageModal from "./components/PullImageModal";
import TagImageModal from "./components/TagImageModal";
import { buildImageColumns, buildImageRowMenuGroups } from "./list/imageColumns";
import ImageListToolbar from "./list/ImageListToolbar";
import {
  buildGroups,
  computeUsageByImage,
  filterImageGroups,
  flattenRows,
  type Row,
} from "./list/imageListUtils";
import { useImageListActions } from "./list/useImageListActions";

export default function ImageListPage() {
  const { modal } = App.useApp();
  const navigate = useNavigate();
  const search = useSearch();
  const [usage, setUsage] = useState("all");
  const [selected, setSelected] = useState<React.Key[]>([]);
  const [expanded, setExpanded] = useState<React.Key[]>([]);
  const seenGroups = useRef<Set<string>>(new Set());
  const [pullOpen, setPullOpen] = useState(false);
  const [historyRef, setHistoryRef] = useState<string | null>(null);
  const [tagTarget, setTagTarget] = useState<Row | null>(null);

  const { data, isLoading } = useQuery({ queryKey: queryKeys.images(), queryFn: listImages });
  const containers = useQuery({
    queryKey: queryKeys.containers(true),
    queryFn: () => listContainers(true),
  });

  const images = useMemo(() => data ?? [], [data]);
  const usageByImage = useMemo(
    () => computeUsageByImage(containers.data ?? [], images),
    [containers.data, images],
  );
  const groups = useMemo(() => buildGroups(images), [images]);
  const filtered = useMemo(
    () => filterImageGroups(groups, usage, usageByImage, search.active, search.match),
    [groups, search, usage, usageByImage],
  );

  // Expand newly discovered groups, keep the user's collapse choices.
  // `seenGroups` changes outside the updater: StrictMode runs updaters twice.
  useEffect(() => {
    const keys = groups.filter((r) => r.isGroup).map((r) => r.key);
    const added = keys.filter((key) => !seenGroups.current.has(key));
    for (const key of added) seenGroups.current.add(key);
    setExpanded((prev) => [...prev.filter((key) => keys.includes(String(key))), ...added]);
  }, [groups]);

  const treeTable = useAnimatedTree({
    data: filtered,
    expanded,
    setExpanded,
    isGroup: (row) => row.isGroup,
  });

  const leaves = flattenRows(groups);
  const inUse = images.filter((i) => usageByImage.has(i.id)).length;
  const totalBytes = images.reduce((sum, i) => sum + i.size, 0);
  const unused = images.filter((i) => !usageByImage.has(i.id));
  const selectedRows = leaves.filter((r) => selected.includes(r.key));

  const { pending, pruning, removeRef, deleteSelected, runPrune } = useImageListActions({
    leaves,
    unused,
    selectedRows,
    usageByImage,
    setSelected,
    onPullOpen: () => setPullOpen(true),
    allExpanded: treeTable.allExpanded,
    hasGroups: treeTable.hasGroups,
    onToggleAll: treeTable.toggleAll,
  });

  const rowMenuGroups = (row: Row) =>
    buildImageRowMenuGroups(row, {
      pending,
      modal,
      onInspect: (id) => void navigate(`/images/${encodeURIComponent(id)}`),
      onHistory: setHistoryRef,
      onTag: setTagTarget,
      onRemoveRef: removeRef,
    });
  const rowContext = useRowContextMenu(rowMenuGroups);
  const nameCol = useColumnMaxChars();
  const columns = buildImageColumns({ nameCol, pending, usageByImage, rowMenuGroups });

  return (
    <div className="page">
      <div className="metrics">
        <MetricCard label="Images in use" value={inUse} suffix={`of ${images.length}`} />
        <MetricCard label="Total size" value={formatBytes(totalBytes)} />
      </div>

      <div className="card">
        <ImageListToolbar
          searchInputProps={search.inputProps}
          usage={usage}
          onUsageChange={setUsage}
          allExpanded={treeTable.allExpanded}
          hasGroups={treeTable.hasGroups}
          onToggleAll={treeTable.toggleAll}
          selectedCount={selected.length}
          unusedCount={unused.length}
          pruning={pruning}
          onDeleteSelected={deleteSelected}
          onPrune={runPrune}
          onPullOpen={() => setPullOpen(true)}
        />

        <Table
          size="small"
          rowKey="key"
          loading={isLoading}
          columns={columns}
          dataSource={filtered}
          scroll={{ x: "max-content" }}
          pagination={{ pageSize: 10, showSizeChanger: false }}
          expandable={treeTable.expandable}
          components={treeTable.components}
          onRow={(row) => ({ ...treeTable.onRow(row), ...rowContext.onRow(row) })}
          rowSelection={{
            selectedRowKeys: selected,
            onChange: setSelected,
            checkStrictly: false,
          }}
          locale={{ emptyText: <Empty description="No images" /> }}
        />
        {rowContext.contextMenu}
      </div>

      <PullImageModal open={pullOpen} onClose={() => setPullOpen(false)} />
      <LayerHistoryModal reference={historyRef} onClose={() => setHistoryRef(null)} />
      <TagImageModal image={tagTarget} onClose={() => setTagTarget(null)} />
    </div>
  );
}
