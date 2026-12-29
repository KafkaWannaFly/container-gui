import type { RefObject, UIEvent } from "react";
import { Virtuoso, type VirtuosoHandle } from "react-virtuoso";
import { AnchorNotice } from "../../../../components/logs";
import { type Stamps, zoneCities, zoneOffset } from "../../../../components/logs/logParse";
import { StateDot } from "../../../../components/ui";
import { stateColor } from "../../model";
import {
  type KubeParsedLine,
  type LogSource,
  MAX_WORKLOAD_PODS,
  type RowOptions,
  type ViewMode,
} from "./kubeLogModel";
import { KubeLogRow } from "./KubeLogRow";

export function KubeLogsView({
  splitRef,
  listRef,
  activeView,
  wrap,
  rows,
  filtered,
  follow,
  setFollow,
  showSourceTag,
  rowOpts,
  shownSources,
  sources,
  nounLower,
  stamps,
  zone,
  isPod,
  totalWorkloadPods,
  anchor,
  onClearAnchor,
  ended,
  onSplitPaneScroll,
}: {
  splitRef: RefObject<HTMLDivElement | null>;
  listRef: RefObject<VirtuosoHandle | null>;
  activeView: ViewMode;
  wrap: boolean;
  rows: KubeParsedLine[];
  filtered: boolean;
  follow: boolean;
  setFollow: (value: boolean) => void;
  showSourceTag: boolean;
  rowOpts: RowOptions;
  shownSources: LogSource[];
  sources: LogSource[];
  nounLower: string;
  stamps: Stamps;
  zone: string | null;
  isPod: boolean;
  totalWorkloadPods: number;
  anchor: string | null;
  onClearAnchor: () => void;
  ended: boolean;
  onSplitPaneScroll: (event: UIEvent<HTMLDivElement>) => void;
}) {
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
    <>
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
                <div key={src.key} className="g-col panel">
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
          {!isPod && totalWorkloadPods > MAX_WORKLOAD_PODS
            ? ` · first ${MAX_WORKLOAD_PODS} of ${totalWorkloadPods} pods`
            : ""}
        </span>
        <span className="spacer" />
        {anchor ? (
          <AnchorNotice anchor={anchor} zone={zone} onClear={onClearAnchor} />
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
    </>
  );
}
