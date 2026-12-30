import { Empty } from "antd";
import { format } from "date-fns";
import { type UIEvent, useEffect, useMemo, useRef, useState } from "react";
import type { VirtuosoHandle } from "react-virtuoso";
import {
  ClearOutlined,
  DownloadOutlined,
  PauseCircleOutlined,
  PlayCircleOutlined,
  SyncOutlined,
} from "../../../components/icons";
import { isPaneAtBottom, scrollPanesToBottom } from "../../../components/logs";
import { resolveZone } from "../../../components/logs/logParse";
import { useSearch } from "../../../components/ui";
import { usePageCommands } from "../../../hooks/usePageCommands";
import { useSaveFile } from "../../../hooks/useSaveFile";
import { saveTextToFile } from "../../../services/tauriApi";
import { useLogsPreferences } from "../../../stores/preferencesStore";
import {
  filterKubeLogLines,
  formatSavedLogs,
  type LevelFilter,
  type RowOptions,
  type ViewMode,
} from "./logs/kubeLogModel";
import { KubeLogsToolbar } from "./logs/KubeLogsToolbar";
import { KubeLogsView } from "./logs/KubeLogsView";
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
            ? "Pod is Pending and not yet scheduled to a node — no container logs exist yet."
            : `No Pods or containers are available to stream logs for this ${kind}.`
        }
      />
    </div>
  );
}

export function LogsTab({ detail, cluster, initialContainer }: KubeDetailTabProps) {
  const search = useSearch();
  const save = useSaveFile();
  const { stamps, wrap, pretty, setLogs } = useLogsPreferences();
  const [level, setLevel] = useState<LevelFilter>("all");
  const [tail, setTail] = useState("500");
  const [view, setView] = useState<ViewMode>("merged");
  const [follow, setFollow] = useState(true);
  const [previous, setPrevious] = useState(false);
  const [anchor, setAnchor] = useState<string | null>(null);
  const [cleared, setCleared] = useState<{ key: string; seq: number }>({ key: "", seq: -1 });
  const listRef = useRef<VirtuosoHandle>(null);
  const splitRef = useRef<HTMLDivElement>(null);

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
    () => filterKubeLogLines(lines, clearedSeq, src.hiddenSet, level, search.matchAny),
    [clearedSeq, src.hiddenSet, level, lines, search],
  );
  const clearedCount = useMemo(
    () => (clearedSeq < 0 ? 0 : lines.filter((l) => l.seq <= clearedSeq).length),
    [clearedSeq, lines],
  );
  const activeView: ViewMode = src.sources.length > 1 ? view : "merged";

  // Jump to newest line when re-enabling Follow, and keep split panes stuck to bottom.
  useEffect(() => {
    if (!follow) return;
    if (activeView === "merged") listRef.current?.scrollToIndex({ index: "LAST" });
    else scrollPanesToBottom(splitRef.current);
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- `rows` intentionally triggers auto-scroll on new log lines
  }, [rows, follow, activeView]);

  const onSplitPaneScroll = (event: UIEvent<HTMLDivElement>) =>
    setFollow(isPaneAtBottom(event.currentTarget));
  const zone = useMemo(() => resolveZone(stamps), [stamps]);
  const hasJson = useMemo(() => rows.some((line) => line.json), [rows]);
  const anchorMs = useMemo(() => {
    if (!anchor) return null;
    const parsed = Date.parse(anchor);
    return Number.isFinite(parsed) ? parsed : null;
  }, [anchor]);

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
  const rowOpts: RowOptions = {
    zone,
    pretty,
    anchorTs: anchor,
    anchorMs,
    colorMap: src.colorMap,
    highlight: search.highlight,
    onAnchor: (ts) => setAnchor((prev) => (prev === ts ? null : ts)),
    onSolo: src.soloSource,
  };
  const noun = src.isPod ? "Containers" : "Pods";
  const nounLower = src.isPod ? "containers" : "pods";
  const filtered = search.active || level !== "all" || src.hiddenSources.length > 0;

  return (
    <div className="card">
      <KubeLogsToolbar
        searchInputProps={search.inputProps}
        sources={src.sources}
        isPod={src.isPod}
        noun={noun}
        nounLower={nounLower}
        level={level}
        setLevel={setLevel}
        counts={counts}
        tail={tail}
        setTail={setTail}
        stamps={stamps}
        zone={zone}
        wrap={wrap}
        pretty={pretty}
        hasJson={hasJson}
        onUpdateLogs={setLogs}
        follow={follow}
        onToggleFollow={() => setFollow((prev) => !prev)}
        canClear={visible.length > 0}
        onClear={() => {
          const last = lines[lines.length - 1];
          if (last) setCleared({ key: streamKey, seq: last.seq });
        }}
        canSave={rows.length > 0}
        onSave={() => {
          const filename = `${detail.name}-${format(new Date(), "yyyyMMdd-HHmmss")}.log`;
          void save(filename, (dest) => saveTextToFile(dest, formatSavedLogs(rows, zone, showSourceTag)));
        }}
        hiddenSources={src.hiddenSources}
        setHiddenSources={src.setHiddenSources}
        previous={previous}
        onTogglePrevious={() => setPrevious((prev) => !prev)}
        view={view}
        setView={setView}
        warnings={warnings}
        endedError={ended?.error ?? null}
        clearedCount={clearedCount}
        onUnclear={() => setCleared({ key: streamKey, seq: -1 })}
      />
      <KubeLogsView
        splitRef={splitRef}
        listRef={listRef}
        activeView={activeView}
        wrap={wrap}
        rows={rows}
        filtered={filtered}
        follow={follow}
        setFollow={setFollow}
        showSourceTag={showSourceTag}
        rowOpts={rowOpts}
        shownSources={src.shownSources}
        sources={src.sources}
        nounLower={nounLower}
        stamps={stamps}
        zone={zone}
        isPod={src.isPod}
        totalWorkloadPods={detail.related.pods.length}
        anchor={anchor}
        onClearAnchor={() => setAnchor(null)}
        ended={Boolean(ended)}
        onSplitPaneScroll={onSplitPaneScroll}
      />
    </div>
  );
}

export default LogsTab;
