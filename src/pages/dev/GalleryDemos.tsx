import { Line } from "@ant-design/plots";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import { Button, Select, Tooltip } from "antd";
import { useEffect, useMemo, useRef, useState } from "react";
import ChooseEngineStep from "../../components/engineSetup/ChooseEngineStep";
import {
  CopyOutlined,
  DisconnectOutlined,
  EnterOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  SearchOutlined,
} from "../../components/icons";
import {
  filterLogLines,
  type LogLine,
  type LogLevelFilter,
  type LogSource,
  LogsPanel,
  type LogViewMode,
} from "../../components/logs";
import { parseLine } from "../../components/logs/logParse";
import type { Stamps } from "../../components/logs/logParse";
import { Mono, SearchInput, StateDot, useSearch } from "../../components/ui";
import { useSvcColor } from "../../hooks/useSvcColor";
import { buildTermTheme } from "../../lib/termTheme";
import { useAppearanceStore } from "../../stores/appearanceStore";
import { makeContainer } from "../../test/fixtures/docker";
import { getTheme } from "../../theme/antdTheme";
import {
  formatBytes,
  formatRate,
  type ContainerInspect,
  type ContainerSummary,
  type FileContent,
  type FsEntry,
  type ImageInspect,
  type InstallEngine,
  type WslDistro,
} from "../../types/docker";
import type { KubeSnapshot } from "../../types/kubernetes";
import { cheatSheet } from "../containers/detail/cheatsheet";
import EnvTab from "../containers/detail/EnvTab";
import { FileNameCell } from "../containers/detail/files/FileBadges";
import { FilePreviewPane } from "../containers/detail/files/FilePreviewPane";
import { FileMetaBar, FileToolbar } from "../containers/detail/files/FileToolbar";
import { FileTreePane } from "../containers/detail/files/FileTreePane";
import type { DirState, Opened } from "../containers/detail/files/model";
import { ContainerFilter } from "../containers/group/components";
import DependencyGraph from "../containers/group/DependencyGraph";
import { containerDisplayName } from "../containers/group/logs/groupLogModel";
import { svcColor, type ServiceInfo, type ServiceState } from "../containers/group/model";
import KubeTree from "../kubernetes/KubeTree";
import type { KubeSelection } from "../kubernetes/model";

/* ------------------------------ logs ------------------------------ */

const LOG_BASE = Date.UTC(2026, 0, 15, 9, 30, 0);

function makeLine(
  seq: number,
  sourceId: string,
  level: LogLine["level"],
  text: string,
  stream: "stdout" | "stderr" = "stdout",
  offsetMs = seq * 1000,
): LogLine {
  const ts = new Date(LOG_BASE + offsetMs).toISOString();
  const parsed = parseLine({ ts, stream, text }, seq);
  return { ...parsed, sourceId, level };
}

const LOG_LINES: LogLine[] = [
  makeLine(1, "demo-web", "info", "\x1b[36mStarting development server...\x1b[0m"),
  makeLine(2, "demo-web", "info", "Loading configuration from /app/config/default.yaml"),
  makeLine(3, "demo-web", "debug", "Connected to database at postgres://db:5432/app"),
  makeLine(4, "demo-web", "info", "\x1b[32mServer listening on http://0.0.0.0:8080\x1b[0m"),
  makeLine(5, "demo-web", "warn", "Cache warmup took 1.8s (expected under 1s)"),
  makeLine(6, "demo-web", "info", "GET /api/health 200 3ms"),
  makeLine(7, "demo-web", "error", "POST /api/orders 500 - upstream timeout after 3000ms", "stderr"),
  makeLine(8, "demo-web", "info", "GET /api/orders 200 18ms"),
  makeLine(
    9,
    "demo-web",
    "info",
    JSON.stringify({
      level: "info",
      msg: "request completed",
      method: "GET",
      path: "/api/health",
      status: 200,
      duration_ms: 3,
    }),
  ),
];

