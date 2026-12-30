import { useQuery, useQueryClient } from "@tanstack/react-query";
import { App, Empty, Table } from "antd";
import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAnimatedTree } from "../../components/AnimatedTree";
import { MetricCard, useColumnMaxChars, useRowContextMenu, useSearch } from "../../components/ui";
import { queryKeys } from "../../lib/queryClient";
import { getSystemInfo, listContainers } from "../../services/tauriApi";
import { formatBytes } from "../../types/docker";
import { createContainerColumns } from "./list/columns";
import { ContainerToolbar } from "./list/ContainerToolbar";
import { buildContainerTree, type Row } from "./list/model";
import { createRowMenuGroups, useContainerPageCommands } from "./list/rowMenus";
import { useContainerActions } from "./list/useContainerActions";
import { useContainerStats } from "./list/useContainerStats";

export default function ContainerListPage() {
  const { modal } = App.useApp();
  const queryClient = useQueryClient();
  const search = useSearch();
  const [state, setState] = useState("all");
  const navigate = useNavigate();
  const [expanded, setExpanded] = useState<React.Key[]>([]);
  const seenGroups = useRef<Set<string>>(new Set());

  const { data, isLoading } = useQuery({
    queryKey: queryKeys.containers(true),
    queryFn: () => listContainers(true),
  });

  const { statsById, totals, haveTotals } = useContainerStats(data);
  const actions = useContainerActions(data);

  const system = useQuery({
    queryKey: queryKeys.system(),
    queryFn: getSystemInfo,
    refetchInterval: 15_000,
  });

  const rows = useMemo(() => {
    const list = data ?? [];
    return list.filter((c) => {
      const name = c.names[0] ?? "";
      const matchesSearch = search.matchAny(name, c.image);
      const matchesState = state === "all" || c.state === state;
      return matchesSearch && matchesState;
    });
  }, [data, search, state]);

  const tree = useMemo<Row[]>(() => buildContainerTree(rows), [rows]);

  // Expand newly discovered groups, keep the user's collapse choices.
  // `seenGroups` changes outside the updater: StrictMode runs updaters twice.
  useEffect(() => {
    const keys = tree.flatMap((row) => (row.kind === "group" ? [row.key] : []));
    const added = keys.filter((key) => !seenGroups.current.has(key));
    for (const key of added) seenGroups.current.add(key);
    setExpanded((prev) => [...prev.filter((key) => keys.includes(String(key))), ...added]);
  }, [tree]);

  const treeTable = useAnimatedTree({
    data: tree,
    expanded,
    setExpanded,
    isGroup: (row) => row.kind === "group",
  });

  useContainerPageCommands({
    modal,
    selectedIds: actions.selectedIds,
    eligibleIds: actions.eligibleIds,
    runBatch: actions.runBatch,
    onRefresh: () => void queryClient.invalidateQueries({ queryKey: queryKeys.containersPrefix() }),
    allExpanded: treeTable.allExpanded,
    hasGroups: treeTable.hasGroups,
    onToggleAll: treeTable.toggleAll,
  });

  const rowMenuGroups = createRowMenuGroups({
    modal,
    navigate,
    runAction: actions.runAction,
    runGroupBatch: actions.runGroupBatch,
  });
  const rowContext = useRowContextMenu(rowMenuGroups);
  const nameCol = useColumnMaxChars();
  const columns = createContainerColumns({
    nameCol,
    pending: actions.pending,
    statsById,
    rowMenuGroups,
    runAction: actions.runAction,
    runGroupBatch: actions.runGroupBatch,
  });

  const runningCount = (data ?? []).filter((c) => c.state === "running").length;

  return (
    <div className="page">
      <div className="metrics">
        <MetricCard label="Running" value={runningCount} suffix={`of ${data?.length ?? 0}`} />
        <MetricCard
          label="Memory"
          value={haveTotals ? (totals.memory > 0 ? formatBytes(totals.memory, 2) : "0 B") : "—"}
          suffix={`/ ${system.data ? formatBytes(system.data.memoryTotal, 2) : "—"}`}
        />
        <MetricCard
          label="CPU"
          value={haveTotals ? (totals.cpu / 100).toFixed(2) : "—"}
          suffix={`/ ${system.data?.cpus ?? "—"} cpu`}
        />
      </div>

      <div className="card">
        <ContainerToolbar
          searchInputProps={search.inputProps}
          state={state}
          onStateChange={setState}
          allExpanded={treeTable.allExpanded}
          hasGroups={treeTable.hasGroups}
          onToggleAll={treeTable.toggleAll}
          selectedCount={actions.selectedIds.length}
          eligibleCount={(action) => actions.eligibleIds(action).length}
          onRefresh={() => void queryClient.invalidateQueries({ queryKey: queryKeys.containersPrefix() })}
          onBatch={actions.runBatch}
        />

        <Table<Row>
          size="small"
          rowKey="key"
          loading={isLoading}
          rowSelection={{
            selectedRowKeys: actions.selected,
            onChange: (keys) => actions.setSelected([...keys]),
            checkStrictly: false,
          }}
          expandable={treeTable.expandable}
          components={treeTable.components}
          onRow={(row) => ({ ...treeTable.onRow(row), ...rowContext.onRow(row) })}
          columns={columns}
          dataSource={tree}
          scroll={{ x: "max-content" }}
          pagination={{ pageSize: 12, showSizeChanger: false }}
          locale={{ emptyText: <Empty description="No containers" /> }}
        />
        {rowContext.contextMenu}
      </div>
    </div>
  );
}
