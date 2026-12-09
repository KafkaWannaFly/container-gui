import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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
import { formatDistanceToNow } from "date-fns";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAnimatedTree } from "../../components/AnimatedTree";
import {
  ClearOutlined,
  CloudDownloadOutlined,
  DeleteOutlined,
  ExpandAltOutlined,
  HistoryOutlined,
  InfoCircleOutlined,
  ShrinkOutlined,
  TagOutlined,
} from "../../components/icons";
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
import { listContainers, listImages, pruneImages, removeImage } from "../../services/tauriApi";
import {
  formatBytes,
  type ImageItem,
  middleEllipsis,
  type PruneImagesResult,
  shortId,
} from "../../types/docker";
import LayerHistoryModal from "./components/LayerHistoryModal";
import PullImageModal from "./components/PullImageModal";
import TagImageModal from "./components/TagImageModal";

interface Row {
  key: string;
  isGroup: boolean;
  inGroup?: boolean;
  id: string;
  repo: string;
  tag: string;
  // Reference passed to Docker when deleting: `repo:tag` for tagged versions, image ID otherwise.
  ref: string;
  size: number;
  created: number;
  dangling: boolean;
  sharedWith: number;
  count: number;
  children?: Row[];
}

function splitRef(ref: string): { repo: string; tag: string } {
  const idx = ref.lastIndexOf(":");
  const slash = ref.lastIndexOf("/");
  if (idx > slash) return { repo: ref.slice(0, idx), tag: ref.slice(idx + 1) };
  return { repo: ref, tag: "latest" };
}

function buildGroups(images: ImageItem[]): Row[] {
  const groups = new Map<string, Row[]>();
  for (const image of images) {
    const valid = image.repoTags.filter((t) => t && !t.startsWith("<none>"));
    if (valid.length === 0) {
      const list = groups.get("<none>") ?? [];
      list.push({
        key: image.id,
        isGroup: false,
        id: image.id,
        repo: "<none>",
        tag: "<none>",
        ref: image.id,
        size: image.size,
        created: image.created,
        dangling: true,
        sharedWith: 0,
        count: 1,
      });
      groups.set("<none>", list);
      continue;
    }
    for (const ref of valid) {
      const { repo, tag } = splitRef(ref);
      const list = groups.get(repo) ?? [];
      list.push({
        key: `${image.id}::${ref}`,
        isGroup: false,
        id: image.id,
        repo,
        tag,
        ref,
        size: image.size,
        created: image.created,
        dangling: false,
        sharedWith: valid.length - 1,
        count: 1,
      });
      groups.set(repo, list);
    }
  }
  return [...groups.entries()]
    .map(([repo, children]): Row => {
      children.sort((a, b) => b.created - a.created);
      // A repository with a single version stays a plain row, like a standalone container.
      if (children.length === 1) return children[0];
      const newest = children[0];
      return {
        key: `group::${repo}`,
        isGroup: true,
        id: newest.id,
        repo,
        tag: "",
        ref: "",
        size: 0,
        created: newest.created,
        dangling: repo === "<none>",
        sharedWith: 0,
        count: children.length,
        children: children.map((child) => ({ ...child, inGroup: true })),
      };
    })
    .sort((a, b) => Number(a.dangling) - Number(b.dangling) || a.repo.localeCompare(b.repo));
}

function UsageDot({ usage }: { usage?: { total: number; running: number } }) {
  if (usage?.running) {
    return <StateDot state="running" label={`In use by ${usage.running} running container(s)`} />;
  }
  if (usage?.total) {
    return (
      <StateDot state="in-use" color="var(--amber)" label={`Used by ${usage.total} stopped container(s)`} />
    );
  }
  return <StateDot state="unused" label="Unused" />;
}

