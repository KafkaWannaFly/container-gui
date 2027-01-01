import { useQuery } from "@tanstack/react-query";
import { Alert, Empty, Tag } from "antd";
import { format } from "date-fns";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import {
  ClearOutlined,
  DownloadOutlined,
  PauseCircleOutlined,
  PlayCircleOutlined,
  SyncOutlined,
} from "../../components/icons";
import {
  filterLogLines,
  formatLogLines,
  type LogLevelFilter,
  LogsPanel,
  type LogViewMode,
} from "../../components/logs";
import { resolveZone, zoneCities, zoneOffset } from "../../components/logs/logParse";
import { MetricCard, useSearch } from "../../components/ui";
import { useClusterSwitcher } from "../../hooks/useClusterSwitcher";
import { usePageCommands } from "../../hooks/usePageCommands";
import { useSaveFile } from "../../hooks/useSaveFile";
import { queryKeys } from "../../lib/queryClient";
import { getDockerStatus, getKubeSnapshot, listContainers, saveTextToFile } from "../../services/tauriApi";
import { useKubernetesStore } from "../../stores/kubernetesStore";
import { useLogsFilterStore } from "../../stores/logsFilterStore";
import { useLogsPreferences } from "../../stores/preferencesStore";
import {
  buildStreamSubscriptions,
  buildUnifiedCatalog,
  countEnabledSources,
  DEFAULT_TAIL,
  defaultHiddenIds,
  streamBudgetError,
  TAIL_OPTIONS,
} from "./model";
import { SourceScopePicker } from "./SourceScopePicker";
import { useUnifiedLogStreams } from "./useUnifiedLogStreams";

interface KubePageConn {
  id: string;
  name: string;
  endpoint: string;
  context: string | null;
  distro: string | null;
}

export default function LogsPage() {
  const dockerStatus = useQuery({
    queryKey: queryKeys.status(),
    queryFn: getDockerStatus,
    staleTime: 10_000,
  });
  const dockerConnected = dockerStatus.data?.state === "connected";
  const dockerEndpoint = dockerStatus.data?.endpoint ?? "";

  const { selected: pickedCluster, status: kubeProbe } = useClusterSwitcher();
  const cluster: KubePageConn | null = useMemo(() => {
    if (!pickedCluster || !pickedCluster.endpoint) return null;
    const custom = pickedCluster.value.startsWith("custom:");
    return {
      id: pickedCluster.value,
      name: pickedCluster.name,
      endpoint: pickedCluster.endpoint,
      context: custom ? null : pickedCluster.name,
      distro: custom ? null : (pickedCluster.cluster?.distro ?? null),
    };
  }, [pickedCluster]);
  const kubeConnected = kubeProbe.data?.state === "connected";

  return (
    <div className="page">
      <div>
        <div className="crumbs">
          Docker + Kubernetes <span>/</span> Logs
        </div>
        <div className="head-row" style={{ alignItems: "center" }}>
          <h1 className="detail-title">Logs</h1>
          <span style={{ flex: 1 }} />
          <Tag style={{ marginInlineEnd: 0, paddingInline: 9 }}>
            Docker {dockerConnected ? "connected" : "offline"}
          </Tag>
          <Tag style={{ marginInlineEnd: 0, paddingInline: 9 }}>
            {cluster ? `${cluster.name} ${kubeConnected ? "connected" : "offline"}` : "No Kubernetes cluster"}
          </Tag>
        </div>
        <p className="dim" style={{ margin: "6px 0 0", fontSize: 13 }}>
          Docker Compose projects and Kubernetes namespaces, merged into one timestamp-ordered stream.
        </p>
      </div>

      <UnifiedLogsWorkspace
        key={`${dockerEndpoint}|${cluster?.id ?? ""}`}
        scopeKey={`${dockerEndpoint}|${cluster?.id ?? ""}`}
        dockerConnected={dockerConnected}
        cluster={cluster}
        kubeConnected={kubeConnected}
      />
    </div>
  );
}