const LOG_TAIL_OPTIONS = [
  { value: "100", label: "Last 100" },
  { value: "500", label: "Last 500" },
  { value: "5000", label: "Last 5000" },
  { value: "all", label: "All lines" },
];

export function LogsDemo() {
  const search = useSearch();
  const svcColorOf = useSvcColor();
  const [level, setLevel] = useState<LogLevelFilter>("all");
  const [tail, setTail] = useState("500");
  const [follow, setFollow] = useState(true);
  const [stamps, setStamps] = useState<Stamps>("UTC");
  const [wrap, setWrap] = useState(true);
  const [pretty, setPretty] = useState(true);
  const [clearedSeq, setClearedSeq] = useState(-1);
  const zone = stamps === "off" ? null : "UTC";
  const sources = useMemo<LogSource[]>(
    () => [{ id: "demo-web", label: "demo-web-1", color: svcColorOf("web") }],
    [svcColorOf],
  );
  const { rows, counts } = useMemo(
    () =>
      filterLogLines(LOG_LINES, {
        cleared: (line) => clearedSeq >= 0 && line.seq <= clearedSeq,
        level,
        matches: (line) => search.match(line.plain),
      }),
    [clearedSeq, level, search],
  );
  const clearedCount = LOG_LINES.filter((line) => clearedSeq >= 0 && line.seq <= clearedSeq).length;

  return (
    <div className="card">
      <LogsPanel
        sources={sources}
        rows={rows}
        counts={counts}
        searchInputProps={search.inputProps}
        searchPlaceholder="Search in logs"
        highlight={search.highlight}
        level={level}
        setLevel={setLevel}
        tail={tail}
        setTail={setTail}
        tailOptions={LOG_TAIL_OPTIONS}
        tailWidth={116}
        stamps={stamps}
        zone={zone}
        wrap={wrap}
        pretty={pretty}
        hasJson={false}
        prettyMode="always"
        onUpdateLogs={(patch) => {
          if (patch.stamps) setStamps(patch.stamps);
          if (patch.wrap !== undefined) setWrap(patch.wrap);
          if (patch.pretty !== undefined) setPretty(patch.pretty);
        }}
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
        canClear={rows.length > 0}
        onClear={() => setClearedSeq(LOG_LINES[LOG_LINES.length - 1]?.seq ?? -1)}
        download={{ onClick: () => {}, title: "Save the full log", ariaLabel: "Download" }}
        clearedCount={clearedCount}
        onUnclear={() => setClearedSeq(-1)}
        summary={`${rows.length} lines`}
        hint={follow ? "Following - scroll up to pause." : "Paused - new lines keep arriving below."}
        emptyText="No log lines match the current filter."
      />
    </div>
  );
}

/* ------------------------------ group logs ------------------------------ */

const GROUP_CONTAINERS: ContainerSummary[] = [
  makeContainer({ id: "demo-web", names: ["/demo-web-1"], composeService: "web", state: "running" }),
  makeContainer({ id: "demo-api", names: ["/demo-api-1"], composeService: "api", state: "running" }),
  makeContainer({ id: "demo-db", names: ["/demo-db-1"], composeService: "db", state: "running" }),
];

const GROUP_LINES: LogLine[] = [
  makeLine(
    1,
    "demo-db",
    "info",
    "\x1b[32mDatabase system is ready to accept connections\x1b[0m",
    "stdout",
    500,
  ),
  makeLine(2, "demo-web", "info", "Starting nginx...", "stdout", 1000),
  makeLine(3, "demo-api", "info", "Connected to database at postgres://db:5432/app", "stdout", 1500),
  { ...makeLine(4, "demo-web", "info", "demo-web-1: start", "stdout", 2000), level: "event", event: true },
  makeLine(5, "demo-api", "info", "API server listening on :3000", "stdout", 2500),
  makeLine(6, "demo-web", "info", "GET /api/health 200 3ms", "stdout", 3000),
  makeLine(7, "demo-db", "debug", "checkpoint complete: wrote 3 buffers", "stdout", 3500),
  makeLine(8, "demo-api", "warn", "Slow query on orders took 1.8s", "stdout", 4000),
  makeLine(9, "demo-web", "error", "POST /api/orders 500 - upstream timeout", "stderr", 4500),
  makeLine(10, "demo-api", "error", "Unhandled rejection: connection reset", "stderr", 5000),
  makeLine(11, "demo-db", "info", "autovacuum launcher started", "stdout", 5500),
  makeLine(12, "demo-api", "info", "GET /api/orders 200 18ms", "stdout", 6000),
  makeLine(
    13,
    "demo-api",
    "info",
    JSON.stringify({
      level: "info",
      msg: "request completed",
      method: "POST",
      path: "/api/orders",
      status: 201,
      duration_ms: 27,
    }),
    "stdout",
    6500,
  ),
];

