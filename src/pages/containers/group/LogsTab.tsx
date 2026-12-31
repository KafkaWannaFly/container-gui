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
import {
  filterLogLines,
  formatLogLines,
  type LogLevelFilter,
  type LogSource,
  LogsPanel,
  type LogViewMode,
} from "../../../components/logs";
import { resolveZone, zoneCities, zoneOffset } from "../../../components/logs/logParse";
import { useSearch } from "../../../components/ui";
import { usePageCommands } from "../../../hooks/usePageCommands";
import { useSaveFile } from "../../../hooks/useSaveFile";
import { useSvcColor } from "../../../hooks/useSvcColor";
import { saveTextToFile } from "../../../services/tauriApi";
import { useLogsPreferences } from "../../../stores/preferencesStore";
import type { ContainerSummary } from "../../../types/docker";
import { containerDisplayName } from "./logs/groupLogModel";
import { useGroupLogStream } from "./logs/useGroupLogStream";

const TAIL_OPTIONS = [
  { value: "100", label: "Last 100 / ctr" },
  { value: "500", label: "Last 500 / ctr" },
  { value: "since", label: "Since last up" },
  { value: "all", label: "All lines" },
];

export default function LogsTab({
  containers,
  states,
  solo,
}: {
  containers: ContainerSummary[];
  states: Map<string, string>;
  solo: string | null;
}) {
  const search = useSearch();
  const deferredSearch = useDeferredValue(search);
  const save = useSaveFile();
  const svcColor = useSvcColor();
  const [level, setLevel] = useState<LogLevelFilter>("all");
  const [view, setView] = useState<LogViewMode>("merged");
  const [follow, setFollow] = useState(true);
  const { stamps, wrap, pretty, setLogs } = useLogsPreferences();
  const [tail, setTail] = useState("500");
  const [hidden, setHidden] = useState<string[]>(
    solo ? containers.filter((c) => c.id !== solo).map((c) => c.id) : [],
  );
  const [clearedSeq, setClearedSeq] = useState(-1);

  const nameOf = useMemo(() => {
    const map = new Map<string, string>();
    for (const ctr of containers) map.set(ctr.id, containerDisplayName(ctr));
    return map;
  }, [containers]);

  const sources = useMemo<LogSource[]>(
    () =>
      containers.map((ctr) => ({
        id: ctr.id,
        label: nameOf.get(ctr.id) ?? ctr.id.slice(0, 12),
        secondary: ctr.composeService ?? null,
        color: svcColor(ctr.composeService ?? ""),
        state: states.get(ctr.id) ?? ctr.state,
      })),
    [containers, nameOf, states, svcColor],
  );

  const { lines, pinned } = useGroupLogStream(containers, tail, nameOf);
  const allLines = useMemo(() => [...lines, ...pinned], [lines, pinned]);
  const hiddenSet = useMemo(() => new Set(hidden), [hidden]);
  const shownSources = sources.filter((src) => !hiddenSet.has(src.id));
  const sourceMap = useMemo(() => new Map(sources.map((src) => [src.id, src])), [sources]);

  const { rows, counts } = useMemo(
    () =>
      filterLogLines(allLines, {
        hidden: hiddenSet,
        cleared: (line) => clearedSeq >= 0 && line.seq <= clearedSeq,
        level,
        matches: deferredSearch.active ? (line) => deferredSearch.match(line.plain) : undefined,
      }),
    [allLines, hiddenSet, clearedSeq, level, deferredSearch],
  );

  const clearedCount = useMemo(
    () => (clearedSeq >= 0 ? allLines.filter((line) => line.seq <= clearedSeq).length : 0),
    [allLines, clearedSeq],
  );
  const hasJson = useMemo(() => rows.some((line) => line.json || line.jsonCandidate), [rows]);
  const zone = useMemo(() => resolveZone(stamps), [stamps]);
  const filtered = deferredSearch.active || level !== "all" || hidden.length > 0 || clearedSeq >= 0;

  const clear = () => {
    const last = allLines[allLines.length - 1];
    if (last) setClearedSeq(last.seq);
  };
  const saveLogs = () => {
    const project = containers[0]?.composeProject ?? "group";
    const filename = `${project}-${format(new Date(), "yyyyMMdd-HHmmss")}.log`;
    void save(filename, (dest) => saveTextToFile(dest, formatLogLines(rows, sourceMap, zone, true)));
  };

  usePageCommands([
    {
      id: "group.logs.toggle-follow",
      group: "Logs",
      label: follow ? "Pause log following" : "Resume log following",
      keywords: "follow pause resume scroll logs",
      icon: follow ? <PauseCircleOutlined /> : <PlayCircleOutlined />,
      badge: follow ? "following" : "paused",
      action: () => setFollow((prev) => !prev),
    },
    {
      id: "group.logs.clear",
      group: "Logs",
      label: "Clear log view",
      keywords: "clear hide logs view",
      icon: <ClearOutlined />,
      disabled: !allLines.length,
      action: clear,
    },
    {
      id: "group.logs.save",
      group: "Logs",
      label: "Save visible logs",
      keywords: "download save export logs",
      icon: <DownloadOutlined />,
      disabled: rows.length === 0,
      action: saveLogs,
    },
    {
      id: "group.logs.toggle-view",
      group: "Logs",
      label: view === "split" ? "Show merged log view" : "Show side-by-side log view",
      keywords: "merge split side by side log view layout",
      icon: <SyncOutlined />,
      badge: view === "split" ? "split" : "merged",
      disabled: containers.length < 2,
      action: () => setView((prev) => (prev === "split" ? "merged" : "split")),
    },
  ]);

  const summary = `${rows.length} lines from ${shownSources.length} of ${containers.length} containers${
    zone ? ` · times in UTC${zoneOffset(zone)}${zoneCities(stamps, zone)}` : ""
  }`;

  const emptyText = filtered ? "No log lines match the current filter." : "Waiting for log output.";

  return (
    <div className="card">
      <LogsPanel
        sources={sources}
        rows={rows}
        counts={counts}
        searchInputProps={search.inputProps}
        searchPlaceholder="Search all containers"
        highlight={deferredSearch.highlight}
        level={level}
        setLevel={setLevel}
        tail={tail}
        setTail={setTail}
        tailOptions={TAIL_OPTIONS}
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
        showViewToggle={containers.length > 1}
        showSourceFilter
        showSourceTag
        sourceNoun="Containers"
        sourceNounLower="containers"
        hiddenSources={hidden}
        setHiddenSources={setHidden}
        canClear={allLines.length > 0}
        onClear={clear}
        actionsInMenu
        download={{
          onClick: saveLogs,
          disabled: rows.length === 0,
          title: "Save visible logs to file",
          ariaLabel: "Save logs",
          menuLabel: "Download logs",
        }}
        clearedCount={clearedCount}
        onUnclear={() => setClearedSeq(-1)}
        summary={summary}
        hint="Tip: click a timestamp to line up what every container did at that moment."
        emptyText={emptyText}
        emptySources={containers.length === 0 ? <Empty description="No containers in this project" /> : null}
      />
    </div>
  );
}
