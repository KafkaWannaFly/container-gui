import { Button } from "antd";
import type { CSSProperties } from "react";
import {
  ExpandAltOutlined,
  InfoCircleOutlined,
  ReloadOutlined,
  SearchOutlined,
  ShrinkOutlined,
  WarningOutlined,
} from "../../components/icons";
import { usePageCommands } from "../../hooks/usePageCommands";
import { kindLabel } from "./model";
import { GraphPanel } from "./workspace/GraphPanel";
import { DEFAULT_NAMESPACES } from "./workspace/helpers";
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

  const defaultNamespacesShown =
    !state.allPicked &&
    state.shownNamespaces.length === DEFAULT_NAMESPACES.length &&
    DEFAULT_NAMESPACES.every((name) => state.shownNamespaces.includes(name));
  const allNamespacesShown = state.allPicked;
  const allKindsShown =
    state.presentKinds.length > 0 && state.shownKinds.length === state.presentKinds.length;
  const defaultKindsShown =
    state.shownKinds.length === state.defaultKinds.length &&
    state.defaultKinds.every((kind) => state.shownKinds.includes(kind));
  const selectedNode = state.activeSelection
    ? snapshot?.nodes.find((node) => node.id === state.activeSelection?.id)
    : undefined;

  usePageCommands([
    {
      id: "kube.workspace.refresh",
      group: "Kubernetes",
      label: "Refresh cluster snapshot",
      keywords: "refresh reload snapshot kubernetes cluster",
      icon: <ReloadOutlined />,
      badge: snapshotQuery.isFetching ? "refreshing" : undefined,
      disabled: !selection?.endpoint || snapshotQuery.isFetching,
      action: () => void snapshotQuery.refetch(),
    },
    {
      id: "kube.workspace.toggle-expand",
      group: "Kubernetes",
      label: state.allExpanded ? "Collapse all objects" : "Expand all objects",
      keywords: "expand collapse tree objects kubernetes",
      icon: state.allExpanded ? <ShrinkOutlined /> : <ExpandAltOutlined />,
      badge: state.allExpanded ? "expanded" : "collapsed",
      disabled: state.expandable.length === 0,
      action: state.toggleAll,
    },
    {
      id: "kube.namespaces.all",
      group: "Filters",
      label: "Show all namespaces",
      keywords: "namespaces all filter kubernetes",
      icon: <InfoCircleOutlined />,
      disabled: !snapshot || allNamespacesShown || state.allNamespaces.length === 0,
      action: () => state.selectNamespaces(state.allNamespaces),
    },
    {
      id: "kube.namespaces.reset",
      group: "Filters",
      label: "Reset namespaces to default",
      keywords: "namespaces reset default filter kubernetes",
      icon: <InfoCircleOutlined />,
      disabled: !snapshot || defaultNamespacesShown,
      action: () => state.selectNamespaces(DEFAULT_NAMESPACES),
    },
    {
      id: "kube.namespaces.system",
      group: "Filters",
      label: state.systemAction.pressed ? "Hide system namespaces" : "Show system namespaces",
      keywords: "system namespaces kube-system filter kubernetes",
      icon: <InfoCircleOutlined />,
      badge: state.systemAction.pressed ? "shown" : "hidden",
      disabled: !snapshot || state.systemAction.disabled,
      action: () => state.selectNamespaces(state.systemAction.next),
    },
    {
      id: "kube.kinds.all",
      group: "Filters",
      label: "Show all object types",
      keywords: "types kinds all filter kubernetes objects",
      icon: <InfoCircleOutlined />,
      badge: `${state.shownKinds.length}/${state.presentKinds.length}`,
      disabled: !snapshot || allKindsShown,
      action: () => state.showKinds(state.presentKinds),
    },
    {
      id: "kube.kinds.reset",
      group: "Filters",
      label: "Reset object types to defaults",
      keywords: "types kinds reset default filter kubernetes objects",
      icon: <InfoCircleOutlined />,
      disabled: !snapshot || defaultKindsShown,
      action: () => state.showKinds(state.defaultKinds),
    },
    {
      id: "kube.selection.open",
      group: "Kubernetes",
      label:
        selectedNode && state.activeSelection
          ? `Open ${kindLabel(selectedNode.kind)} ${selectedNode.name}${
              state.activeSelection.container ? ` / ${state.activeSelection.container}` : ""
            }`
          : "Open selected object",
      keywords: "open selected object detail kubernetes",
      icon: <InfoCircleOutlined />,
      disabled: !selectedNode || !state.activeSelection,
      action: () => {
        if (!selectedNode || !state.activeSelection) return;
        state.openDetail({
          kind: selectedNode.kind,
          namespace: selectedNode.namespace,
          name: selectedNode.name,
          ...(state.activeSelection.container ? { container: state.activeSelection.container } : {}),
        });
      },
    },
    {
      id: "kube.selection.clear",
      group: "Kubernetes",
      label: "Clear selected object",
      keywords: "clear selection deselect object kubernetes",
      icon: <WarningOutlined />,
      disabled: !state.activeSelection,
      action: () => state.setSelected(null),
    },
    {
      id: "kube.search.clear",
      group: "Filters",
      label: "Clear object search",
      keywords: "clear search filter query kubernetes",
      icon: <SearchOutlined />,
      disabled: !state.search.active,
      action: () => state.search.setQuery(""),
    },
  ]);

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

          <Button
            type="text"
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