export default function ImageListPage() {
  const { modal, message } = App.useApp();
  const queryClient = useQueryClient();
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

  const usageByImage = useMemo(() => {
    const map = new Map<string, { total: number; running: number }>();
    const list = containers.data ?? [];
    const bump = (id: string, running: boolean) => {
      const entry = map.get(id) ?? { total: 0, running: 0 };
      entry.total += 1;
      if (running) entry.running += 1;
      map.set(id, entry);
    };
    for (const c of list) {
      bump(c.imageId, c.state === "running" || c.state === "paused");
    }
    // Mirror the backend prune keep-rules: under the containerd image store
    // a container's imageId can differ from the listed id, so a digest or
    // plain-tag reference also marks the image in use.
    for (const image of data ?? []) {
      if (map.has(image.id)) continue;
      for (const c of list) {
        const running = c.state === "running" || c.state === "paused";
        const at = c.image.lastIndexOf("@");
        if (at >= 0) {
          const digest = c.image.slice(at + 1);
          if (digest === image.id || image.repoDigests.some((d) => d.endsWith(`@${digest}`))) {
            bump(image.id, running);
          }
        } else if (!c.image.startsWith("sha256:") && image.repoTags.includes(c.image)) {
          bump(image.id, running);
        }
      }
    }
    return map;
  }, [containers.data, data]);

  const [pending, setPending] = useState<Set<string>>(new Set());

  const removeMutation = useMutation({
    mutationFn: ({ id, force }: { id: string; force: boolean }) => removeImage(id, force),
    onSuccess: async (_, { id }) => {
      // Drop the deleted ref right away so the row doesn't linger until the refetch lands.
      queryClient.setQueryData<ImageItem[]>(queryKeys.images(), (old) =>
        old?.flatMap((image) => {
          if (image.id === id) return [];
          if (!image.repoTags.includes(id)) return [image];
          const repoTags = image.repoTags.filter((t) => t !== id);
          return repoTags.some((t) => t && !t.startsWith("<none>")) ? [{ ...image, repoTags }] : [];
        }),
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.system() });
      await queryClient.invalidateQueries({ queryKey: queryKeys.images() });
    },
    onError: (err: Error) => message.error(err.message),
  });

  const removeRef = (ref: string) => {
    setPending((prev) => new Set(prev).add(ref));
    return removeMutation.mutateAsync({ id: ref, force: true }).finally(() =>
      setPending((prev) => {
        const next = new Set(prev);
        next.delete(ref);
        return next;
      }),
    );
  };

  const pruneMutation = useMutation<PruneImagesResult, Error, Set<string>>({
    mutationFn: () => pruneImages(),
    onSuccess: async (result, ids) => {
      queryClient.setQueryData<ImageItem[]>(queryKeys.images(), (old) =>
        old?.filter((image) => !ids.has(image.id)),
      );
      if (result.errors.length > 0) {
        message.warning(
          `Pruned ${result.removed} image(s); ${result.errors.length} could not be removed: ${result.errors[0]}`,
        );
      } else {
        message.success(`Pruned ${result.removed} image(s)`);
      }
    },
    // A partial failure still removed images: refresh regardless of outcome
    // so rows already deleted don't linger.
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.system() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.images() });
    },
    onError: (err: Error) => message.error(err.message),
  });

  const flatten = (rows: Row[]) => rows.flatMap((r) => (r.isGroup ? (r.children ?? []) : [r]));
  const images = useMemo(() => data ?? [], [data]);
  const groups = useMemo(() => buildGroups(images), [images]);
  const filtered = useMemo(() => {
    // Usage is per image id, so groups keep only the children that match.
    const matchesUsage = (row: Row) => usage === "all" || usageByImage.has(row.id) === (usage === "in-use");
    const byUsage =
      usage === "all"
        ? groups
        : groups.flatMap((row): Row[] => {
            if (!row.isGroup) return matchesUsage(row) ? [row] : [];
            const children = (row.children ?? []).filter(matchesUsage);
            return children.length ? [{ ...row, children, count: children.length }] : [];
          });
    if (!search.active) return byUsage;
    return byUsage.flatMap((row): Row[] => {
      if (search.match(row.repo)) return [row];
      if (!row.isGroup) return search.match(row.tag) ? [row] : [];
      const children = (row.children ?? []).filter((c) => search.match(c.tag));
      return children.length ? [{ ...row, children, count: children.length }] : [];
    });
  }, [groups, search, usage, usageByImage]);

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
    isGroup: (row) => !!row.isGroup,
  });

  const leaves = flatten(groups);
  const inUse = images.filter((i) => usageByImage.has(i.id)).length;
  const totalBytes = images.reduce((sum, i) => sum + i.size, 0);
  const unused = images.filter((i) => !usageByImage.has(i.id));
  const selectedRows = leaves.filter((r) => selected.includes(r.key));

  const deleteSelected = () => {
    void Promise.all(selectedRows.map((r) => removeRef(r.ref))).then(
      () => message.success(`Deleted ${selectedRows.length} image(s)`),
      () => undefined,
    );
    setSelected([]);
  };

  usePageCommands([
    {
      id: "images.delete-selected",
      group: "Selected",
      label: "Delete selected images",
      keywords: "delete remove selected images",
      icon: <DeleteOutlined />,
      danger: true,
      badge: `${selectedRows.length} selected`,
      disabled: !selectedRows.length,
      action: () => {
        modal.confirm({
          title: `Delete ${selectedRows.length} selected image(s)?`,
          centered: true,
          okText: "Delete",
          okType: "danger",
          content: "Selected images will be removed.",
          onOk: deleteSelected,
        });
      },
    },
  ]);

  const runPrune = () => {
    const unusedRows = leaves.filter((r) => !usageByImage.has(r.id));
    const refs = unusedRows.map((r) => r.ref);
    const keys = new Set(unusedRows.map((r) => r.key));
    const ids = new Set(unused.map((i) => i.id));
    setPending((prev) => new Set([...prev, ...refs]));
    setSelected((prev) => prev.filter((k) => !keys.has(String(k))));
    void pruneMutation
      .mutateAsync(ids)
      .catch(() => undefined)
      .finally(() =>
        setPending((prev) => {
          const next = new Set(prev);
          for (const ref of refs) next.delete(ref);
          return next;
        }),
      );
  };

  const rowMenuGroups = (row: Row): MenuProps["items"][] => {
    if (row.isGroup) return [];
    return [
      [
        {
          key: "details",
          label: "Details",
          icon: <InfoCircleOutlined />,
          onClick: () => navigate(`/images/${encodeURIComponent(row.id)}`),
        },
        {
          key: "history",
          label: "Layer history",
          icon: <HistoryOutlined />,
          onClick: () => setHistoryRef(row.ref),
        },
        { key: "tag", label: "Tag image", icon: <TagOutlined />, onClick: () => setTagTarget(row) },
      ],
      [
        {
          key: "delete",
          label: "Delete",
          icon: <DeleteOutlined />,
          danger: true,
          disabled: pending.has(row.ref),
          onClick: () =>
            modal.confirm({
              title: "Delete image?",
              centered: true,
              okText: "Delete",
              okType: "danger",
              content: (
                <span>
                  <Mono>{row.dangling ? shortId(row.id) : row.ref}</Mono> will be deleted
                  {row.sharedWith > 0 ? "; the image stays because it has other tags." : "."}
                </span>
              ),
              onOk: () => {
                void removeRef(row.ref).catch(() => undefined);
              },
            }),
        },
      ],
    ];
  };
  const rowContext = useRowContextMenu(rowMenuGroups);
  const nameCol = useColumnMaxChars();

  const columns: TableColumnsType<Row> = [
    {
      title: nameCol.title("Name"),
      key: "name",
      render: (_, row) => {
        if (row.isGroup)
          return (
            <span style={{ display: "inline-flex", alignItems: "baseline", gap: 8 }}>
              <span className="row-link" style={row.dangling ? { color: "var(--ash)" } : undefined}>
                {row.repo}
              </span>
              <span className="mono dim">
                {row.count} {row.dangling ? "image" : "version"}
                {row.count > 1 ? "s" : ""}
              </span>
            </span>
          );
        const full = row.dangling ? "<none>" : `${row.repo}:${row.tag}`;
        const short = middleEllipsis(full, nameCol.maxChars(row.inGroup ? 56 : 36));
        return (
          <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
            <span
              style={{
                display: "inline-flex",
                alignSelf: "stretch",
                alignItems: "center",
                justifyContent: "center",
                minWidth: 10,
              }}
            >
              {pending.has(row.ref) ? <Spin size="small" /> : <UsageDot usage={usageByImage.get(row.id)} />}
            </span>
            <div
              className="col-ellipsis-box"
              style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 2 }}
            >
              <Tooltip title={short !== full ? full : undefined}>
                <Link
                  to={`/images/${encodeURIComponent(row.id)}`}
                  className="row-link"
                  style={{ whiteSpace: "nowrap", ...(row.dangling ? { color: "var(--ash)" } : {}) }}
                >
                  {short}
                </Link>
              </Tooltip>
              <span className="mono dim">{shortId(row.id)}</span>
            </div>
          </div>
        );
      },
    },
    {
      title: "Tags",
      key: "tags",
      width: 80,
      render: (_, row) => {
        if (row.isGroup) return <span className="dim">—</span>;
        const count = row.dangling ? 0 : row.sharedWith + 1;
        return <span className={count ? "mono" : "mono dim"}>{count}</span>;
      },
    },
    {
      title: "Containers",
      key: "containers",
      width: 160,
      render: (_, row) => {
        if (row.isGroup) return <span className="dim">—</span>;
        const usage = usageByImage.get(row.id);
        if (!usage) return <span className="mono dim">0</span>;
        return (
          <span className="mono" style={{ whiteSpace: "nowrap" }}>
            {usage.total}
            {usage.running ? <span className="dim"> ({usage.running} running)</span> : null}
          </span>
        );
      },
    },
    {
      title: "Size",
      dataIndex: "size",
      width: 110,
      render: (value: number, row) =>
        row.isGroup ? <span className="dim">—</span> : <span className="mono">{formatBytes(value)}</span>,
    },
    {
      title: "Created",
      dataIndex: "created",
      width: 170,
      render: (value: number) => (
        <span className="dim" style={{ whiteSpace: "nowrap" }}>
          {formatDistanceToNow(new Date(value * 1000), { addSuffix: true })}
        </span>
      ),
    },
    {
      title: "",
      key: "actions",
      width: 56,
      align: "right",
      render: (_, row) => (row.isGroup ? null : <RowActions groups={rowMenuGroups(row)} />),
    },
  ];

  return (
    <div className="page">
      <div className="metrics">
        <MetricCard label="Images in use" value={inUse} suffix={`of ${images.length}`} />
        <MetricCard label="Total size" value={formatBytes(totalBytes)} />
      </div>

      <div className="card">
        <div className="toolbar" style={{ marginBottom: 16 }}>
          <SearchInput {...search.inputProps} placeholder="Search repository or tag" style={{ width: 320 }} />
          <Select
            value={usage}
            onChange={(value) => setUsage(String(value))}
            style={{ width: 150 }}
            options={[
              { label: "All", value: "all" },
              { label: "In use", value: "in-use" },
              { label: "Not in use", value: "unused" },
            ]}
          />
          <Tooltip title={treeTable.allExpanded ? "Collapse all" : "Expand all"}>
            <Button
              icon={treeTable.allExpanded ? <ShrinkOutlined /> : <ExpandAltOutlined />}
              disabled={!treeTable.hasGroups}
              onClick={treeTable.toggleAll}
            />
          </Tooltip>
          <span className="spacer" />
          {selected.length > 0 ? (
            <span className="dim" style={{ fontSize: 12 }}>
              {selected.length} selected
            </span>
          ) : null}
          <Popconfirm
            title={`Delete ${selected.length} image(s)?`}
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
            title={`Prune ${unused.length} unused image(s)?`}
            okText="Prune"
            okType="danger"
            onConfirm={runPrune}
            disabled={!unused.length || pruneMutation.isPending}
          >
            <Button icon={<ClearOutlined />} disabled={!unused.length || pruneMutation.isPending}>
              Prune unused
              {unused.length ? (
                <span style={{ marginLeft: 6 }}>
                  <Pill>{unused.length}</Pill>
                </span>
              ) : null}
            </Button>
          </Popconfirm>
          <Button type="primary" icon={<CloudDownloadOutlined />} onClick={() => setPullOpen(true)}>
            Pull image
          </Button>
        </div>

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