const GROUP_TAIL_OPTIONS = [
  { value: "100", label: "Last 100 / ctr" },
  { value: "500", label: "Last 500 / ctr" },
  { value: "since", label: "Since last up" },
  { value: "all", label: "All lines" },
];

export function GroupLogsDemo() {
  const search = useSearch();
  const svcColorOf = useSvcColor();
  const [level, setLevel] = useState<LogLevelFilter>("all");
  const [view, setView] = useState<LogViewMode>("merged");
  const [follow, setFollow] = useState(true);
  const [stamps, setStamps] = useState<Stamps>("UTC");
  const [wrap, setWrap] = useState(true);
  const [pretty, setPretty] = useState(true);
  const [tail, setTail] = useState("500");
  const [hidden, setHidden] = useState<string[]>([]);
  const [eventsEnabled, setEventsEnabled] = useState(true);
  const [clearedSeq, setClearedSeq] = useState(-1);
  const zone = stamps === "off" ? null : "UTC";
  const sources = useMemo<LogSource[]>(
    () =>
      GROUP_CONTAINERS.map((ctr) => ({
        id: ctr.id,
        label: containerDisplayName(ctr),
        secondary: ctr.composeService ?? null,
        color: svcColorOf(ctr.composeService ?? ""),
        state: ctr.state,
      })),
    [svcColorOf],
  );
  const hiddenSet = useMemo(() => new Set(hidden), [hidden]);
  const shownSources = sources.filter((src) => !hiddenSet.has(src.id));
  const { rows, counts } = useMemo(
    () =>
      filterLogLines(GROUP_LINES, {
        hidden: hiddenSet,
        cleared: (line) => clearedSeq >= 0 && line.seq <= clearedSeq,
        level,
        matches: (line) => search.match(line.plain),
      }),
    [hiddenSet, clearedSeq, level, search],
  );
  const clearedCount = GROUP_LINES.filter((line) => clearedSeq >= 0 && line.seq <= clearedSeq).length;
  const filtered = search.active || level !== "all" || hidden.length > 0 || clearedSeq >= 0;

  return (
    <div className="card">
      <LogsPanel
        sources={sources}
        rows={rows}
        counts={counts}
        searchInputProps={search.inputProps}
        searchPlaceholder="Search all containers"
        highlight={search.highlight}
        level={level}
        setLevel={setLevel}
        tail={tail}
        setTail={setTail}
        tailOptions={GROUP_TAIL_OPTIONS}
        stamps={stamps}
        zone={zone}
        wrap={wrap}
        pretty={pretty}
        hasJson={false}
        prettyMode="always"
        onUpdateLogs={(patch) => {
          if (patch.stamps) setStamps(patch.stamps);
          if (patch.wrap !== undefined) setWrap(patch.wrap);
          if (patch.pretty !== undefined) setPretty(patch.pretty);
        }}
        follow={follow}
        setFollow={setFollow}
        view={view}
        setView={setView}
        showViewToggle
        showSourceFilter
        showSourceTag
        events={{
          enabled: eventsEnabled,
          onToggle: () => setEventsEnabled((value) => !value),
        }}
        sourceNoun="Containers"
        sourceNounLower="containers"
        hiddenSources={hidden}
        setHiddenSources={setHidden}
        canClear={GROUP_LINES.length > 0}
        onClear={() => setClearedSeq(GROUP_LINES[GROUP_LINES.length - 1]?.seq ?? -1)}
        actionsInMenu
        download={{
          onClick: () => {},
          title: "Save visible logs to file",
          ariaLabel: "Save logs",
          menuLabel: "Download logs",
        }}
        clearedCount={clearedCount}
        onUnclear={() => setClearedSeq(-1)}
        summary={`${rows.length} lines from ${shownSources.length} of ${sources.length} containers`}
        hint="Tip: click a timestamp to line up what every container did at that moment."
        emptyText={filtered ? "No log lines match the current filter." : "Waiting for log output."}
      />
    </div>
  );
}
/* ------------------------------ files ------------------------------ */

