import { Button, Select, Tooltip } from "antd";
import { QuestionCircleOutlined, WarningOutlined } from "../../../components/icons";
import { ShortcutBadge } from "../../../components/ui";
import { modKey } from "../../../lib/platform";
import type { KubeNode, KubeSnapshot } from "../../../types/kubernetes";
import KubeGraph, { KubeEdgeLegend } from "../KubeGraph";
import { KubeKindIcon } from "../KubeKindIcon";
import { kindColor, kindLabel } from "../model";
import { filterActions } from "./filterActions";

export function GraphPanel({
  snapshot,
  allPicked,
  shownNamespaces,
  grouped,
  scopedCount,
  hiddenKinds,
  presentKinds,
  shownKinds,
  defaultKinds,
  selectedId,
  onShowKinds,
  onSelect,
  onOpen,
  onClear,
}: {
  snapshot: KubeSnapshot;
  allPicked: boolean;
  shownNamespaces: string[];
  grouped: boolean;
  scopedCount: number;
  hiddenKinds: Set<string>;
  presentKinds: string[];
  shownKinds: string[];
  defaultKinds: string[];
  selectedId: string | null;
  onShowKinds: (kinds: string[]) => void;
  onSelect: (id: string) => void;
  onOpen: (node: KubeNode) => void;
  onClear: () => void;
}) {
  return (
    <section className="k8s-panel k8s-graph-card">
      <div className="k8s-panel-head">
        <h2>Relationships</h2>
        <span className="k8s-hint">
          {allPicked
            ? `scope: all namespaces · ${scopedCount} objects`
            : shownNamespaces.length === 1
              ? `${shownNamespaces[0]} · ${scopedCount} objects`
              : `${shownNamespaces.length} namespaces · ${scopedCount} objects`}
        </span>
        {snapshot.warnings.length ? (
          <Tooltip
            title={
              <div className="k8s-warn-list">
                {snapshot.warnings.map((warning) => (
                  <div key={warning}>{warning}</div>
                ))}
              </div>
            }
          >
            <span className="k8s-warn">
              <WarningOutlined /> {snapshot.warnings.length}
            </span>
          </Tooltip>
        ) : null}
        <span className="spacer" />
        <KubeEdgeLegend />
        <Select
          mode="multiple"
          size="small"
          className="k8s-filter"
          aria-label="Object types shown"
          value={shownKinds}
          onChange={onShowKinds}
          popupRender={filterActions(presentKinds, defaultKinds, shownKinds, onShowKinds)}
          options={presentKinds.map((kind) => ({ value: kind, label: kindLabel(kind) }))}
          optionRender={(option) => (
            <span className="k8s-filter-option">
              <KubeKindIcon kind={String(option.value)} color={kindColor(String(option.value))} />
              {option.label}
            </span>
          )}
          showSearch={false}
          maxTagCount={0}
          maxTagPlaceholder={(omitted) => `Types ${omitted.length}/${presentKinds.length}`}
          placeholder={`Types 0/${presentKinds.length}`}
          popupMatchSelectWidth={240}
          listHeight={480}
        />
        <Tooltip
          title={
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <div>
                <ShortcutBadge>{`${modKey()} + Scroll`}</ShortcutBadge> to zoom
              </div>
              <div>
                <ShortcutBadge>Shift + Scroll</ShortcutBadge> to pan horizontally
              </div>
              <div>
                <ShortcutBadge>Drag</ShortcutBadge> to pan
              </div>
            </div>
          }
        >
          <Button
            type="text"
            size="small"
            aria-label="Graph controls help"
            icon={<QuestionCircleOutlined />}
            style={{ cursor: "help", color: "var(--ash)" }}
          />
        </Tooltip>
      </div>
      <div className="k8s-panel-body">
        <KubeGraph
          snapshot={snapshot}
          namespaces={shownNamespaces}
          grouped={grouped}
          hiddenKinds={hiddenKinds}
          selectedId={selectedId}
          onSelect={onSelect}
          onOpen={onOpen}
          onClear={onClear}
        />
      </div>
    </section>
  );
}
