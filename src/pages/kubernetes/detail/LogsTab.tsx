import { Alert, Button, Checkbox, Dropdown, Empty, type MenuProps, Segmented, Select, Tooltip } from "antd";
import { format } from "date-fns";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Virtuoso, type VirtuosoHandle } from "react-virtuoso";
import { AnsiText } from "../../../components/AnsiText";
import {
  ClearOutlined,
  DownloadOutlined,
  DownOutlined,
  EyeOutlined,
  SearchOutlined,
  VerticalAlignBottomOutlined,
} from "../../../components/icons";
import { SearchInput, StateDot, useSearch } from "../../../components/ui";
import { useSaveFile } from "../../../hooks/useSaveFile";
import { saveTextToFile, streamKubeLogs } from "../../../services/tauriApi";
import { useLogsPreferences } from "../../../stores/preferencesStore";
import { middleEllipsis } from "../../../types/docker";
import type { KubePodLogTarget } from "../../../types/kubernetes";
import {
  formatStamp,
  formatTimestamp,
  type Level,
  type ParsedLine,
  parseLine,
  resolveZone,
  type Stamps,
  stampsLabelOf,
  TZ_PREFIX,
  zoneCities,
  zoneOffset,
} from "../../containers/detail/logParse";
import { zoneItems } from "../../containers/detail/LogsTab";
import { stateColor } from "../model";
import { asArray, asRecord, asString, type KubeDetailTabProps } from "./types";

const MAX_LINES = 20_000;
const DROP_CHUNK = 2_000;
const MAX_WORKLOAD_PODS = 12;

const SOURCE_PALETTE = [
  "var(--teal)",
  "var(--lav)",
  "var(--amber)",
  "var(--green)",
  "var(--coral)",
  "var(--violet)",
];

type LevelFilter = "all" | Level;
type ViewMode = "merged" | "split";

interface KubeParsedLine extends ParsedLine {
  pod: string;
  container: string;
  sourceKey: string;
  sourceLabel: string;
  tsMs: number | null;
}

interface LogSource extends KubePodLogTarget {
  key: string;
  label: string;
  secondary: string | null;
  state: string;
  color: string;
}

interface RowOptions {
  zone: string | null;
  pretty: boolean;
  anchorTs: string | null;
  anchorMs: number | null;
  colorMap: Map<string, string>;
  highlight: (text: string) => ReactNode;
  onAnchor: (ts: string) => void;
  onSolo: (sourceKey: string) => void;
}

function sourceKeyOf(pod: string, container: string): string {
  return `${pod}\0${container}`;
}