const fsEntry = (name: string, kind: FsEntry["kind"], extra: Partial<FsEntry> = {}): FsEntry => ({
  name,
  kind,
  size: kind === "dir" ? 4096 : 512,
  mode: kind === "dir" ? "drwxr-xr-x" : "-rw-r--r--",
  owner: "root:root",
  mtime: 1768470000,
  target: null,
  ...extra,
});

const NGINX_CONF = `user  nginx;
worker_processes  auto;

error_log  /var/log/nginx/error.log notice;
pid        /var/run/nginx.pid;

events {
    worker_connections  1024;
}

http {
    include       /etc/nginx/mime.types;
    default_type  application/octet-stream;

    sendfile        on;
    keepalive_timeout  65;

    include /etc/nginx/conf.d/*.conf;
}
`;

const FS_FILE: FileContent = {
  path: "/etc/nginx/nginx.conf",
  kind: "file",
  size: NGINX_CONF.length,
  mode: "-rw-r--r--",
  mtime: 1768470000,
  linkTarget: null,
  content: NGINX_CONF,
  binary: false,
  truncated: false,
};

const FS_DIRS: Record<string, DirState> = {
  "/": {
    listing: {
      entries: [
        fsEntry("etc", "dir"),
        fsEntry("var", "dir"),
        fsEntry("app", "dir"),
        fsEntry("docker-entrypoint.sh", "file", { size: 1604, mode: "-rwxr-xr-x" }),
      ],
      truncated: false,
    },
    loading: false,
    limit: 1000,
  },
  "/etc": {
    listing: {
      entries: [
        fsEntry("nginx", "dir"),
        fsEntry("hosts", "file", { size: 174 }),
        fsEntry("os-release", "link", { size: 21, target: "/usr/lib/os-release" }),
      ],
      truncated: false,
    },
    loading: false,
    limit: 1000,
  },
  "/etc/nginx": {
    listing: {
      entries: [
        fsEntry("conf.d", "dir"),
        fsEntry("mime.types", "file", { size: 5349 }),
        fsEntry("nginx.conf", "file", { size: NGINX_CONF.length }),
      ],
      truncated: false,
    },
    loading: false,
    limit: 1000,
  },
};

