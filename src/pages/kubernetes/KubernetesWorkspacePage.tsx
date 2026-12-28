import type { CSSProperties } from "react";
import { GraphPanel } from "./workspace/GraphPanel";
import { TreePanel } from "./workspace/TreePanel";
import { useTreeResize } from "./workspace/useTreeResize";
import { useWorkspaceState } from "./workspace/useWorkspaceState";
import { WorkspaceEmptyState } from "./workspace/WorkspaceEmptyState";
import { WorkspaceHeader } from "./workspace/WorkspaceHeader";

export default function KubernetesWorkspacePage() {
  const state = useWorkspaceState();
  const resize = useTreeResize();
  const { selection, snapshotQuery, snapshot } = state;

  const showEmpty =
    !selection ||
    !selection.endpoint ||
    snapshotQuery.isLoading ||
    (snapshotQuery.isError && !snapshotQuery.isFetching) ||
    !snapshot;

  return (
    <div className="k8s-page">
      <WorkspaceHeader
        clusterLabel={state.clusterLabel}
        podsCount={state.pods.length}
        readyPods={state.readyPods}
        livePodsCount={state.livePods.length}
        allNamespaces={state.allNamespaces}
        shownNamespaces={state.shownNamespaces}
        allPicked={state.allPicked}
        systemAction={state.systemAction}
        hasSnapshot={Boolean(snapshot)}
        isFetching={snapshotQuery.isFetching}
        canRefresh={Boolean(selection?.endpoint)}
        search={state.search}
        onSelectNamespaces={state.selectNamespaces}
        onRefresh={() => void snapshotQuery.refetch()}
      />
      {showEmpty ? (
        <WorkspaceEmptyState
          selection={selection}
          isLoading={snapshotQuery.isLoading}
          isError={snapshotQuery.isError}
          isFetching={snapshotQuery.isFetching}
          errorMessage={snapshotQuery.error?.message}
          onRetry={() => void snapshotQuery.refetch()}
        />
      ) : (
        <div
          ref={resize.workspaceRef}
          className={resize.resizing ? "k8s-workspace resizing" : "k8s-workspace"}
          style={{ "--k8s-tree-width": `${resize.treeWidth}px` } as CSSProperties}
        >
          <GraphPanel
            snapshot={snapshot}
            allPicked={state.allPicked}
            shownNamespaces={state.shownNamespaces}
            grouped={state.grouped}
            scopedCount={state.scoped.length}
            hiddenKinds={state.hiddenKinds}
            presentKinds={state.presentKinds}
            shownKinds={state.shownKinds}
            defaultKinds={state.defaultKinds}
            selectedId={state.activeSelection?.id ?? null}
            onShowKinds={state.showKinds}
            onSelect={(id) => state.selectNode({ id, container: null })}
            onOpen={(node) =>
              state.openDetail({ kind: node.kind, namespace: node.namespace, name: node.name })
            }
            onClear={() => state.setSelected(null)}
          />

          <button
            type="button"
            className="k8s-splitter"
            aria-label={`Resize relationships graph and objects tree (${Math.round(resize.treeWidth)}px, arrow keys to adjust)`}
            title="Drag to resize · double-click to reset"
            onPointerDown={resize.startResize}
            onPointerMove={resize.moveResize}
            onPointerUp={resize.endResize}
            onPointerCancel={resize.endResize}
            onDoubleClick={resize.resetTreeWidth}
            onKeyDown={resize.handleResizeKey}
          />

          <TreePanel
            snapshot={snapshot}
            namespaces={state.shownNamespaces}
            grouped={state.grouped}
            podsCount={state.pods.length}
            workloadsCount={state.workloads.length}
            search={state.search}
            selected={state.activeSelection}
            expanded={state.expanded}
            allExpanded={state.allExpanded}
            canToggleAll={state.expandable.length > 0}
            onToggleAll={state.toggleAll}
            onToggle={state.toggle}
            onSelect={state.selectNode}
            onOpen={state.openDetail}
          />
        </div>
      )}
    </div>
  );
}
