import { Alert } from "antd";
import { format } from "date-fns";
import { useEffect, useMemo, useRef, useState } from "react";
import { Virtuoso, type VirtuosoHandle } from "react-virtuoso";
import {
  ClearOutlined,
  DownloadOutlined,
  PauseCircleOutlined,
  PlayCircleOutlined,
} from "../../../components/icons";
import {
  type Level,
  type ParsedLine,
  resolveZone,
  zoneCities,
  zoneOffset,
} from "../../../components/logs/logParse";
import { useSearch } from "../../../components/ui";
import { usePageCommands } from "../../../hooks/usePageCommands";
import { useSaveFile } from "../../../hooks/useSaveFile";
import { saveContainerLogs } from "../../../services/tauriApi";
import { useLogsPreferences } from "../../../stores/preferencesStore";
import { ContainerLogRow, type ContainerRowOptions } from "./logs/ContainerLogRow";
import { type ContainerLevelFilter, ContainerLogsToolbar } from "./logs/ContainerLogsToolbar";
import { DROP_CHUNK, MAX_LINES, useContainerLogStream } from "./logs/useContainerLogStream";
import { containerName, type TabProps } from "./model";

export { zoneItems } from "../../../components/logs";

/**
 * Clear cut-offs per container (sort key of the last hidden line), kept
 * for the app session so re-opening the tab or re-tailing stays cleared.
 */
const clearedAt = new Map<string, string>();

export default function LogsTab({ ctr }: TabProps) {
  const id = ctr.Id;
  const search = useSearch();
  const [level, setLevel] = useState<ContainerLevelFilter>("all");
  const [follow, setFollow] = useState(true);
  const { stamps, wrap, pretty, setLogs } = useLogsPreferences();
  const [tail, setTail] = useState("500");
  const [cutoff, setCutoff] = useState(() => clearedAt.get(id) ?? "");
  const listRef = useRef<VirtuosoHandle>(null);
  const save = useSaveFile();

  // Restart the stream when the container (re)starts so new output shows up.
  const startedAt = ctr.State?.StartedAt;
  const streamKey = `${id}:${tail}:${startedAt ?? ""}`;
  const { lines, ended } = useContainerLogStream(id, tail, streamKey);

  const { rows, visible, counts } = useMemo(() => {
    const levelCounts: Record<Level, number> = { debug: 0, info: 0, warn: 0, error: 0 };
    const visibleLines: ParsedLine[] = [];
    for (const line of lines) {
      if (cutoff && line.sortKey <= cutoff) continue;
      levelCounts[line.level] += 1;
      visibleLines.push(line);
    }
    const filteredRows = visibleLines.filter(
      (line) => (level === "all" || line.level === level) && search.match(line.plain),
    );
    return { rows: filteredRows, visible: visibleLines, counts: levelCounts };
  }, [lines, search, level, cutoff]);

  const hidden = lines.length - visible.length;
  const hasJson = useMemo(() => rows.some((line) => line.json), [rows]);

  // Turning Follow back on jumps to the newest line.
  useEffect(() => {
    if (follow) listRef.current?.scrollToIndex({ index: "LAST" });
  }, [follow]);

  const clear = () => {
    const last = lines[lines.length - 1]?.sortKey ?? "";
    clearedAt.set(id, last);
    setCutoff(last);
  };
  const unclear = () => {
    clearedAt.delete(id);
    setCutoff("");
  };

  const zone = useMemo(() => resolveZone(stamps), [stamps]);
  const opts: ContainerRowOptions = { zone, pretty, highlight: search.highlight };
  const filtered = search.active || level !== "all";
  const running = !!ctr.State?.Running;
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

  return (
    <div className="card">
      <ContainerLogsToolbar
        searchInputProps={search.inputProps}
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
        onToggleFollow={() => setFollow((f) => !f)}
        canClear={visible.length > 0}
        onClear={clear}
        onDownload={download}
      />

      {ended?.error ? (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          title="Logs unavailable"
          description={`${ended.error}${
            ctr.HostConfig?.LogConfig?.Type ? ` (log driver: ${ctr.HostConfig.LogConfig.Type})` : ""
          }`}
        />
      ) : null}

      <div className={`log-view panel${wrap ? "" : " nowrap"}`} role="log" aria-live="off">
        {hidden > 0 ? (
          <div className="dim lg-hidden">
            {hidden} earlier line{hidden === 1 ? "" : "s"} hidden by Clear ·{" "}
            <button type="button" className="link-btn" onClick={unclear}>
              Show
            </button>
          </div>
        ) : null}
        {rows.length === 0 ? (
          <span className="dim">
            {filtered
              ? "No log lines match the current filter."
              : ended
                ? "No log output."
                : "Waiting for output…"}
          </span>
        ) : (
          <Virtuoso
            ref={listRef}
            className="lg-list"
            data={rows}
            computeItemKey={(_, line) => line.seq}
            initialTopMostItemIndex={rows.length - 1}
            followOutput={follow ? "auto" : false}
            atBottomStateChange={setFollow}
            itemContent={(_, line) => <ContainerLogRow line={line} opts={opts} />}
          />
        )}
      </div>

      <div className="toolbar" style={{ marginTop: 10 }}>
        <span className="dim" style={{ fontSize: 12 }}>
          {rows.length} lines{filtered ? ` (filtered from ${visible.length})` : ""}
          {zone ? ` · times in UTC${zoneOffset(zone)}${zoneCities(stamps, zone)}` : ""}
          {lines.length >= MAX_LINES - DROP_CHUNK ? ` · keeping the newest ${MAX_LINES} lines` : ""}
        </span>
        <span className="spacer" />
        <span className="dim" style={{ fontSize: 12 }}>
          {ended
            ? running
              ? "Stream ended."
              : "Container is not running — showing its last output."
            : follow
              ? "Following — scroll up to pause."
              : "Paused — new lines keep arriving below."}
        </span>
      </div>
    </div>
  );
}