export function FilesDemo() {
  const search = useSearch();
  const [expanded, setExpanded] = useState(["/", "/etc", "/etc/nginx"]);
  const openPath = "/etc/nginx/nginx.conf";
  const opened: Opened = { kind: "content", path: openPath, chain: [], file: FS_FILE };
  const [wrap, setWrap] = useState(false);

  return (
    <div className="card">
      <div className="fs panel">
        <FileTreePane
          running
          dirs={FS_DIRS}
          showHidden={false}
          expanded={expanded}
          loadedKeys={Object.keys(FS_DIRS)}
          selectedPath={openPath}
          onExpand={setExpanded}
          onLoadDir={() => {}}
          onVisit={() => {}}
          renderName={(path, entry) => (
            <FileNameCell
              path={path}
              entry={entry}
              inTree
              mount={undefined}
              diff={undefined}
              changedDirs={new Set()}
            />
          )}
          renderMenu={() => null}
        />
        <div className="fs-main">
          <FileToolbar
            cwd="/"
            open={openPath}
            shownPath={openPath}
            file={FS_FILE}
            wrap={wrap}
            showHidden={false}
            searchInputProps={search.inputProps}
            onGo={() => {}}
            onSetFiles={(patch) => {
              if (patch.wrap !== undefined) setWrap(patch.wrap);
            }}
            onDownload={() => {}}
            onRefresh={() => {}}
          />
          <FileMetaBar
            file={FS_FILE}
            data={opened}
            linked={null}
            lineCount={NGINX_CONF.split("\n").length}
            lang="nginx"
            diff={undefined}
            mount={undefined}
            onVisit={() => {}}
          />
          <div className="fs-body">
            <FilePreviewPane
              open={openPath}
              isLoading={false}
              error={null}
              data={opened}
              masked={false}
              lang="nginx"
              wrap={wrap}
              onOpenTab={() => {}}
              onReveal={() => {}}
              onDownload={() => {}}
            />
          </div>
        </div>
      </div>
      <div className="toolbar" style={{ marginTop: 10 }}>
        <span className="dim" style={{ fontSize: 12 }}>
          <Mono>docker cp demo:/etc/nginx/nginx.conf .</Mono>
        </span>
        <span className="spacer" />
        <span className="dim" style={{ fontSize: 12 }}>
          Read-only - 2 paths differ from the image
        </span>
      </div>
    </div>
  );
}

/* ------------------------------ monitor ------------------------------ */

type ChartPoint = { time: Date; name: string; value: number };

const clock = (d: Date) =>
  d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });

const CHART_POINTS = 30;
const CHART_STEP = 30_000;
const CHART_END = Math.floor(Date.now() / 1000) * 1000;

function series(fn: (i: number) => number): ChartPoint[] {
  return Array.from({ length: CHART_POINTS }, (_, i) => ({
    time: new Date(CHART_END - (CHART_POINTS - 1 - i) * CHART_STEP),
    name: "web",
    value: fn(i),
  }));
}

const CPU_ROWS = series((i) => 0.18 + Math.sin(i / 3) * 0.06 + (i > 20 ? 0.08 : 0));
const MEM_ROWS = series((i) => 118 * 1024 * 1024 + i * 420 * 1024);
const NET_ROWS = series((i) => 42 * 1024 + Math.abs(Math.sin(i / 4)) * 36 * 1024);

function ChartCard({
  title,
  rows,
  format,
  floor,
  total,
}: {
  title: string;
  rows: ChartPoint[];
  format: (v: number) => string;
  floor: number;
  total: number;
}) {
  const theme = useAppearanceStore((state) => getTheme(state.themeId));
  const color = svcColor("web", theme.mode);
  const peak = rows.reduce((max, row) => Math.max(max, row.value), 0);
  const y = peak < floor ? { domainMin: 0, domainMax: floor } : { domainMin: 0, nice: true };

  return (
    <div className="card mon-card">
      <div className="mon-head">
        <h3 className="section-title">{title}</h3>
        <span className="mono mon-now">
          {format(total)}
          <small>now</small>
        </span>
      </div>
      <Line
        data={rows}
        height={180}
        autoFit
        animate={false}
        xField="time"
        yField="value"
        colorField="name"
        legend={false}
        theme={{
          type: theme.mode === "dark" ? "classicDark" : "classic",
          view: { viewFill: "transparent" },
        }}
        scale={{ color: { domain: ["web"], range: [color] }, y }}
        style={{ lineWidth: 1.5 }}
        axis={{
          x: {
            title: false,
            labelFormatter: (d: Date) => clock(d).slice(0, 5),
            labelFill: theme.palette.fog,
            labelFontFamily: theme.fonts.mono,
            labelFontSize: 12,
            line: false,
            tick: false,
          },
          y: {
            title: false,
            labelFormatter: (v: number) => format(v),
            labelFill: theme.palette.fog,
            labelFontFamily: theme.fonts.mono,
            labelFontSize: 12,
            grid: true,
            gridStroke: theme.palette.graphite,
            gridStrokeOpacity: 1,
            gridLineDash: [0, 0],
            tick: false,
          },
        }}
        tooltip={{
          title: (d: ChartPoint) => clock(d.time),
          items: [{ channel: "y", valueFormatter: (v: number) => format(v) }],
        }}
      />
    </div>
  );
}

