import { type UIEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  ClearOutlined,
  PauseCircleOutlined,
  PlayCircleOutlined,
  SyncOutlined,
  WarningOutlined,
} from "../../../components/icons";
import { isPaneAtBottom, scrollPanesToBottom } from "../../../components/logs";
import { resolveZone } from "../../../components/logs/logParse";
import { useSearch } from "../../../components/ui";
import { usePageCommands } from "../../../hooks/usePageCommands";
import { useSvcColor } from "../../../hooks/useSvcColor";
import { useLogsPreferences } from "../../../stores/preferencesStore";
import type { ContainerSummary } from "../../../types/docker";
import { containerDisplayName, type GLine } from "./logs/groupLogModel";
import { GroupLogRow } from "./logs/GroupLogRow";
import { GroupLogsToolbar } from "./logs/GroupLogsToolbar";
import { GroupLogsView } from "./logs/GroupLogsView";
import { useGroupLogStream } from "./logs/useGroupLogStream";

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
  const svcColor = useSvcColor();
  const [level, setLevel] = useState("all");
  const [events, setEvents] = useState(true);
  const [view, setView] = useState("merged");
  const [follow, setFollow] = useState(true);
  const { stamps, wrap, setLogs } = useLogsPreferences();
  const [tail, setTail] = useState("500");
  const [anchor, setAnchor] = useState<string | null>(null);
  const [hidden, setHidden] = useState<string[]>(
    solo ? containers.filter((c) => c.id !== solo).map((c) => c.id) : [],
  );
  const [cleared, setCleared] = useState(0);
  const paneRef = useRef<HTMLDivElement | null>(null);

  const nameOf = useMemo(() => {
    const map = new Map<string, string>();
    for (const ctr of containers) map.set(ctr.id, containerDisplayName(ctr));
    return map;
  }, [containers]);

  const { lines, pinned } = useGroupLogStream(containers, tail, nameOf);

  const shownKeys = containers.filter((ctr) => !hidden.includes(ctr.id));
  const shownSet = useMemo(() => new Set(shownKeys.map((ctr) => ctr.id)), [shownKeys]);
  const allLines = useMemo(() => [...lines, ...pinned], [lines, pinned]);

  const rows = useMemo(
    () =>
      allLines
        .filter(
          (line) =>
            shownSet.has(line.id) &&
            (line.level === "event" ? events : level === "all" || line.level === level) &&
            search.match(line.plain),
        )
        .slice(cleared),
    [allLines, shownSet, events, level, search, cleared],
  );

  const counts = {
    info: allLines.filter((line) => line.level === "info" && shownSet.has(line.id)).length,
    warn: allLines.filter((line) => line.level === "warn" && shownSet.has(line.id)).length,
    error: allLines.filter((line) => line.level === "error" && shownSet.has(line.id)).length,
  };

  // Follow sticks to the bottom of every pane.
  useEffect(() => {
    if (!follow) return;
    scrollPanesToBottom(paneRef.current);
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- `rows` and `view` intentionally trigger auto-scroll to bottom
  }, [rows, follow, view]);

  const onPaneScroll = (event: UIEvent<HTMLDivElement>) => setFollow(isPaneAtBottom(event.currentTarget));
  const only = (id: string) => setHidden(containers.filter((ctr) => ctr.id !== id).map((ctr) => ctr.id));
  const toggleAnchor = (ts: string) => setAnchor((prev) => (prev === ts ? null : ts));
  const zone = useMemo(() => resolveZone(stamps), [stamps]);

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
      action: () => setCleared(allLines.length),
    },
    {
      id: "group.logs.toggle-events",
      group: "Logs",
      label: events ? "Hide lifecycle events" : "Show lifecycle events",
      keywords: "lifecycle events logs toggle",
      icon: <WarningOutlined />,
      badge: events ? "shown" : "hidden",
      action: () => setEvents((prev) => !prev),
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

  const renderLine = (item: GLine, withTag: boolean) => (
    <GroupLogRow
      key={item.seq}
      item={item}
      withTag={withTag}
      color={svcColor(containers.find((ctr) => ctr.id === item.id)?.composeService ?? "")}
      name={nameOf.get(item.id)}
      zone={zone}
      anchor={anchor}
      highlight={search.highlight}
      onToggleAnchor={toggleAnchor}
      onOnly={only}
    />
  );

  return (
    <div className="card">
      <GroupLogsToolbar
        searchInputProps={search.inputProps}
        level={level}
        setLevel={setLevel}
        counts={counts}
        tail={tail}
        setTail={setTail}
        stamps={stamps}
        zone={zone}
        wrap={wrap}
        onUpdateLogs={setLogs}
        follow={follow}
        onToggleFollow={() => setFollow((prev) => !prev)}
        onClear={() => setCleared(allLines.length)}
        containers={containers}
        hidden={hidden}
        setHidden={setHidden}
        nameOf={nameOf}
        events={events}
        onToggleEvents={() => setEvents((prev) => !prev)}
        view={view}
        setView={setView}
      />
      <GroupLogsView
        paneRef={paneRef}
        view={view}
        wrap={wrap}
        rows={rows}
        shownKeys={shownKeys}
        containers={containers}
        states={states}
        nameOf={nameOf}
        stamps={stamps}
        zone={zone}
        anchor={anchor}
        onClearAnchor={() => setAnchor(null)}
        onPaneScroll={onPaneScroll}
        renderLine={renderLine}
      />
    </div>
  );
}