function tailValue(value: string): number | null {
  if (value === "all") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function KubeLogRow({ line, withTag, opts }: { line: KubeParsedLine; withTag: boolean; opts: RowOptions }) {
  const [open, setOpen] = useState(false);
  const color = opts.colorMap.get(line.sourceKey) ?? SOURCE_PALETTE[0];
  const json = opts.pretty ? line.json : undefined;
  const isAnchor = Boolean(opts.anchorTs && line.ts && opts.anchorTs === line.ts);
  const isNear =
    !isAnchor && opts.anchorMs != null && line.tsMs != null && Math.abs(line.tsMs - opts.anchorMs) <= 2_000;
  const cls = `g-row g-${line.level}${isAnchor ? " g-anchor" : isNear ? " g-near" : ""}`;

  return (
    <div className={cls}>
      {opts.zone ? (
        <button
          type="button"
          className="g-ts"
          disabled={!line.ts}
          title={
            line.ts
              ? `${line.ts} (UTC) — click to highlight everything within ±2s across sources`
              : "No timestamp"
          }
          onClick={() => {
            if (line.ts) opts.onAnchor(line.ts);
          }}
        >
          {line.ts ? formatStamp(line, opts.zone) : "--:--:--.---"}
        </button>
      ) : null}
      {withTag ? (
        <button
          type="button"
          className="g-tag"
          style={{ color, borderColor: color }}
          title={`${line.sourceLabel} — click to show only this`}
          onClick={() => opts.onSolo(line.sourceKey)}
        >
          {middleEllipsis(line.sourceLabel)}
        </button>
      ) : null}
      <span className="g-lvl">{line.level.toUpperCase()}</span>
      <span className="msg">
        {json ? (
          <details style={{ display: "inline" }} open={open}>
            <summary
              className="lg-json"
              onClick={(e) => {
                e.preventDefault();
                setOpen((prev) => !prev);
              }}
            >
              {json.msg ? <AnsiText text={json.msg} highlight={opts.highlight} /> : null}
              {json.fields.map(([k, v], i) => (
                <span key={k} className="lg-field">
                  {json.msg || i > 0 ? " " : ""}
                  {k}=<AnsiText text={v} highlight={opts.highlight} />
                </span>
              ))}
            </summary>
            {open ? <pre className="lg-pretty">{JSON.stringify(json.raw, null, 2)}</pre> : null}
          </details>
        ) : (
          <AnsiText text={line.text} highlight={opts.highlight} />
        )}
      </span>
    </div>
  );
}

/** Matches Compose Group's `ContainerFilter` dropdown chip (`● ● Containers all ▾`). */
function SourceFilter({
  sources,
  hidden,
  setHidden,
  noun,
}: {
  sources: LogSource[];
  hidden: string[];
  setHidden: (keys: string[]) => void;
  noun: string;
}) {
  const hiddenSet = new Set(hidden);
  const shown = sources.filter((src) => !hiddenSet.has(src.key));
  const toggle = (key: string) =>
    setHidden(hiddenSet.has(key) ? hidden.filter((x) => x !== key) : [...hidden, key]);
  const only = (key: string) => setHidden(sources.filter((src) => src.key !== key).map((src) => src.key));

  return (
    <>
      <Dropdown
        trigger={["click"]}
        placement="bottomLeft"
        popupRender={() => (
          <div
            style={{
              background: "var(--obsidian)",
              border: "1px solid var(--graphite)",
              borderRadius: 8,
              padding: 4,
              minWidth: 280,
              maxHeight: 360,
              overflowY: "auto",
            }}
          >
            <label className="g-inactive-row" style={{ cursor: "pointer" }}>
              <Checkbox
                checked={hidden.length === 0}
                indeterminate={hidden.length > 0 && shown.length > 0}
                onChange={() => setHidden(hidden.length === 0 ? sources.map((src) => src.key) : [])}
              />
              <span>All {noun.toLowerCase()}</span>
              <span className="n mono" style={{ marginLeft: "auto", color: "var(--ash)" }}>
                {shown.length} / {sources.length}
              </span>
            </label>
            {sources.map((src) => (
              <div key={src.key} className="g-inactive-row">
                <label
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    flex: 1,
                    minWidth: 0,
                    cursor: "pointer",
                  }}
                >
                  <Checkbox checked={!hiddenSet.has(src.key)} onChange={() => toggle(src.key)} />
                  <span
                    style={{ width: 8, height: 8, borderRadius: 99, background: src.color, flex: "0 0 auto" }}
                  />
                  <span
                    className="mono"
                    style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                  >
                    {src.label}
                  </span>
                </label>
                <button
                  type="button"
                  className="link-btn"
                  style={{ marginLeft: 8, fontSize: 12, flex: "0 0 auto" }}
                  onClick={() => only(src.key)}
                >
                  only
                </button>
              </div>
            ))}
          </div>
        )}
      >
        <span className="g-chip">
          <span className="dots">
            {shown.slice(0, 8).map((src) => (
              <i key={src.key} style={{ background: src.color }} />
            ))}
          </span>
          {noun}
          <span className="n mono">
            {shown.length === sources.length ? "all" : `${shown.length} / ${sources.length}`}
          </span>
          <DownOutlined style={{ fontSize: 10, color: "var(--smoke)" }} />
        </span>
      </Dropdown>
      {hidden.length > 0 ? (
        <Button type="text" size="small" onClick={() => setHidden([])}>
          Show all
        </Button>
      ) : null}
    </>
  );
}

