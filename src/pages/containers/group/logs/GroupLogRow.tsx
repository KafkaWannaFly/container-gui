import type { ReactNode } from "react";
import { AnsiText } from "../../../../components/AnsiText";
import { formatTimestamp } from "../../../../components/logs/logParse";
import { middleEllipsis } from "../../../../types/docker";
import { type GLine, isNearAnchor } from "./groupLogModel";

export function GroupLogRow({
  item,
  withTag,
  color,
  name,
  zone,
  anchor,
  highlight,
  onToggleAnchor,
  onOnly,
}: {
  item: GLine;
  withTag: boolean;
  color: string;
  name: string | undefined;
  zone: string | null;
  anchor: string | null;
  highlight: (text: string) => ReactNode;
  onToggleAnchor: (ts: string) => void;
  onOnly: (id: string) => void;
}) {
  const cls = `g-row g-${item.level}${
    anchor === item.ts ? " g-anchor" : isNearAnchor(anchor, item.ts) ? " g-near" : ""
  }`;

  return (
    <div className={cls}>
      {zone ? (
        <button
          type="button"
          className="g-ts"
          title={`${item.ts} (UTC) — click to highlight everything within ±2s across containers`}
          onClick={() => onToggleAnchor(item.ts)}
        >
          {item.ts ? formatTimestamp(item.ts, zone) : "--:--:--.---"}
        </button>
      ) : null}
      {withTag ? (
        <button
          type="button"
          className="g-tag truncate"
          style={{ color, borderColor: color }}
          title={`${name} — click to show only this`}
          onClick={() => onOnly(item.id)}
        >
          {middleEllipsis(name ?? "")}
        </button>
      ) : null}
      <span className="g-lvl">{item.level === "event" ? "●" : item.level.toUpperCase()}</span>
      <span className="msg">
        <AnsiText text={item.text} highlight={highlight} />
      </span>
    </div>
  );
}