export function MonitorDemo() {
  return (
    <div className="mon-grid">
      <ChartCard
        title="CPU"
        rows={CPU_ROWS}
        format={(v) => `${v.toFixed(2)} cpu`}
        floor={0.1}
        total={CPU_ROWS[CPU_ROWS.length - 1]?.value ?? 0}
      />
      <ChartCard
        title="Memory"
        rows={MEM_ROWS}
        format={(v) => (v > 0 ? formatBytes(v) : "0 B")}
        floor={1024 * 1024}
        total={MEM_ROWS[MEM_ROWS.length - 1]?.value ?? 0}
      />
      <ChartCard
        title="Network received"
        rows={NET_ROWS}
        format={formatRate}
        floor={1024}
        total={NET_ROWS[NET_ROWS.length - 1]?.value ?? 0}
      />
    </div>
  );
}

/* ------------------------------ exec ------------------------------ */

function TerminalPane() {
  const hostRef = useRef<HTMLDivElement>(null);
  const theme = useAppearanceStore((state) => getTheme(state.themeId));
  const termTheme = useMemo(() => buildTermTheme(theme.palette), [theme.palette]);
  const font = theme.fonts.mono;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const term = new Terminal({
      theme: termTheme,
      fontFamily: font,
      fontSize: 12,
      lineHeight: 1.25,
      cursorBlink: true,
      scrollback: 5000,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host);
    fit.fit();
    term.write(
      [
        "\x1b[32mroot@web-7d9f:\x1b[34m/app\x1b[0m# ls -la\r\n",
        "total 16\r\n",
        "drwxr-xr-x 1 root root 4096 Jan 15 09:30 \x1b[34m.\x1b[0m\r\n",
        "drwxr-xr-x 1 root root 4096 Jan 15 09:30 \x1b[34m..\x1b[0m\r\n",
        "-rw-r--r-- 1 root root  812 Jan 15 09:30 package.json\r\n",
        "-rw-r--r-- 1 root root 1462 Jan 15 09:30 server.ts\r\n",
        "\r\n\x1b[32mroot@web-7d9f:\x1b[34m/app\x1b[0m# curl -s localhost:8080/api/health\r\n",
        '{"status":"ok","uptime":8421}\r\n',
        "\r\n\x1b[32mroot@web-7d9f:\x1b[34m/app\x1b[0m# \x1b[?25h",
      ].join(""),
    );
    const observer = new ResizeObserver(() => fit.fit());
    observer.observe(host);
    return () => {
      observer.disconnect();
      term.dispose();
    };
  }, [termTheme, font]);

  return <div className="term-host panel" ref={hostRef} />;
}

