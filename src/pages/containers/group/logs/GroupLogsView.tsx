import { Empty } from "antd";
import type { ReactNode, RefObject, UIEvent } from "react";
import { AnchorNotice } from "../../../../components/logs";
import { type Stamps, zoneCities, zoneOffset } from "../../../../components/logs/logParse";
import { StateDot } from "../../../../components/ui";
import { useSvcColor } from "../../../../hooks/useSvcColor";
import type { ContainerSummary } from "../../../../types/docker";
import type { GLine } from "./groupLogModel";

export function GroupLogsView({
  paneRef,
  view,
  wrap,
  rows,
  shownKeys,
  containers,
  states,
  nameOf,
  stamps,
  zone,
  anchor,
  onClearAnchor,
  onPaneScroll,
  renderLine,
}: {
  paneRef: RefObject<HTMLDivElement | null>;
  view: string;
  wrap: boolean;
  rows: GLine[];
  shownKeys: ContainerSummary[];
  containers: ContainerSummary[];
  states: Map<string, string>;
  nameOf: Map<string, string>;
  stamps: Stamps;
  zone: string | null;
  anchor: string | null;
  onClearAnchor: () => void;
  onPaneScroll: (event: UIEvent<HTMLDivElement>) => void;
  renderLine: (item: GLine, withTag: boolean) => ReactNode;
}) {
  const svcColor = useSvcColor();
  const empty = (
    <span className="dim" style={{ padding: "0 12px" }}>
      No log lines match the current filter.
    </span>
  );

  return (
    <>
      <div ref={paneRef}>
        {view === "merged" ? (
          <div className={`g-log${wrap ? "" : " nowrap"}`} data-pane="1" onScroll={onPaneScroll}>
            {rows.length ? rows.map((item) => renderLine(item, true)) : empty}
          </div>
        ) : shownKeys.length === 0 ? (
          <div className={`g-log${wrap ? "" : " nowrap"}`}>{empty}</div>
        ) : (
          <div className="g-split">
            {shownKeys.map((ctr) => {
              const mine = rows.filter((item) => item.id === ctr.id);
              const color = svcColor(ctr.composeService ?? "");
              return (
                <div key={ctr.id} className="g-col panel">
                  <div className="g-col-h" style={{ borderTop: `2px solid ${color}` }}>
                    <StateDot state={states.get(ctr.id) ?? ctr.state} size={6} />
                    <span style={{ color: "var(--paper)" }}>{nameOf.get(ctr.id)}</span>
                    <span className="mono dim">{ctr.composeService}</span>
                    <span style={{ flex: 1 }} />
                    <span className="mono dim">{mine.length}</span>
                  </div>
                  <div className={`g-log${wrap ? "" : " nowrap"}`} data-pane="1" onScroll={onPaneScroll}>
                    {mine.length ? (
                      mine.map((item) => renderLine(item, false))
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
          {rows.length} lines from {shownKeys.length} of {containers.length} containers
          {zone ? ` · times in UTC${zoneOffset(zone)}${zoneCities(stamps, zone)}` : ""}
        </span>
        <span className="spacer" />
        {anchor ? (
          <AnchorNotice anchor={anchor} zone={zone} onClear={onClearAnchor} />
        ) : (
          <span className="dim" style={{ fontSize: 12 }}>
            Tip: click a timestamp to line up what every container did at that moment.
          </span>
        )}
      </div>

      {containers.length === 0 ? <Empty description="No containers in this project" /> : null}
    </>
  );
}
