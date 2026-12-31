import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMount } from "ahooks";
import {
  App,
  Button,
  Empty,
  type MenuProps,
  Popconfirm,
  Select,
  Spin,
  Table,
  type TableColumnsType,
  Tooltip,
} from "antd";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ClearOutlined, CopyOutlined, DeleteOutlined, SyncOutlined } from "../../components/icons";
import {
  MetricCard,
  Mono,
  Pill,
  RowActions,
  SearchInput,
  StateDot,
  useColumnMaxChars,
  useRowContextMenu,
  useSearch,
} from "../../components/ui";
import { usePageCommands } from "../../hooks/usePageCommands";
import { queryKeys } from "../../lib/queryClient";
import { listVolumes, pruneVolumes, refreshVolumeSizes, removeVolume } from "../../services/tauriApi";
import { formatBytes, middleEllipsis, type VolumeItem } from "../../types/docker";

function compareByName(a: VolumeItem, b: VolumeItem): number {
  return a.name.localeCompare(b.name);
}

function compareBySize(a: VolumeItem, b: VolumeItem): number {
  if (a.sizeBytes === null) return b.sizeBytes === null ? 0 : -1;
  if (b.sizeBytes === null) return 1;
  return a.sizeBytes - b.sizeBytes;
}

function compareByCreatedAt(a: VolumeItem, b: VolumeItem): number {
  const aTime = Date.parse(a.createdAt);
  const bTime = Date.parse(b.createdAt);
  return (Number.isNaN(aTime) ? 0 : aTime) - (Number.isNaN(bTime) ? 0 : bTime);
}

