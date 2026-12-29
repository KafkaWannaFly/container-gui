import { AnsiText } from "../../../../components/AnsiText";
import { isNearTimestamp, JsonLogDetails } from "../../../../components/logs";
import { formatStamp } from "../../../../components/logs/logParse";
import { middleEllipsis } from "../../../../types/docker";
import { type KubeParsedLine, type RowOptions, SOURCE_PALETTE } from "./kubeLogModel";

export function KubeLogRow({
  line,
  withTag,
  opts,
}: {
  line: KubeParsedLine;
  withTag: boolean;
  opts: RowOptions;
}) {
  const color = opts.colorMap.get(line.sourceKey) ?? SOURCE_PALETTE[0];
  const json = opts.pretty ? line.json : undefined;
  const isAnchor = Boolean(opts.anchorTs && line.ts && opts.anchorTs === line.ts);
  const isNear = !isAnchor && isNearTimestamp(opts.anchorMs, line.tsMs);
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
          className="g-tag truncate"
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
          <JsonLogDetails json={json} highlight={opts.highlight} />
        ) : (
          <AnsiText text={line.text} highlight={opts.highlight} />
        )}
      </span>
    </div>
  );
}