export function LogsTab({ detail, cluster, initialContainer }: KubeDetailTabProps) {
  const search = useSearch();
  const save = useSaveFile();
  const { stamps: storedStamps, wrap, pretty, setLogs } = useLogsPreferences();
  const stamps = storedStamps as Stamps;
  const [displayOpen, setDisplayOpen] = useState(false);
  const [level, setLevel] = useState<LevelFilter>("all");
  const [tail, setTail] = useState("500");
  const [view, setView] = useState<ViewMode>("merged");
  const [follow, setFollow] = useState(true);
  const [previous, setPrevious] = useState(false);
  const [anchor, setAnchor] = useState<string | null>(null);
  const [cleared, setCleared] = useState<{ key: string; seq: number }>({ key: "", seq: -1 });
  const listRef = useRef<VirtuosoHandle>(null);
  const splitRef = useRef<HTMLDivElement>(null);

  const isPod = detail.kind === "Pod";

  const unscheduledPending = useMemo(() => {
    if (!isPod) return false;
    const spec = asRecord(detail.object.spec);
    const status = asRecord(detail.object.status);
    const phase = asString(status.phase);
    const nodeName = asString(spec.nodeName);
    const statuses = [...asArray(status.containerStatuses), ...asArray(status.initContainerStatuses)];
    return phase === "Pending" && !nodeName && statuses.length === 0;
  }, [detail.object, isPod]);

  // Build deterministic target list so periodic detail refetches do not restart the stream.
  const rawTargets = useMemo<{ pod: string; container: string; state: string }[]>(() => {
    if (unscheduledPending) return [];
    if (isPod) {
      const spec = asRecord(detail.object.spec);
      const status = asRecord(detail.object.status);
      const statusMap = new Map<string, string>();
      for (const raw of [
        ...asArray(status.containerStatuses),
        ...asArray(status.initContainerStatuses),
        ...asArray(status.ephemeralContainerStatuses),
      ]) {
        const st = asRecord(raw);
        const cname = asString(st.name);
        const stateObj = asRecord(st.state);
        const label = stateObj.running
          ? "Running"
          : stateObj.terminated
            ? asRecord(stateObj.terminated).exitCode === 0
              ? "Succeeded"
              : "Terminated"
            : asString(asRecord(stateObj.waiting).reason, "Waiting");
        if (cname) statusMap.set(cname, label);
      }
      const names = [
        ...asArray(spec.containers),
        ...asArray(spec.initContainers),
        ...asArray(spec.ephemeralContainers),
      ]
        .map((c) => asString(asRecord(c).name))
        .filter(Boolean);
      return [...new Set(names)].map((container) => ({
        pod: detail.name,
        container,
        state: statusMap.get(container) ?? asString(status.phase, "Unknown"),
      }));
    }

    const pods = detail.related.pods.slice(0, MAX_WORKLOAD_PODS);
    if (!pods.length) return [];

    const spec = asRecord(detail.object.spec);
    const tplContainers = asArray(asRecord(asRecord(spec.template).spec).containers)
      .map((c) => asString(asRecord(c).name))
      .filter(Boolean);
    const fallbackContainer = tplContainers[0] ?? "";

    const totalContainers = pods.reduce((sum, p) => sum + Math.max(1, p.containers.length), 0);
    const primaryOnly = totalContainers > 24;
    const targets: { pod: string; container: string; state: string }[] = [];
    for (const pod of pods) {
      if (pod.containers.length > 0) {
        const list = primaryOnly ? pod.containers.slice(0, 1) : pod.containers;
        for (const c of list) {
          if (c.name) targets.push({ pod: pod.name, container: c.name, state: c.state || pod.state });
        }
      } else if (fallbackContainer && pod.node) {
        targets.push({ pod: pod.name, container: fallbackContainer, state: pod.state });
      }
    }
    return targets;
  }, [detail.name, detail.object, detail.related.pods, isPod, unscheduledPending]);

  const targetsKey = useMemo(
    () => rawTargets.map((t) => sourceKeyOf(t.pod, t.container)).join("\n"),
    [rawTargets],
  );

  const stateByTarget = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of rawTargets) map.set(sourceKeyOf(t.pod, t.container), t.state);
    return map;
  }, [rawTargets]);

  const sources = useMemo<LogSource[]>(() => {
    if (!targetsKey) return [];
    const parsed = targetsKey.split("\n").map((entry) => {
      const [pod, container] = entry.split("\0");
      return { pod, container };
    });
    const perPodCounts = new Map<string, number>();
    for (const t of parsed) perPodCounts.set(t.pod, (perPodCounts.get(t.pod) ?? 0) + 1);
    const multiContainerWorkload = !isPod && [...perPodCounts.values()].some((n) => n > 1);
    return parsed.map((t, idx) => {
      const key = sourceKeyOf(t.pod, t.container);
      return {
        pod: t.pod,
        container: t.container,
        key,
        label: isPod ? t.container : multiContainerWorkload ? `${t.pod}/${t.container}` : t.pod,
        secondary: isPod ? null : t.container,
        state: stateByTarget.get(key) ?? "Running",
        color: SOURCE_PALETTE[idx % SOURCE_PALETTE.length],
      };
    });
  }, [targetsKey, isPod, stateByTarget]);

  const sourceMap = useMemo(() => new Map(sources.map((s) => [s.key, s])), [sources]);
  const colorMap = useMemo(() => new Map(sources.map((s) => [s.key, s.color])), [sources]);

  const currentScope = `${detail.id}:${initialContainer ?? ""}`;
  const [hiddenState, setHiddenState] = useState<{ scope: string; hidden: string[] }>(() => {
    if (isPod && initialContainer && sources.some((s) => s.container === initialContainer)) {
      return {
        scope: currentScope,
        hidden: sources.filter((s) => s.container !== initialContainer).map((s) => s.key),
      };
    }
    return { scope: currentScope, hidden: [] };
  });

  const hiddenSources = useMemo(() => {
    if (hiddenState.scope === currentScope) return hiddenState.hidden;
    if (isPod && initialContainer && sources.some((s) => s.container === initialContainer)) {
      return sources.filter((s) => s.container !== initialContainer).map((s) => s.key);
    }
    return [];
  }, [currentScope, hiddenState, initialContainer, isPod, sources]);

  const setHiddenSources = (next: string[]) => setHiddenState({ scope: currentScope, hidden: next });

  const namespace = detail.namespace ?? "default";
  // Note: `follow` only controls auto-scrolling (matching Compose Group Logs), never restarts the stream.
  const streamKey = `${cluster.endpoint}:${cluster.context ?? ""}:${cluster.distro ?? ""}:${namespace}:${targetsKey}:${tail}:${isPod ? previous : false}`;

  const [stream, setStream] = useState<{
    key: string;
    lines: KubeParsedLine[];
    ended: { error: string | null } | null;
    warnings: string[];
  }>({ key: streamKey, lines: [], ended: null, warnings: [] });

  const sourceMapRef = useRef(sourceMap);
  useEffect(() => {
    sourceMapRef.current = sourceMap;
  }, [sourceMap]);

  const lines = useMemo(
    () => (stream.key === streamKey ? stream.lines : []),
    [stream.key, stream.lines, streamKey],
  );
  const ended = stream.key === streamKey ? stream.ended : null;
  const warnings = stream.key === streamKey ? stream.warnings : [];
  const clearedSeq = cleared.key === streamKey ? cleared.seq : -1;

  useEffect(() => {
    if (!targetsKey) return;
    const targetList: KubePodLogTarget[] = targetsKey
      .split("\n")
      .filter(Boolean)
      .map((entry) => {
        const [pod, container] = entry.split("\0");
        return { pod, container };
      });
    if (!targetList.length) return;
    const buf: KubeParsedLine[] = [];
    const targetWarnings: string[] = [];
    let seq = 0;
    let frame = 0;
    const flush = () => {
      frame = 0;
      setStream((prev) => ({
        key: streamKey,
        lines: buf.slice(),
        ended: prev.key === streamKey ? prev.ended : null,
        warnings: targetWarnings.slice(),
      }));
    };

    const dispose = streamKubeLogs(
      {
        endpoint: cluster.endpoint,
        context: cluster.context,
        distro: cluster.distro,
        namespace,
        targets: targetList,
        follow: true,
        previous: isPod ? previous : false,
        tailLines: tailValue(tail),
      },
      (event) => {
        if (event.kind === "lines") {
          for (const line of event.lines) {
            const key = sourceKeyOf(line.pod, line.container);
            const src = sourceMapRef.current.get(key);
            const parsed = parseLine({ ts: line.timestamp ?? "", stream: "stdout", text: line.text }, seq++);
            const ms = parsed.ts ? Date.parse(parsed.ts) : Number.NaN;
            buf.push({
              ...parsed,
              pod: line.pod,
              container: line.container,
              sourceKey: key,
              sourceLabel: src?.label ?? (isPod ? line.container : line.pod),
              tsMs: Number.isFinite(ms) ? ms : null,
            });
            if (buf.length > MAX_LINES) buf.splice(0, buf.length - MAX_LINES + DROP_CHUNK);
          }
          if (!frame) frame = requestAnimationFrame(flush);
        } else if (event.kind === "error") {
          targetWarnings.push(event.error);
          setStream({
            key: streamKey,
            lines: buf.slice(),
            ended: null,
            warnings: targetWarnings.slice(),
          });
        } else {
          if (frame) {
            cancelAnimationFrame(frame);
            frame = 0;
          }
          setStream({
            key: streamKey,
            lines: buf.slice(),
            ended: { error: event.error },
            warnings: targetWarnings.slice(),
          });
        }
      },
      (err) => {
        if (frame) {
          cancelAnimationFrame(frame);
          frame = 0;
        }
        setStream({
          key: streamKey,
          lines: buf.slice(),
          ended: { error: err.message },
          warnings: targetWarnings.slice(),
        });
      },
    );

    return () => {
      dispose();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [
    cluster.context,
    cluster.distro,
    cluster.endpoint,
    isPod,
    namespace,
    previous,
    streamKey,
    tail,
    targetsKey,
  ]);

  const hiddenSet = useMemo(() => new Set(hiddenSources), [hiddenSources]);
  const shownSources = useMemo(() => sources.filter((src) => !hiddenSet.has(src.key)), [sources, hiddenSet]);

  const { rows, visible, counts } = useMemo(() => {
    const counts: Record<Level, number> = { debug: 0, info: 0, warn: 0, error: 0 };
    const visible: KubeParsedLine[] = [];
    for (const line of lines) {
      if (clearedSeq >= 0 && line.seq <= clearedSeq) continue;
      if (hiddenSet.has(line.sourceKey)) continue;
      counts[line.level] += 1;
      visible.push(line);
    }
    const rows = visible.filter(
      (line) => (level === "all" || line.level === level) && search.matchAny(line.plain, line.sourceLabel),
    );
    return { rows, visible, counts };
  }, [clearedSeq, hiddenSet, level, lines, search]);

  const clearedCount = useMemo(
    () => (clearedSeq < 0 ? 0 : lines.filter((l) => l.seq <= clearedSeq).length),
    [clearedSeq, lines],
  );

  const activeView: ViewMode = sources.length > 1 ? view : "merged";

  // Jump to newest line when re-enabling Follow, and keep split panes stuck to bottom.
  useEffect(() => {
    if (!follow) return;
    if (activeView === "merged") {
      listRef.current?.scrollToIndex({ index: "LAST" });
    } else if (splitRef.current) {
      for (const pane of splitRef.current.querySelectorAll("[data-pane]")) {
        pane.scrollTop = pane.scrollHeight;
      }
    }
  }, [rows, follow, activeView]);

  const onSplitPaneScroll = (event: React.UIEvent<HTMLDivElement>) => {
    const el = event.currentTarget;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight <= 8;
    setFollow(atBottom);
  };

  const zone = useMemo(() => resolveZone(stamps), [stamps]);
  const zones = useMemo(() => (displayOpen ? zoneItems(stamps) : []), [displayOpen, stamps]);
  const stampsLabel = stampsLabelOf(stamps, zone);
  const hasJson = useMemo(() => rows.some((line) => line.json), [rows]);

  const onDisplayClick: MenuProps["onClick"] = ({ key }) => {
    if (key === "wrap") setLogs({ wrap: !wrap });
    else if (key === "pretty") setLogs({ pretty: !pretty });
    else if (key.startsWith(TZ_PREFIX)) {
      setLogs({ stamps: key.slice(TZ_PREFIX.length) });
      setDisplayOpen(false);
    }
  };

  const soloSource = (key: string) => {
    const others = sources.filter((s) => s.key !== key).map((s) => s.key);
    const alreadySolo = hiddenSources.length === others.length && !hiddenSet.has(key);
    setHiddenSources(alreadySolo ? [] : others);
  };

  const toggleAnchor = (ts: string) => setAnchor((prev) => (prev === ts ? null : ts));
  const anchorMs = useMemo(() => {
    if (!anchor) return null;
    const parsed = Date.parse(anchor);
    return Number.isFinite(parsed) ? parsed : null;
  }, [anchor]);

  const showSourceTag = sources.length > 1 || !isPod;
  const rowOpts: RowOptions = {
    zone,
    pretty,
    anchorTs: anchor,
    anchorMs,
    colorMap,
    highlight: search.highlight,
    onAnchor: toggleAnchor,
    onSolo: soloSource,
  };

  const handleSave = () => {
    const filename = `${detail.name}-${format(new Date(), "yyyyMMdd-HHmmss")}.log`;
    const body = rows
      .map((line) => {
        const parts: string[] = [];
        if (zone && line.ts) parts.push(formatStamp(line, zone));
        if (showSourceTag) parts.push(`[${line.sourceLabel}]`);
        parts.push(line.plain);
        return parts.join(" ");
      })
      .join("\n");
    void save(filename, (dest) => saveTextToFile(dest, body));
  };

  if (sources.length === 0) {
    return (
      <div className="card" style={{ padding: "48px 16px" }}>
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={
            unscheduledPending
              ? "Pod is Pending and not yet scheduled to a node — no container logs exist yet."
              : `No Pods or containers are available to stream logs for this ${detail.kind}.`
          }
        />
      </div>
    );
  }

  const noun = isPod ? "Containers" : "Pods";
  const nounLower = isPod ? "containers" : "pods";
  const filtered = search.active || level !== "all" || hiddenSources.length > 0;
  const emptyText = (
    <span className="dim" style={{ padding: "0 12px" }}>
      {filtered
        ? "No log lines match the current filter."
        : ended
          ? "No log output."
          : "Waiting for log output…"}
    </span>
  );

  return (
    <div className="card">
      <div className="toolbar" style={{ marginBottom: 10 }}>
        <SearchInput
          {...search.inputProps}
          placeholder={sources.length > 1 ? `Search all ${nounLower}` : "Search in logs"}
          prefix={<SearchOutlined style={{ color: "var(--smoke)" }} />}
          style={{ width: 310 }}
        />
        <Select<LevelFilter>
          value={level}
          onChange={setLevel}
          style={{ width: 136 }}
          options={[
            { value: "all", label: "All levels" },
            { value: "info", label: `Info (${counts.info})` },
            { value: "warn", label: `Warn (${counts.warn})` },
            { value: "error", label: `Error (${counts.error})` },
          ]}
        />
        <Select
          value={tail}
          onChange={setTail}
          style={{ width: 150 }}
          options={[
            { value: "100", label: isPod ? "Last 100 / ctr" : "Last 100 / pod" },
            { value: "500", label: isPod ? "Last 500 / ctr" : "Last 500 / pod" },
            { value: "2000", label: isPod ? "Last 2000 / ctr" : "Last 2000 / pod" },
            { value: "all", label: "All lines" },
          ]}
        />
        <span className="spacer" />
        <Dropdown
          trigger={["click"]}
          placement="bottomRight"
          open={displayOpen}
          onOpenChange={(next, info) => {
            if (info.source === "trigger") setDisplayOpen(next);
          }}
          menu={{
            onClick: onDisplayClick,
            items: [
              {
                key: "timestamps",
                label: (
                  <span className="lg-menu-row">
                    Timestamps <span className="dim">{stampsLabel}</span>
                  </span>
                ),
                popupClassName: "lg-tz-menu",
                children: zones,
              },
              { type: "divider" },
              { key: "wrap", label: <Checkbox checked={wrap}>Wrap lines</Checkbox> },
              ...(hasJson
                ? [{ key: "pretty", label: <Checkbox checked={pretty}>Pretty JSON</Checkbox> }]
                : []),
            ],
          }}
        >
          <Button icon={<EyeOutlined />}>
            Display <DownOutlined style={{ fontSize: 12 }} />
          </Button>
        </Dropdown>
        <Tooltip
          title={
            follow
              ? "Following: the view stays on the newest line as output arrives. Click or scroll up to pause."
              : "Paused: click to jump to the newest line and keep up with new output."
          }
        >
          <Button
            icon={<VerticalAlignBottomOutlined />}
            type={follow ? "primary" : "default"}
            onClick={() => setFollow((prev) => !prev)}
          >
            Follow
          </Button>
        </Tooltip>
        <Tooltip title="Clear — hides current lines from this view">
          <Button
            icon={<ClearOutlined />}
            aria-label="Clear"
            disabled={!visible.length}
            onClick={() => {
              const last = lines[lines.length - 1];
              if (last) setCleared({ key: streamKey, seq: last.seq });
            }}
          />
        </Tooltip>
        <Tooltip title="Save visible logs to file">
          <Button
            icon={<DownloadOutlined />}
            aria-label="Save logs"
            disabled={!rows.length}
            onClick={handleSave}
          />
        </Tooltip>
      </div>

      {sources.length > 1 || isPod ? (
        <div className="toolbar" style={{ marginBottom: 12, gap: 6 }}>
          {sources.length > 1 ? (
            <SourceFilter sources={sources} hidden={hiddenSources} setHidden={setHiddenSources} noun={noun} />
          ) : null}
          {isPod ? (
            <Tooltip title="Read logs from the previously terminated container instance (--previous)">
              <button
                type="button"
                className={`g-chip${previous ? "" : " off"}`}
                aria-pressed={previous}
                onClick={() => setPrevious((prev) => !prev)}
              >
                Previous container
              </button>
            </Tooltip>
          ) : null}
          <span className="spacer" />
          {sources.length > 1 ? (
            <Segmented<ViewMode>
              value={view}
              onChange={(val) => setView(val)}
              options={[
                { label: "Merged", value: "merged" },
                { label: "Side by side", value: "split" },
              ]}
            />
          ) : null}
        </div>
      ) : null}

      {warnings.length > 0 ? (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          title="Some log targets failed"
          description={
            <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              {warnings.map((warning, index) => (
                <span key={`${warning}-${index}`}>{warning}</span>
              ))}
            </div>
          }
        />
      ) : null}

      {ended?.error ? (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          title="Log stream interrupted"
          description={ended.error}
        />
      ) : null}

      {clearedCount > 0 ? (
        <div className="dim lg-hidden">
          {clearedCount} earlier line{clearedCount === 1 ? "" : "s"} hidden by Clear ·{" "}
          <button type="button" className="link-btn" onClick={() => setCleared({ key: streamKey, seq: -1 })}>
            Show
          </button>
        </div>
      ) : null}

      <div ref={splitRef}>
        {activeView === "merged" ? (
          <div className={`g-log g-log-virt${wrap ? "" : " nowrap"}`} role="log" aria-live="off">
            {rows.length === 0 ? (
              emptyText
            ) : (
              <Virtuoso
                ref={listRef}
                className="lg-list"
                data={rows}
                computeItemKey={(_, line) => line.seq}
                initialTopMostItemIndex={rows.length - 1}
                followOutput={follow ? "auto" : false}
                atBottomStateChange={(atBottom) => {
                  if (!atBottom && follow) setFollow(false);
                }}
                itemContent={(_, line) => <KubeLogRow line={line} withTag={showSourceTag} opts={rowOpts} />}
              />
            )}
          </div>
        ) : shownSources.length === 0 ? (
          <div className={`g-log${wrap ? "" : " nowrap"}`}>{emptyText}</div>
        ) : (
          <div className="g-split">
            {shownSources.map((src) => {
              const mine = rows.filter((item) => item.sourceKey === src.key);
              return (
                <div key={src.key} className="g-col">
                  <div className="g-col-h" style={{ borderTop: `2px solid ${src.color}` }}>
                    <StateDot state={src.state} color={stateColor(src.state)} size={6} label={src.state} />
                    <span
                      style={{
                        color: "var(--paper)",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                      title={src.label}
                    >
                      {src.label}
                    </span>
                    {src.secondary && !src.label.endsWith(`/${src.secondary}`) ? (
                      <span className="mono dim">{src.secondary}</span>
                    ) : null}
                    <span style={{ flex: 1 }} />
                    <span className="mono dim">{mine.length}</span>
                  </div>
                  <div className={`g-log${wrap ? "" : " nowrap"}`} data-pane="1" onScroll={onSplitPaneScroll}>
                    {mine.length ? (
                      mine.map((item) => (
                        <KubeLogRow key={item.seq} line={item} withTag={false} opts={rowOpts} />
                      ))
                    ) : (
                      <span className="dim" style={{ padding: "0 12px" }}>
                        No matching lines.
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="toolbar" style={{ marginTop: 10 }}>
        <span className="dim" style={{ fontSize: 12 }}>
          {rows.length} line{rows.length === 1 ? "" : "s"} from {shownSources.length} of {sources.length}{" "}
          {nounLower}
          {zone ? ` · times in UTC${zoneOffset(zone)}${zoneCities(stamps, zone)}` : ""}
          {!isPod && detail.related.pods.length > MAX_WORKLOAD_PODS
            ? ` · first ${MAX_WORKLOAD_PODS} of ${detail.related.pods.length} pods`
            : ""}
        </span>
        <span className="spacer" />
        {anchor ? (
          <span style={{ fontSize: 12, color: "var(--teal)" }}>
            Highlighting ±2s around {formatTimestamp(anchor, zone ?? "UTC")}
            <button
              type="button"
              className="link-btn"
              style={{ marginLeft: 8 }}
              onClick={() => setAnchor(null)}
            >
              clear
            </button>
          </span>
        ) : (
          <span className="dim" style={{ fontSize: 12 }}>
            {sources.length > 1
              ? `Tip: click a timestamp to line up what every ${isPod ? "container" : "pod"} did at that moment.`
              : ended
                ? "Stream ended."
                : follow
                  ? "Following live output — scroll up to pause."
                  : "Follow paused."}
          </span>
        )}
      </div>
    </div>
  );
}

export default LogsTab;