export default function VolumeListPage() {
  const { modal, message } = App.useApp();
  const queryClient = useQueryClient();
  const search = useSearch();
  const [usage, setUsage] = useState("all");
  const [selected, setSelected] = useState<React.Key[]>([]);
  const nameCol = useColumnMaxChars();
  const mountCol = useColumnMaxChars(28);

  const [pending, setPending] = useState<Set<string>>(new Set());

  const { data, isLoading } = useQuery({ queryKey: queryKeys.volumes(), queryFn: listVolumes });

  // Sizes come from the cache right away; each visit re-measures in the background.
  const refresh = useMutation({
    mutationFn: refreshVolumeSizes,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.volumes() }),
    onError: (err: Error) => message.error(err.message),
  });
  useMount(() => refresh.mutate());

  const removeMutation = useMutation({
    mutationFn: ({ name, force }: { name: string; force: boolean }) => removeVolume(name, force),
    onSuccess: async (_, { name }) => {
      // Drop the row right away so it doesn't linger until the refetch lands.
      queryClient.setQueryData<VolumeItem[]>(queryKeys.volumes(), (old) =>
        old?.filter((v) => v.name !== name),
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.system() });
      await queryClient.invalidateQueries({ queryKey: queryKeys.volumes() });
    },
    onError: (err: Error) => message.error(err.message),
  });

  const removeName = (name: string) => {
    setPending((prev) => new Set(prev).add(name));
    return removeMutation.mutateAsync({ name, force: false }).finally(() =>
      setPending((prev) => {
        const next = new Set(prev);
        next.delete(name);
        return next;
      }),
    );
  };

  const pruneMutation = useMutation<number, Error, Set<string>>({
    mutationFn: pruneVolumes,
    onSuccess: async (reclaimed, names) => {
      queryClient.setQueryData<VolumeItem[]>(queryKeys.volumes(), (old) =>
        old?.filter((v) => !names.has(v.name)),
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.system() });
      await queryClient.invalidateQueries({ queryKey: queryKeys.volumes() });
      message.success(`Reclaimed ${formatBytes(reclaimed)}`);
    },
    onError: (err: Error) => message.error(err.message),
  });

  const rows = useMemo(
    () =>
      (data ?? []).filter(
        (v) => search.match(v.name) && (usage === "all" || v.inUse === (usage === "in-use")),
      ),
    [data, search, usage],
  );
  const orphans = (data ?? []).filter((v) => !v.inUse);
  const reclaimable = orphans.reduce((sum, v) => sum + (v.sizeBytes ?? 0), 0);
  const unmeasured = orphans.filter((v) => v.sizeBytes === null).length;

  const deleteVolume = (row: VolumeItem) => {
    modal.confirm({
      title: "Delete volume?",
      centered: true,
      okText: "Delete",
      okType: "danger",
      content: (
        <span>
          Data in <Mono>{middleEllipsis(row.name, nameCol.maxChars(40))}</Mono> will be permanently lost.
        </span>
      ),
      onOk: () => {
        void removeName(row.name).catch(() => undefined);
      },
    });
  };

  const runPrune = () => {
    const names = new Set(orphans.map((o) => o.name));
    setPending((prev) => new Set([...prev, ...names]));
    setSelected((prev) => prev.filter((k) => !names.has(String(k))));
    void pruneMutation
      .mutateAsync(names)
      .catch(() => undefined)
      .finally(() =>
        setPending((prev) => {
          const next = new Set(prev);
          for (const name of names) next.delete(name);
          return next;
        }),
      );
  };

  const deleteSelected = () => {
    const names = (data ?? []).filter((v) => selected.includes(v.name) && !v.inUse).map((v) => v.name);
    void Promise.all(names.map((name) => removeName(name))).then(
      () => message.success(`Deleted ${names.length} volume(s)`),
      () => undefined,
    );
    setSelected([]);
  };

  usePageCommands([
    {
      id: "volumes.refresh-sizes",
      group: "Volumes",
      label: "Refresh volume sizes",
      keywords: "refresh reload measure volume sizes",
      icon: <SyncOutlined />,
      badge: refresh.isPending ? "measuring" : undefined,
      disabled: refresh.isPending,
      action: () => refresh.mutate(),
    },
    {
      id: "volumes.prune-unused",
      group: "Prune",
      label: "Prune unused volumes",
      keywords: "prune clean unused orphan volumes",
      icon: <ClearOutlined />,
      danger: true,
      badge: `${orphans.length} unused`,
      disabled: !orphans.length || pruneMutation.isPending,
      action: () => {
        modal.confirm({
          title: `Prune ${orphans.length} unused volume(s)?`,
          centered: true,
          okText: "Prune",
          okType: "danger",
          content: "All data in the unused volumes will be permanently lost.",
          onOk: runPrune,
        });
      },
    },
    {
      id: "volumes.delete-selected",
      group: "Selected",
      label: "Delete selected volumes",
      keywords: "delete remove selected volumes",
      icon: <DeleteOutlined />,
      danger: true,
      badge: `${selected.length} selected`,
      disabled: !selected.length,
      action: () => {
        modal.confirm({
          title: `Delete ${selected.length} selected volume(s)?`,
          centered: true,
          okText: "Delete",
          okType: "danger",
          content: "All data in the selected volumes will be permanently lost.",
          onOk: deleteSelected,
        });
      },
    },
  ]);

  const rowMenuGroups = (row: VolumeItem): MenuProps["items"][] => [
    [
      {
        key: "copy",
        label: "Copy mountpoint",
        icon: <CopyOutlined />,
        onClick: () => void navigator.clipboard?.writeText(row.mountpoint),
      },
    ],
    [
      {
        key: "delete",
        label: "Delete",
        icon: <DeleteOutlined />,
        danger: true,
        disabled: row.inUse || pending.has(row.name),
        onClick: () => deleteVolume(row),
      },
    ],
  ];
  const rowContext = useRowContextMenu(rowMenuGroups);

  const columns: TableColumnsType<VolumeItem> = [
    {
      title: nameCol.title("Name"),
      dataIndex: "name",
      sorter: compareByName,
      render: (value: string, row) => {
        const short = middleEllipsis(value, nameCol.maxChars(36));
        return (
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                minWidth: 10,
              }}
            >
              {pending.has(value) ? (
                <Spin size="small" />
              ) : row.inUse ? (
                <StateDot state="running" label={`Mounted by ${row.refCount} container(s)`} />
              ) : (
                <StateDot state="orphaned" label="Orphaned" />
              )}
            </span>
            <div className="col-ellipsis-box">
              <Tooltip title={short !== value ? value : undefined}>
                <Link
                  to={`/volumes/${encodeURIComponent(value)}`}
                  className="row-link"
                  style={{ whiteSpace: "nowrap" }}
                >
                  {short}
                </Link>
              </Tooltip>
            </div>
          </div>
        );
      },
    },
    {
      title: "Driver",
      dataIndex: "driver",
      width: 90,
      render: (value: string) => <Pill tone={value === "local" ? "neutral" : "teal"}>{value}</Pill>,
    },
    {
      title: mountCol.title("Mountpoint"),
      dataIndex: "mountpoint",
      render: (value: string) => {
        const short = middleEllipsis(value, mountCol.maxChars(16, 7.8));
        return (
          <div className="col-ellipsis-box">
            <Tooltip title={short !== value ? value : undefined}>
              <span className="mono dim" style={{ whiteSpace: "nowrap" }}>
                {short}
              </span>
            </Tooltip>
          </div>
        );
      },
    },
    {
      title: "Size",
      dataIndex: "sizeBytes",
      width: 100,
      sorter: compareBySize,
      render: (value: number | null, row) => {
        if (value === null) {
          return refresh.isPending ? <Spin size="small" /> : <span className="dim">—</span>;
        }
        const measured = row.sizeMeasuredAt
          ? `Measured ${new Date(row.sizeMeasuredAt).toLocaleString()}`
          : undefined;
        return (
          <span className="mono" title={measured} style={{ whiteSpace: "nowrap" }}>
            {value === 0 ? "0 B" : formatBytes(value)}
          </span>
        );
      },
    },
    {
      title: "Created",
      dataIndex: "createdAt",
      width: 130,
      sorter: compareByCreatedAt,
      defaultSortOrder: "descend",
      render: (value: string) => (
        <span className="dim" style={{ whiteSpace: "nowrap" }}>
          {value ? value.slice(0, 10) : "—"}
        </span>
      ),
    },
    {
      title: "",
      key: "actions",
      width: 56,
      align: "right",
      render: (_, row) => <RowActions groups={rowMenuGroups(row)} />,
    },
  ];

  return (
    <div className="page">
      <div className="metrics">
        <MetricCard
          label="Volumes in use"
          value={(data?.length ?? 0) - orphans.length}
          suffix={`of ${data?.length ?? 0}`}
        />
        <MetricCard
          label="Reclaimable"
          value={formatBytes(reclaimable)}
          suffix={
            unmeasured
              ? `${orphans.length} orphaned · ${unmeasured} unmeasured`
              : `${orphans.length} orphaned`
          }
        />
      </div>

      <div className="card">
        <div className="toolbar" style={{ marginBottom: 16 }}>
          <SearchInput {...search.inputProps} placeholder="Search volumes" style={{ width: 300 }} />
          <Select
            value={usage}
            onChange={(value) => setUsage(value)}
            style={{ width: 150 }}
            options={[
              { label: "All", value: "all" },
              { label: "In use", value: "in-use" },
              { label: "Not in use", value: "unused" },
            ]}
          />
          <span className="spacer" />
          {refresh.isPending ? (
            <span className="dim" style={{ fontSize: 12 }}>
              Measuring sizes…
            </span>
          ) : null}
          {selected.length > 0 ? (
            <span className="dim" style={{ fontSize: 12 }}>
              {selected.length} selected
            </span>
          ) : null}
          <Popconfirm
            title={`Delete ${selected.length} volume(s)?`}
            okText="Delete"
            okType="danger"
            onConfirm={deleteSelected}
            disabled={!selected.length}
          >
            <Button danger icon={<DeleteOutlined />} disabled={!selected.length}>
              Delete
            </Button>
          </Popconfirm>
          <Popconfirm
            title={`Prune ${orphans.length} unused volume(s)?`}
            okText="Prune"
            okType="danger"
            onConfirm={runPrune}
            disabled={!orphans.length || pruneMutation.isPending}
          >
            <Button icon={<ClearOutlined />} disabled={!orphans.length || pruneMutation.isPending}>
              Prune unused{orphans.length ? ` (${orphans.length})` : ""}
            </Button>
          </Popconfirm>
        </div>

        <Table
          size="small"
          rowKey="name"
          loading={isLoading}
          columns={columns}
          dataSource={rows}
          scroll={{ x: "max-content" }}
          pagination={{ pageSize: 10, showSizeChanger: false }}
          onRow={(row) => rowContext.onRow(row)}
          rowSelection={{
            selectedRowKeys: selected,
            onChange: setSelected,
            getCheckboxProps: (row) => ({ disabled: row.inUse }),
          }}
          locale={{ emptyText: <Empty description="No volumes" /> }}
        />
        {rowContext.contextMenu}
      </div>
    </div>
  );
}