function UnifiedLogsWorkspace({
  scopeKey,
  dockerConnected,
  cluster,
  kubeConnected,
}: {
  scopeKey: string;
  dockerConnected: boolean;
  cluster: KubePageConn | null;
  kubeConnected: boolean;
}) {
  const savedFilter = useLogsFilterStore((s) => s.byScope[scopeKey]);
  const setFilter = useLogsFilterStore((s) => s.setFilter);
  const search = useSearch(savedFilter?.query ?? "");
  const deferredSearch = useDeferredValue(search);
  const save = useSaveFile();
  const { stamps, wrap, pretty, maxStreams, setLogs } = useLogsPreferences();

  const level: LogLevelFilter = savedFilter?.level ?? "all";
  const tail = savedFilter?.tail ?? DEFAULT_TAIL;
  const view: LogViewMode = savedFilter?.view ?? "merged";
  const setLevel = (value: LogLevelFilter) => setFilter(scopeKey, { level: value });
  const setTail = (value: string) => setFilter(scopeKey, { tail: value });
  const setView = (value: LogViewMode) => setFilter(scopeKey, { view: value });

  const [follow, setFollow] = useState(true);
  const [clearedSeq, setClearedSeq] = useState(-1);
  const [budgetNotice, setBudgetNotice] = useState<string | null>(null);
  const lastBroadHiddenRef = useRef<string[] | null>(null);

  useEffect(() => {
    setFilter(scopeKey, { query: search.query });
  }, [scopeKey, search.query, setFilter]);

  const containersQuery = useQuery({
    queryKey: queryKeys.containers(true),
    queryFn: () => listContainers(true),
    enabled: dockerConnected,
  });
  const containers = useMemo(
    () => (dockerConnected ? (containersQuery.data ?? []) : []),
    [dockerConnected, containersQuery.data],
  );

  const kubeId = cluster?.id ?? "";
  const preferredNamespaces = useKubernetesStore((s) => s.namespaces[kubeId]);
  const kubePrefNamespaces = useMemo(() => preferredNamespaces ?? [], [preferredNamespaces]);

  const snapshotQuery = useQuery({
    queryKey: queryKeys.kubeSnapshot(kubeId, null),
    queryFn: () =>
      getKubeSnapshot({
        endpoint: cluster?.endpoint ?? "",
        context: cluster?.context ?? null,
        distro: cluster?.distro ?? null,
        namespaces: null,
      }),
    enabled: Boolean(cluster && kubeConnected),
    placeholderData: (previous) => previous,
    staleTime: 10_000,
    retry: false,
    retryOnMount: false,
    refetchInterval: 60_000,
  });
  const kubeSnapshot = kubeConnected ? snapshotQuery.data : undefined;

  const catalog = useMemo(() => buildUnifiedCatalog(containers, kubeSnapshot), [containers, kubeSnapshot]);

  const defaultHidden = useMemo(
    () => defaultHiddenIds(catalog, kubePrefNamespaces),
    [catalog, kubePrefNamespaces],
  );
  const defaultSelectedIds = useMemo(() => {
    const hidden = new Set(defaultHidden);
    return catalog.filter((s) => !hidden.has(s.id)).map((s) => s.id);
  }, [catalog, defaultHidden]);
  const savedSelectedIds = savedFilter?.selectedIds ?? null;
  const effectiveSelectedIds = useMemo(
    () => savedSelectedIds ?? defaultSelectedIds,
    [savedSelectedIds, defaultSelectedIds],
  );
  const selectedIdSet = useMemo(() => new Set(effectiveSelectedIds), [effectiveSelectedIds]);
  const hiddenSources = useMemo(
    () => catalog.filter((s) => !selectedIdSet.has(s.id)).map((s) => s.id),
    [catalog, selectedIdSet],
  );
  const hiddenSet = useMemo(() => new Set(hiddenSources), [hiddenSources]);

  const selectedSources = useMemo(
    () => catalog.filter((s) => selectedIdSet.has(s.id)),
    [catalog, selectedIdSet],
  );
  const enabledCount = selectedSources.length;
  const sourceMap = useMemo(() => new Map(catalog.map((s) => [s.id, s])), [catalog]);
  const exportSourceMap = useMemo(
    () => new Map(catalog.map((s) => [s.id, { ...s, label: s.exportTag }])),
    [catalog],
  );

  const commitHidden = (nextHidden: string[]) => {
    const nextSet = new Set(nextHidden);
    const error = streamBudgetError(catalog, nextSet, maxStreams);
    if (error) {
      setBudgetNotice(error);
      return;
    }
    setBudgetNotice(null);
    if (countEnabledSources(catalog, nextSet) !== 1) lastBroadHiddenRef.current = nextHidden;
    const nextSelectedIds = catalog.filter((s) => !nextSet.has(s.id)).map((s) => s.id);
    setFilter(scopeKey, { selectedIds: nextSelectedIds });
  };

  // `LogsPanel` uses this for solo/un-solo. Un-solo emits [], which would otherwise
  // enable the entire cluster; restore the previous multi-source selection instead.
  const setHiddenForPanel = (ids: string[]) => {
    if (ids.length === 0) {
      commitHidden(lastBroadHiddenRef.current ?? defaultHidden);
      return;
    }
    commitHidden(ids);
  };

  const streamSources = useMemo(
    () => selectedSources.filter((s) => (s.kind === "docker" ? dockerConnected : kubeConnected)),
    [selectedSources, dockerConnected, kubeConnected],
  );
  const subscriptions = useMemo(() => buildStreamSubscriptions(streamSources, tail), [streamSources, tail]);
  const kubeEndpoint = cluster?.endpoint ?? "";
  const kubeContext = cluster?.context ?? null;
  const kubeDistro = cluster?.distro ?? null;
  const kubeStreamConn = useMemo(
    () => (kubeEndpoint ? { endpoint: kubeEndpoint, context: kubeContext, distro: kubeDistro } : null),
    [kubeEndpoint, kubeContext, kubeDistro],
  );
  const { lines: allLines, warnings } = useUnifiedLogStreams({
    subscriptions,
    kube: kubeStreamConn,
  });

  const { rows, counts } = useMemo(
    () =>
      filterLogLines(allLines, {
        hidden: hiddenSet,
        cleared: (line) => clearedSeq >= 0 && line.seq <= clearedSeq,
        level,
        matches: deferredSearch.active
          ? (line) => deferredSearch.matchAny(line.plain, sourceMap.get(line.sourceId)?.origin ?? "")
          : undefined,
      }),
    [allLines, hiddenSet, clearedSeq, level, deferredSearch, sourceMap],
  );

  const clearedCount = useMemo(
    () => (clearedSeq >= 0 ? allLines.filter((l) => l.seq <= clearedSeq).length : 0),
    [allLines, clearedSeq],
  );
  const hasJson = useMemo(() => rows.some((l) => l.json || l.jsonCandidate), [rows]);
  const zone = useMemo(() => resolveZone(stamps), [stamps]);

  const clearLogs = () => {
    if (allLines.length === 0) return;
    setClearedSeq(allLines.reduce((max, l) => Math.max(max, l.seq), -1));
  };

  const saveLogs = () => {
    const filename = `docker-k8s-logs-${format(new Date(), "yyyyMMdd-HHmmss")}.log`;
    void save(filename, (dest) => saveTextToFile(dest, formatLogLines(rows, exportSourceMap, zone, true)));
  };

  usePageCommands([
    {
      id: "unified-logs.toggle-follow",
      group: "Logs",
      label: follow ? "Pause log following" : "Resume log following",
      keywords: "follow pause resume scroll logs docker kubernetes",
      icon: follow ? <PauseCircleOutlined /> : <PlayCircleOutlined />,
      badge: follow ? "following" : "paused",
      action: () => setFollow((prev) => !prev),
    },
    {
      id: "unified-logs.clear",
      group: "Logs",
      label: "Clear log view",
      keywords: "clear hide logs view",
      icon: <ClearOutlined />,
      disabled: allLines.length === 0,
      action: clearLogs,
    },
    {
      id: "unified-logs.save",
      group: "Logs",
      label: "Save visible logs",
      keywords: "download save export logs docker kubernetes",
      icon: <DownloadOutlined />,
      disabled: rows.length === 0,
      action: saveLogs,
    },
    {
      id: "unified-logs.toggle-view",
      group: "Logs",
      label: view === "split" ? "Show merged log view" : "Show side-by-side log view",
      keywords: "merge split side by side log view layout",
      icon: <SyncOutlined />,
      badge: view === "split" ? "split" : "merged",
      disabled: selectedSources.length < 2,
      action: () => setFilter(scopeKey, { view: view === "split" ? "merged" : "split" }),
    },
  ]);

  const runningDocker = selectedSources.filter((s) => s.kind === "docker" && s.running).length;
  const runningK8s = selectedSources.filter((s) => s.kind === "k8s" && s.running).length;
  const streamingCount = dockerConnected || kubeConnected ? runningDocker + runningK8s : 0;
  const activeSourceCount = new Set(rows.map((r) => r.sourceId)).size;
  const summaryZone = zone ? ` · times in UTC${zoneOffset(zone)}${zoneCities(stamps, zone)}` : "";
  const filtered =
    deferredSearch.active || level !== "all" || enabledCount < catalog.length || clearedSeq >= 0;
  const emptyText = filtered
    ? enabledCount === 0
      ? "No log sources selected — open Sources to choose containers or namespaces."
      : "No log lines match the current filter."
    : "Waiting for log output.";

  return (
    <>
      <div className="metrics">
        <MetricCard label="Streaming sources" value={streamingCount} suffix={`of ${enabledCount} selected`} />
        <MetricCard label="Visible lines" value={rows.length} suffix={`of ${allLines.length} buffered`} />
        <MetricCard label="Warnings" value={counts.warn} suffix="in view" />
        <MetricCard label="Errors" value={counts.error} suffix="in view" />
      </div>

      <div className="card">
        <LogsPanel
          sources={catalog}
          rows={rows}
          counts={counts}
          searchInputProps={search.inputProps}
          searchPlaceholder="Search messages, pods, containers…"
          highlight={deferredSearch.highlight}
          level={level}
          setLevel={setLevel}
          tail={tail}
          setTail={setTail}
          tailOptions={TAIL_OPTIONS}
          tailWidth={162}
          searchWidth={240}
          stamps={stamps}
          zone={zone}
          wrap={wrap}
          pretty={pretty}
          hasJson={hasJson}
          prettyMode="always"
          onUpdateLogs={setLogs}
          follow={follow}
          setFollow={setFollow}
          view={view}
          setView={setView}
          showViewToggle={selectedSources.length > 1}
          showSourceFilter
          sourceFilterNode={
            <SourceScopePicker
              sources={catalog}
              hiddenSources={hiddenSources}
              enabledCount={enabledCount}
              maxStreams={maxStreams}
              budgetNotice={budgetNotice}
              onApplyHidden={commitHidden}
            />
          }
          showSourceTag
          sourceNoun="Sources"
          hiddenSources={hiddenSources}
          setHiddenSources={setHiddenForPanel}
          canClear={allLines.length > 0}
          onClear={clearLogs}
          actionsInMenu
          download={{
            onClick: saveLogs,
            disabled: rows.length === 0,
            title: "Save visible logs to file",
            ariaLabel: "Save logs",
            menuLabel: "Download logs",
          }}
          warnings={warnings}
          clearedCount={clearedCount}
          onUnclear={() => setClearedSeq(-1)}
          summary={`${rows.length} lines from ${activeSourceCount} sources · ${enabledCount} of ${catalog.length} selected${summaryZone}`}
          hint="Tip: click a timestamp to line up Docker and Kubernetes at that moment."
          emptyText={emptyText}
          emptySources={
            <>
              {catalog.length === 0 && !containersQuery.isLoading && !snapshotQuery.isLoading ? (
                <div style={{ marginTop: 12 }}>
                  <Empty description="No log sources found on the connected Docker engine or Kubernetes cluster" />
                </div>
              ) : null}
              {snapshotQuery.isError && kubeConnected ? (
                <Alert
                  type="warning"
                  showIcon
                  style={{ marginTop: 12 }}
                  title="Could not load Kubernetes pod catalog"
                  description="Kubernetes sources are unavailable; Docker sources continue to stream."
                />
              ) : null}
            </>
          }
        />
      </div>
    </>
  );
}
