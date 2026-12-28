import { Button, Tooltip } from "antd";
import { ExpandAltOutlined, ShrinkOutlined } from "../../../components/icons";
import type { useSearch } from "../../../components/ui";
import type { KubeSnapshot } from "../../../types/kubernetes";
import KubeTree from "../KubeTree";
import type { KubeSelection } from "../model";

export function TreePanel({
  snapshot,
  namespaces,
  grouped,
  podsCount,
  workloadsCount,
  search,
  selected,
  expanded,
  allExpanded,
  canToggleAll,
  onToggleAll,
  onToggle,
  onSelect,
  onOpen,
}: {
  snapshot: KubeSnapshot;
  namespaces: string[];
  grouped: boolean;
  podsCount: number;
  workloadsCount: number;
  search: ReturnType<typeof useSearch>;
  selected: KubeSelection | null;
  expanded: Set<string>;
  allExpanded: boolean;
  canToggleAll: boolean;
  onToggleAll: () => void;
  onToggle: (key: string) => void;
  onSelect: (next: KubeSelection) => void;
  onOpen: (target: {
    kind: string;
    namespace: string | null;
    name: string;
    container?: string | null;
  }) => void;
}) {
  return (
    <section className="k8s-panel k8s-tree-card">
      <div className="k8s-panel-head">
        <h2>Objects</h2>
        <span className="k8s-hint">
          {podsCount} pods · {workloadsCount} workloads
        </span>
        <span className="spacer" />
        <Tooltip title={allExpanded ? "Collapse all" : "Expand all"}>
          <Button
            type="text"
            size="small"
            aria-label={allExpanded ? "Collapse all" : "Expand all"}
            aria-pressed={allExpanded}
            icon={allExpanded ? <ShrinkOutlined /> : <ExpandAltOutlined />}
            disabled={!canToggleAll}
            onClick={onToggleAll}
          />
        </Tooltip>
      </div>
      <div className="k8s-panel-body">
        <KubeTree
          snapshot={snapshot}
          namespaces={namespaces}
          grouped={grouped}
          search={search}
          selected={selected}
          expanded={expanded}
          onToggle={onToggle}
          onSelect={onSelect}
          onOpen={onOpen}
        />
      </div>
    </section>
  );
}