export function ExecDemo() {
  const [showSheet, setShowSheet] = useState(true);
  const search = useSearch();
  const groups = useMemo(
    () =>
      cheatSheet("alpine")
        .map((g) => ({ ...g, items: g.items.filter((c) => search.matchAny(c.cmd, c.desc)) }))
        .filter((g) => g.items.length)
        .slice(0, 2),
    [search],
  );

  return (
    <div className="card">
      <div className="toolbar" style={{ marginBottom: 12 }}>
        <span className="label" style={{ margin: 0 }}>
          Shell
        </span>
        <Select value="/bin/sh" style={{ width: 130 }} options={[{ value: "/bin/sh", label: "/bin/sh" }]} />
        <span className="label" style={{ margin: "0 0 0 8px" }}>
          User
        </span>
        <Select value="root" style={{ width: 130 }} options={[{ value: "root", label: "root" }]} />
        <span className="spacer" />
        <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
          <StateDot state="running" size={7} />
          <span className="mono dim">attached</span>
        </span>
        <Button danger icon={<DisconnectOutlined />}>
          Disconnect
        </Button>
        <Tooltip title={showSheet ? "Hide cheat sheet" : "Show cheat sheet"}>
          <Button
            aria-label="Toggle cheat sheet"
            icon={showSheet ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
            onClick={() => setShowSheet((v) => !v)}
          />
        </Tooltip>
      </div>
      <div className={`exec-wrap${showSheet ? " with-sheet" : ""}`}>
        <TerminalPane />
        {showSheet ? (
          <aside className="sheet panel">
            <SearchInput
              {...search.inputProps}
              size="small"
              placeholder="Filter commands"
              prefix={<SearchOutlined style={{ color: "var(--ash)" }} />}
            />
            <div className="sheet-body">
              {groups.map((group) => (
                <div key={group.title} className="sheet-group">
                  <div className="sheet-title">{group.title}</div>
                  {group.items.map((item) => (
                    <div key={item.cmd} className="sheet-item">
                      <div className="sheet-cmd">
                        <Mono>{item.cmd}</Mono>
                        <span className="sheet-actions">
                          <Tooltip title="Type into the terminal (not run)">
                            <Button
                              type="text"
                              size="small"
                              aria-label={`Insert ${item.cmd}`}
                              icon={<EnterOutlined />}
                            />
                          </Tooltip>
                          <Tooltip title="Copy">
                            <Button
                              type="text"
                              size="small"
                              aria-label={`Copy ${item.cmd}`}
                              icon={<CopyOutlined />}
                            />
                          </Tooltip>
                        </span>
                      </div>
                      <div className="sheet-desc">{item.desc}</div>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </aside>
        ) : null}
      </div>
      <div className="toolbar" style={{ marginTop: 10 }}>
        <span className="dim" style={{ fontSize: 12 }}>
          <Mono>docker exec -it web /bin/sh</Mono>
        </span>
        <span className="spacer" />
        <span className="dim" style={{ fontSize: 12 }}>
          Changes you make inside the container are lost when it is recreated.
        </span>
      </div>
    </div>
  );
}

/* ------------------------------ dependency graph ------------------------------ */

const DEMO_SERVICES: ServiceInfo[] = [
  {
    name: "web",
    config: { image: "nginx" },
    profiles: [],
    dependsOn: [{ on: "api", cond: "started" }],
    replicas: 2,
    scalable: true,
    hasHealthcheck: true,
  },
  {
    name: "worker",
    config: { image: "worker" },
    profiles: ["jobs"],
    dependsOn: [
      { on: "db", cond: "healthy" },
      { on: "cache", cond: "started" },
    ],
    replicas: 1,
    scalable: true,
    hasHealthcheck: false,
  },
  {
    name: "api",
    config: { image: "api" },
    profiles: [],
    dependsOn: [
      { on: "db", cond: "healthy" },
      { on: "cache", cond: "started" },
    ],
    replicas: 2,
    scalable: true,
    hasHealthcheck: true,
  },
  {
    name: "db",
    config: { image: "postgres:17" },
    profiles: [],
    dependsOn: [],
    replicas: 1,
    scalable: false,
    hasHealthcheck: true,
  },
  {
    name: "cache",
    config: { image: "redis:7" },
    profiles: [],
    dependsOn: [],
    replicas: 1,
    scalable: false,
    hasHealthcheck: true,
  },
];

const DEMO_STATES = new Map<string, ServiceState>([
  ["web", "running"],
  ["api", "running"],
  ["worker", "exited"],
  ["db", "running"],
  ["cache", "partial"],
]);

export function DependenciesDemo() {
  return <DependencyGraph services={DEMO_SERVICES} states={DEMO_STATES} onPick={() => {}} />;
}

/* ------------------------------ env vars ------------------------------ */

const DEMO_CONTAINER = {
  Id: "demo-container",
  Name: "/web",
  Config: {
    Image: "nginx:1.27",
    Env: [
      "PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
      "NGINX_VERSION=1.27.0",
      "APP_ENV=production",
      "LOG_LEVEL=info",
      "DATABASE_URL=postgres://app:secret@db:5432/app",
      "API_TOKEN=sk_live_1234567890",
      "EMPTY_VALUE=",
    ],
    Cmd: ["nginx", "-g", "daemon off;"],
    Labels: {
      "com.docker.compose.project": "demo",
      "com.docker.compose.service": "web",
    },
  },
  State: { Running: true },
} as unknown as ContainerInspect;

const DEMO_IMAGE = {
  Config: {
    Env: ["PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin", "NGINX_VERSION=1.27.0"],
  },
} as unknown as ImageInspect;

export function EnvDemo() {
  return <EnvTab ctr={DEMO_CONTAINER} image={DEMO_IMAGE} onCopy={() => {}} onOpenTab={() => {}} />;
}

/* ------------------------------ engine setup choice ------------------------------ */

const DEMO_DISTROS: WslDistro[] = [
  { name: "Ubuntu-24.04", state: "Running", version: 2, hasDocker: false },
  { name: "Debian", state: "Stopped", version: 2, hasDocker: true },
];

export function ChooseEngineDemo() {
  const [engine, setEngine] = useState<InstallEngine>("podman");
  const [dockerTarget, setDockerTarget] = useState("new");
  return (
    <div className="card">
      <ChooseEngineStep
        engine={engine}
        dockerTarget={dockerTarget}
        localDistros={DEMO_DISTROS}
        popularDistros={["Ubuntu-24.04", "Debian"]}
        onSelectEngine={setEngine}
        onDockerTargetChange={setDockerTarget}
      />
    </div>
  );
}

/* ------------------------------ container filter chip ------------------------------ */

export function ContainerFilterDemo() {
  const [hidden, setHidden] = useState<string[]>(["demo-db"]);
  const svcColorOf = useSvcColor();
  return (
    <div className="card">
      <div className="toolbar">
        <ContainerFilter
          containers={GROUP_CONTAINERS}
          hidden={hidden}
          setHidden={setHidden}
          nameOf={(ctr) => containerDisplayName(ctr)}
          colorOf={(ctr) => svcColorOf(ctr.composeService ?? "")}
        />
        <span className="dim" style={{ fontSize: 12 }}>
          Click the chip to check row Checkboxes and the inline &quot;only&quot; link buttons
        </span>
      </div>
    </div>
  );
}

/* ------------------------------ kubernetes tree ------------------------------ */

export function KubeTreeDemo({ snapshot }: { snapshot: KubeSnapshot }) {
  const search = useSearch();
  const initialExpanded = useMemo(() => {
    const ids = new Set<string>();
    for (const node of snapshot.nodes) {
      if (node.kind === "Deployment" || node.kind === "ReplicaSet") ids.add(`w:${node.id}`);
      if (node.kind === "Pod") ids.add(`p:${node.id}`);
    }
    return ids;
  }, [snapshot.nodes]);
  const [expanded, setExpanded] = useState<Set<string>>(initialExpanded);
  const selectedPod =
    snapshot.nodes.find((n) => n.kind === "Pod" && (n.containers?.length ?? 0) > 0) ??
    snapshot.nodes.find((n) => n.kind === "Pod");
  const [selected, setSelected] = useState<KubeSelection | null>(
    selectedPod ? { id: selectedPod.id, container: null } : null,
  );

  return (
    <div className="card">
      <div className="panel" style={{ position: "relative", height: 260 }}>
        <KubeTree
          snapshot={snapshot}
          namespaces={snapshot.namespaces}
          grouped={false}
          search={search}
          selected={selected}
          expanded={expanded}
          onToggle={(key) =>
            setExpanded((prev) => {
              const next = new Set(prev);
              if (next.has(key)) next.delete(key);
              else next.add(key);
              return next;
            })
          }
          onSelect={setSelected}
          onOpen={() => {}}
        />
      </div>
    </div>
  );
}
