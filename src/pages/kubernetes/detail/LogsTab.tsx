import { Empty } from "antd";
import { format } from "date-fns";
import { useDeferredValue, useMemo, useState } from "react";
import {
  ClearOutlined,
  DownloadOutlined,
  PauseCircleOutlined,
  PlayCircleOutlined,
  SyncOutlined,
} from "../../../components/icons";
import { type LogLevelFilter, LogsPanel, type LogViewMode } from "../../../components/logs";
import { resolveZone, zoneCities, zoneOffset } from "../../../components/logs/logParse";
import { useSearch } from "../../../components/ui";
import { usePageCommands } from "../../../hooks/usePageCommands";
import { useSaveFile } from "../../../hooks/useSaveFile";
import { saveTextToFile } from "../../../services/tauriApi";
import { useLogsPreferences } from "../../../stores/preferencesStore";
import { filterKubeLogLines, formatSavedLogs, MAX_WORKLOAD_PODS } from "./logs/kubeLogModel";
import { useKubeLogSources } from "./logs/useKubeLogSources";
import { useKubeLogStream } from "./logs/useKubeLogStream";
import type { KubeDetailTabProps } from "./types";

function KubeLogsEmpty({ unscheduledPending, kind }: { unscheduledPending: boolean; kind: string }) {
  return (
    <div className="card" style={{ padding: "48px 16px" }}>
      <Empty
        image={Empty.PRESENTED_IMAGE_SIMPLE}
        description={
          unscheduledPending
            ? "Pod is Pending and not yet scheduled to a node - no container logs exist yet."
            : `No Pods or containers are available to stream logs for this ${kind}.`
        }
      />
    </div>
  );
}

