import { Button } from "antd";
import { type ReactNode, useMemo } from "react";
import { middleEllipsis } from "../../types/docker";
import { AnsiText } from "../AnsiText";
import { JsonLogDetails } from "./JsonLogDetails";
import { isNearAnchor, type LogLine, type LogSource } from "./logModel";
import { formatStamp, parseJsonLine } from "./logParse";

export interface LogRowOptions {
  zone: string | null;
  pretty: boolean;
  anchor: string | null;
  highlight: (text: string) => ReactNode;
  onToggleAnchor: (ts: string) => void;
  onSolo: (sourceId: string) => void;
}

export function LogRow({
  line,
  withTag,
  sources,
  opts,
}: {
  line: LogLine;
  withTag: boolean;
  sources: Map<string, LogSource>;
  opts: LogRowOptions;
}) {
  const source = sources.get(line.sourceId);
  const label = source?.label ?? line.sourceId ?? "";
  const json = useMemo(() => {
    if (!opts.pretty) return undefined;
    if (line.json) return line.json;
    if (line.jsonCandidate) return parseJsonLine(line.plain) ?? undefined;
    return undefined;
  }, [line.json, line.jsonCandidate, line.plain, opts.pretty]);
  const isEvent = line.level === "event" || line.event === true;
  const isAnchor = Boolean(opts.anchor && line.ts && opts.anchor === line.ts);
  const isNear = !isAnchor && isNearAnchor(opts.anchor, line.ts);
  const cls = `g-row g-${line.level}${isAnchor ? " g-anchor" : isNear ? " g-near" : ""}`;

  return (
    <div className={cls} title={line.stream === "stderr" ? "stderr" : undefined}>
      {opts.zone ? (
        <Button
          type="text"
          className="g-ts"
          disabled={!line.ts}
          title={
            line.ts
              ? `${line.ts} (UTC) - click to highlight everything within ±2s across sources`
              : "No timestamp"
          }
          onClick={() => {
            if (line.ts) opts.onToggleAnchor(line.ts);
          }}
        >
          {line.ts ? formatStamp(line, opts.zone) : "--:--:--.---"}
        </Button>
      ) : null}
      {withTag ? (
        <Button
          type="text"
          className={source?.kind ? "g-tag g-tag-provider" : "g-tag truncate"}
          style={{
            color: source?.color ?? "var(--ash)",
            borderColor: source?.color ?? "var(--ash)",
          }}
          title={
            source?.origin
              ? `${source.origin} - click to show only this source`
              : `${label} - click to show only this`
          }
          onClick={() => opts.onSolo(line.sourceId)}
        >
          {source?.kind ? (
            <span
              className={source.kind === "k8s" ? "g-kind-badge g-kind-k8s" : "g-kind-badge g-kind-docker"}
              aria-hidden="true"
            >
              {source.kind === "k8s" ? "K" : "D"}
            </span>
          ) : null}
          {source?.kind ? (
            <span className="truncate lg-tag-text">{middleEllipsis(label, 22)}</span>
          ) : (
            middleEllipsis(label)
          )}
        </Button>
      ) : null}
      <span className="g-lvl">{isEvent ? "?" : line.level.toUpperCase()}</span>
      <span className="msg">
        {json ? (
          <JsonLogDetails json={json} highlight={opts.highlight} />
        ) : (
          <AnsiText text={line.text} highlight={opts.highlight} />
        )}
      </span>
    </div>
  );
}
