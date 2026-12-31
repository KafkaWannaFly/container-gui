import { format } from "date-fns";
import { useDeferredValue, useMemo, useState } from "react";
import {
  ClearOutlined,
  DownloadOutlined,
  PauseCircleOutlined,
  PlayCircleOutlined,
} from "../../../components/icons";
import {
  filterLogLines,
  type LogLevelFilter,
  type LogSource,
  LogsPanel,
  zoneItems,
} from "../../../components/logs";
import { resolveZone, zoneCities, zoneOffset } from "../../../components/logs/logParse";
import { useSearch } from "../../../components/ui";
import { usePageCommands } from "../../../hooks/usePageCommands";
import { useSaveFile } from "../../../hooks/useSaveFile";
import { useSvcColor } from "../../../hooks/useSvcColor";
import { saveContainerLogs } from "../../../services/tauriApi";
import { useLogsPreferences } from "../../../stores/preferencesStore";
import { DROP_CHUNK, MAX_LINES, useContainerLogStream } from "./logs/useContainerLogStream";
import { containerName, type TabProps } from "./model";

export { zoneItems };

/**
 * Clear cut-offs per container (sort key of the last hidden line), kept
 * for the app session so re-opening the tab or re-tailing stays cleared.
 */
const clearedAt = new Map<string, string>();

const TAIL_OPTIONS = [
  { value: "100", label: "Last 100" },
  { value: "500", label: "Last 500" },
  { value: "5000", label: "Last 5000" },
  { value: "all", label: "All lines" },
];

export default function LogsTab({ ctr }: TabProps) {
  const id = ctr.Id;
  const search = useSearch();
  const deferredSearch = useDeferredValue(search);
  const svcColor = useSvcColor();
  const [level, setLevel] = useState<LogLevelFilter>("all");
  const [follow, setFollow] = useState(true);
  const { stamps, wrap, pretty, setLogs } = useLogsPreferences();
  const [tail, setTail] = useState("500");
  const [cutoff, setCutoff] = useState(() => clearedAt.get(id) ?? "");
  const save = useSaveFile();

  // Restart the stream when the container (re)starts so new output shows up.
  const startedAt = ctr.State?.StartedAt;
  const streamKey = `${id}:${tail}:${startedAt ?? ""}`;
  const { lines, ended } = useContainerLogStream(id, tail, streamKey);

  const { rows, visible, counts } = useMemo(
    () =>
      filterLogLines(lines, {
        cleared: cutoff ? (line) => line.sortKey <= cutoff : undefined,
        level,
        matches: deferredSearch.active ? (line) => deferredSearch.match(line.plain) : undefined,
      }),
    [lines, cutoff, level, deferredSearch],
  );

  const hidden = lines.length - visible.length;
  const hasJson = useMemo(() => rows.some((line) => line.json || line.jsonCandidate), [rows]);
  const zone = useMemo(() => resolveZone(stamps), [stamps]);
  const filtered = deferredSearch.active || level !== "all";
  const running = !!ctr.State?.Running;

  const sources = useMemo<LogSource[]>(() => {
    const name = containerName(ctr);
    return [{ id, label: name, color: svcColor(name) }];
  }, [id, ctr, svcColor]);

  const clear = () => {
    const last = lines[lines.length - 1]?.sortKey ?? "";
    clearedAt.set(id, last);
    setCutoff(last);
  };
  const unclear = () => {
    clearedAt.delete(id);
    setCutoff("");
  };

  const download = () =>
    void save(`${containerName(ctr)}-${format(new Date(), "yyyyMMdd-HHmmss")}.log`, (dest) =>
      saveContainerLogs(id, dest),
    );

  usePageCommands([
    {
      id: "container.logs.toggle-follow",
      group: "Logs",
      label: follow ? "Pause log following" : "Resume log following",
      keywords: "follow pause resume scroll logs",
      icon: follow ? <PauseCircleOutlined /> : <PlayCircleOutlined />,
      badge: follow ? "following" : "paused",
      action: () => setFollow((f) => !f),
    },
    {
      id: "container.logs.clear",
      group: "Logs",
      label: "Clear log view",
      keywords: "clear hide logs view",
      icon: <ClearOutlined />,
      disabled: !visible.length,
      action: clear,
    },
    {
      id: "container.logs.show-cleared",
      group: "Logs",
      label: "Show cleared log lines",
      keywords: "show restore cleared logs",
      icon: <ClearOutlined />,
      badge: hidden > 0 ? `${hidden} hidden` : undefined,
      disabled: hidden <= 0,
      action: unclear,
    },
    {
      id: "container.logs.download",
      group: "Logs",
      label: "Save container logs",
      keywords: "download save export logs",
      icon: <DownloadOutlined />,
      action: download,
    },
  ]);

  const summary = `${rows.length} lines${filtered ? ` (filtered from ${visible.length})` : ""}${
    zone ? ` · times in UTC${zoneOffset(zone)}${zoneCities(stamps, zone)}` : ""
  }${lines.length >= MAX_LINES - DROP_CHUNK ? ` · keeping the newest ${MAX_LINES} lines` : ""}`;

  const emptyText = filtered
    ? "No log lines match the current filter."
    : ended
      ? "No log output."
      : "Waiting for output.";

  const hint = ended
    ? running
      ? "Stream ended."
      : "Container is not running - showing its last output."
    : follow
      ? "Following - scroll up to pause."
      : "Paused - new lines keep arriving below.";

  return (
    <div className="card">
      <LogsPanel
        sources={sources}
        rows={rows}
        counts={counts}
        searchInputProps={search.inputProps}
        searchPlaceholder="Search in logs"
        highlight={deferredSearch.highlight}
        level={level}
        setLevel={setLevel}
        tail={tail}
        setTail={setTail}
        tailOptions={TAIL_OPTIONS}
        tailWidth={116}
        stamps={stamps}
        zone={zone}
        wrap={wrap}
        pretty={pretty}
        hasJson={hasJson}
        prettyMode="always"
        onUpdateLogs={setLogs}
        follow={follow}
        setFollow={setFollow}
        view="merged"
        setView={() => {}}
        showViewToggle={false}
        showSourceFilter={false}
        showSourceTag={false}
        sourceNoun="Containers"
        sourceNounLower="containers"
        hiddenSources={[]}
        setHiddenSources={() => {}}
        canClear={visible.length > 0}
        onClear={clear}
        download={{
          onClick: download,
          title: "Save the full log (all lines, both streams).",
          ariaLabel: "Download",
        }}
        endedError={
          ended?.error
            ? {
                title: "Logs unavailable",
                description: `${ended.error}${
                  ctr.HostConfig?.LogConfig?.Type ? ` (log driver: ${ctr.HostConfig.LogConfig.Type})` : ""
                }`,
              }
            : null
        }
        clearedCount={hidden}
        onUnclear={unclear}
        summary={summary}
        hint={hint}
        emptyText={emptyText}
      />
    </div>
  );
}