export function LogsTab({ detail, cluster, initialContainer }: KubeDetailTabProps) {
  const search = useSearch();
  const deferredSearch = useDeferredValue(search);
  const save = useSaveFile();
  const { stamps, wrap, pretty, setLogs } = useLogsPreferences();
  const [level, setLevel] = useState<LogLevelFilter>("all");
  const [tail, setTail] = useState("500");
  const [view, setView] = useState<LogViewMode>("merged");
  const [follow, setFollow] = useState(true);
  const [previous, setPrevious] = useState(false);
  const [cleared, setCleared] = useState<{ key: string; seq: number }>({ key: "", seq: -1 });

  const src = useKubeLogSources(detail, initialContainer);
  const namespace = detail.namespace ?? "default";
  // Note: `follow` only controls auto-scrolling (matching Compose Group Logs), never restarts the stream.
  const streamKey = `${cluster.endpoint}:${cluster.context ?? ""}:${cluster.distro ?? ""}:${namespace}:${src.targetsKey}:${tail}:${src.isPod ? previous : false}`;
  const { lines, ended, warnings } = useKubeLogStream({
    cluster,
    namespace,
    targetsKey: src.targetsKey,
    tail,
    isPod: src.isPod,
    previous,
    streamKey,
    sourceMap: src.sourceMap,
  });

  const clearedSeq = cleared.key === streamKey ? cleared.seq : -1;
  const { rows, visible, counts } = useMemo(
    () =>
      filterKubeLogLines(
        lines,
        clearedSeq,
        src.hiddenSet,
        level,
        deferredSearch.active ? deferredSearch.matchAny : undefined,
      ),
    [clearedSeq, src.hiddenSet, level, lines, deferredSearch],
  );
  const clearedCount = useMemo(
    () => (clearedSeq < 0 ? 0 : lines.filter((l) => l.seq <= clearedSeq).length),
    [clearedSeq, lines],
  );
  const activeView: LogViewMode = src.sources.length > 1 ? view : "merged";

  const zone = useMemo(() => resolveZone(stamps), [stamps]);
  const hasJson = useMemo(() => rows.some((line) => line.json || line.jsonCandidate), [rows]);
  const clearLogs = () => {
    const last = lines[lines.length - 1];
    if (last) setCleared({ key: streamKey, seq: last.seq });
  };
  const saveLogs = () => {
    const filename = `${detail.name}-${format(new Date(), "yyyyMMdd-HHmmss")}.log`;
    const showSourceTag = src.sources.length > 1 || !src.isPod;
    void save(filename, (dest) => saveTextToFile(dest, formatSavedLogs(rows, zone, showSourceTag)));
  };

  usePageCommands([
    {
      id: "kube.logs.toggle-follow",
      group: "Logs",
      label: follow ? "Pause log following" : "Resume log following",
      keywords: "follow pause resume scroll logs kubernetes",
      icon: follow ? <PauseCircleOutlined /> : <PlayCircleOutlined />,
      badge: follow ? "following" : "paused",
      action: () => setFollow((prev) => !prev),
    },
    {
      id: "kube.logs.clear",
      group: "Logs",
      label: "Clear log view",
      keywords: "clear hide logs view kubernetes",
      icon: <ClearOutlined />,
      disabled: visible.length === 0,
      action: clearLogs,
    },
    {
      id: "kube.logs.show-cleared",
      group: "Logs",
      label: "Show cleared log lines",
      keywords: "show restore cleared logs kubernetes",
      icon: <ClearOutlined />,
      badge: clearedCount > 0 ? `${clearedCount} hidden` : undefined,
      disabled: clearedCount <= 0,
      action: () => setCleared({ key: streamKey, seq: -1 }),
    },
    {
      id: "kube.logs.save",
      group: "Logs",
      label: "Save visible logs",
      keywords: "download save export logs kubernetes",
      icon: <DownloadOutlined />,
      disabled: rows.length === 0,
      action: saveLogs,
    },
    {
      id: "kube.logs.previous",
      group: "Logs",
      label: previous ? "Hide previous container logs" : "Show previous container logs",
      keywords: "previous terminated container logs kubernetes",
      icon: <SyncOutlined />,
      badge: previous ? "on" : "off",
      disabled: !src.isPod,
      action: () => setPrevious((prev) => !prev),
    },
    {
      id: "kube.logs.view-merged",
      group: "Logs",
      label: "Show merged log view",
      keywords: "merge merged log view layout kubernetes",
      icon: <SyncOutlined />,
      badge: activeView === "merged" ? "current" : undefined,
      disabled: src.sources.length <= 1 || activeView === "merged",
      action: () => setView("merged"),
    },
    {
      id: "kube.logs.view-split",
      group: "Logs",
      label: "Show side-by-side log view",
      keywords: "split side by side log view layout kubernetes",
      icon: <SyncOutlined />,
      badge: activeView === "split" ? "current" : undefined,
      disabled: src.sources.length <= 1 || activeView === "split",
      action: () => setView("split"),
    },
  ]);

  if (src.sources.length === 0) {
    return <KubeLogsEmpty unscheduledPending={src.unscheduledPending} kind={detail.kind} />;
  }

  const showSourceTag = src.sources.length > 1 || !src.isPod;
  const noun = src.isPod ? "Containers" : "Pods";
  const nounLower = src.isPod ? "containers" : "pods";
  const filtered = deferredSearch.active || level !== "all" || src.hiddenSources.length > 0;

  const summary = `${rows.length} line${rows.length === 1 ? "" : "s"} from ${src.shownSources.length} of ${src.sources.length} ${nounLower}${
    zone ? ` · times in UTC${zoneOffset(zone)}${zoneCities(stamps, zone)}` : ""
  }${
    !src.isPod && detail.related.pods.length > MAX_WORKLOAD_PODS
      ? ` · first ${MAX_WORKLOAD_PODS} of ${detail.related.pods.length} pods`
      : ""
  }`;

  const hint =
    src.sources.length > 1
      ? `Tip: click a timestamp to line up what every ${src.isPod ? "container" : "pod"} did at that moment.`
      : ended
        ? "Stream ended."
        : follow
          ? "Following live output - scroll up to pause."
          : "Follow paused.";

  const emptyText = filtered
    ? "No log lines match the current filter."
    : ended
      ? "No log output."
      : "Waiting for log output.";

  const tailOptions = src.isPod
    ? [
        { value: "100", label: "Last 100 / ctr" },
        { value: "500", label: "Last 500 / ctr" },
        { value: "2000", label: "Last 2000 / ctr" },
        { value: "all", label: "All lines" },
      ]
    : [
        { value: "100", label: "Last 100 / pod" },
        { value: "500", label: "Last 500 / pod" },
        { value: "2000", label: "Last 2000 / pod" },
        { value: "all", label: "All lines" },
      ];

  return (
    <div className="card">
      <LogsPanel
        sources={src.sources}
        rows={rows}
        counts={counts}
        searchInputProps={search.inputProps}
        searchPlaceholder={src.sources.length > 1 ? `Search all ${nounLower}` : "Search in logs"}
        highlight={deferredSearch.highlight}
        level={level}
        setLevel={setLevel}
        tail={tail}
        setTail={setTail}
        tailOptions={tailOptions}
        stamps={stamps}
        zone={zone}
        wrap={wrap}
        pretty={pretty}
        hasJson={hasJson}
        prettyMode="always"
        onUpdateLogs={setLogs}
        follow={follow}
        setFollow={setFollow}
        view={activeView}
        setView={setView}
        showViewToggle={src.sources.length > 1}
        showSourceFilter={src.sources.length > 1}
        showSourceTag={showSourceTag}
        sourceNoun={noun}
        sourceNounLower={nounLower}
        hiddenSources={src.hiddenSources}
        setHiddenSources={src.setHiddenSources}
        canClear={visible.length > 0}
        onClear={clearLogs}
        download={{
          onClick: saveLogs,
          disabled: rows.length === 0,
          title: "Save visible logs to file",
          ariaLabel: "Save logs",
        }}
        previous={
          src.isPod
            ? {
                enabled: previous,
                onToggle: () => setPrevious((prev) => !prev),
                label: "Previous container",
                title: "Read logs from the previously terminated container instance (--previous)",
              }
            : undefined
        }
        warnings={warnings}
        endedError={ended?.error ? { title: "Log stream interrupted", description: ended.error } : null}
        clearedCount={clearedCount}
        onUnclear={() => setCleared({ key: streamKey, seq: -1 })}
        summary={summary}
        hint={hint}
        emptyText={emptyText}
      />
    </div>
  );
}

export default LogsTab;
