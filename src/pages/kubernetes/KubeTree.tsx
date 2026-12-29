import { Tooltip } from "antd";
import { type KeyboardEvent, type MouseEvent, type ReactNode, useEffect, useMemo, useRef } from "react";
import { CaretRightOutlined, ExportOutlined } from "../../components/icons";
import type { useSearch } from "../../components/ui";
import type { KubeContainer, KubeNode, KubeSnapshot } from "../../types/kubernetes";
import { KubeKindIcon } from "./KubeKindIcon";
import {
  compareNodes,
  isWorkload,
  type KubeSelection,
  kindColor,
  podReady,
  podRestarts,
  relativeAge,
  restartedRecently,
  stateColor,
} from "./model";

type Row =
  | { type: "namespace"; namespace: string; depth: number; count: number; pods: number }
  | { type: "workload"; node: KubeNode; depth: number; open: boolean }
  | { type: "pod"; node: KubeNode; depth: number; open: boolean }
  | { type: "container"; pod: KubeNode; container: KubeContainer; depth: number };

function Chevron({ open, leaf, onClick }: { open?: boolean; leaf?: boolean; onClick?: () => void }) {
  if (leaf) return <span className="k8s-chev leaf" />;
  return (
    <button
      type="button"
      className="k8s-chev"
      aria-label={open ? "Collapse" : "Expand"}
      aria-expanded={open}
      onClick={(event) => {
        event.stopPropagation();
        onClick?.();
      }}
    >
      <CaretRightOutlined
        style={{
          fontSize: 10,
          transform: open ? "rotate(90deg)" : undefined,
          transition: "transform 0.12s",
        }}
      />
    </button>
  );
}

function Indents({ depth }: { depth: number }) {
  return (
    <span className="k8s-indents" aria-hidden="true">
      {Array.from({ length: depth }, (_, index) => (
        <span key={index} className="g" />
      ))}
    </span>
  );
}

function Badge({
  children,
  tip,
  tone,
}: {
  children: ReactNode;
  tip: string;
  tone?: "warn" | "err" | "muted" | undefined;
}) {
  return (
    <Tooltip title={tip}>
      {/* The empty title stops the row's native tooltip showing over this one. */}
      <span className={`k8s-badge${tone ? ` ${tone}` : ""}`} title="">
        {children}
      </span>
    </Tooltip>
  );
}

function restartTip(restarts: number, containers: KubeContainer[]): string {
  const count = `${restarts} restart${restarts === 1 ? "" : "s"} since the pod was created`;
  const last = containers
    .map((container) => container.lastRestartAt)
    .filter((time) => time != null)
    .toSorted((a, b) => Date.parse(b) - Date.parse(a))[0];
  return last ? `${count}, last one ${relativeAge(last)} ago` : count;
}

function matchesNode(search: ReturnType<typeof useSearch>, node: KubeNode): boolean {
  if (!search.active) return true;
  if (search.matchAny(node.name, node.kind, node.subtitle ?? "")) return true;
  return node.containers.some((container) => search.matchAny(container.name, container.image));
}

function rowKey(selection: KubeSelection | null, id: string, container?: string): boolean {
  return selection?.id === id && selection.container === (container ?? null);
}

function activateKey(event: KeyboardEvent<HTMLDivElement>, fn: () => void) {
  if (event.key !== "Enter" && event.key !== " ") return;
  if (event.target !== event.currentTarget) return;
  event.preventDefault();
  fn();
}

function rowDoubleClick(event: MouseEvent<HTMLDivElement>, open: () => void) {
  if ((event.target as Element).closest("button")) return;
  open();
}

export default function KubeTree({
  snapshot,
  namespaces,
  grouped,
  search,
  selected,
  expanded,
  onToggle,
  onSelect,
  onOpen,
}: {
  snapshot: KubeSnapshot;
  namespaces: string[];
  grouped: boolean;
  search: ReturnType<typeof useSearch>;
  selected: KubeSelection | null;
  expanded: Set<string>;
  onToggle: (key: string) => void;
  onSelect: (selection: KubeSelection) => void;
  onOpen: (target: {
    kind: string;
    namespace: string | null;
    name: string;
    container?: string | null;
  }) => void;
}) {
  const byId = useMemo(() => new Map(snapshot.nodes.map((node) => [node.id, node])), [snapshot.nodes]);
  const podsOfWorkload = useMemo(() => {
    const map = new Map<string, KubeNode[]>();
    for (const edge of snapshot.edges) {
      if (edge.family !== "own") continue;
      const pod = byId.get(edge.to);
      if (!pod || pod.kind !== "Pod") continue;
      const list = map.get(edge.from) ?? [];
      list.push(pod);
      map.set(edge.from, list);
    }
    for (const pods of map.values()) pods.sort(compareNodes);
    return map;
  }, [snapshot.edges, byId]);

  const rows = useMemo(() => {
    const result: Row[] = [];
    const ownedPodIds = new Set<string>();
    for (const pods of podsOfWorkload.values()) {
      for (const pod of pods) ownedPodIds.add(pod.id);
    }
    for (const ns of namespaces) {
      const workloads = snapshot.nodes
        .filter((node) => node.namespace === ns && isWorkload(node.kind))
        .toSorted(compareNodes);
      const visible = workloads.filter((workload) => {
        if (!search.active) return true;
        if (matchesNode(search, workload)) return true;
        return (podsOfWorkload.get(workload.id) ?? []).some((pod) => matchesNode(search, pod));
      });
      // Pods without a workload controller are still real objects; show them
      // as roots so a bare `kubectl run` pod never disappears from the tree.
      const orphans = snapshot.nodes
        .filter(
          (node) =>
            node.namespace === ns &&
            node.kind === "Pod" &&
            !ownedPodIds.has(node.id) &&
            (!search.active || matchesNode(search, node)),
        )
        .toSorted(compareNodes);
      if (grouped) {
        // With several namespaces, every one deserves a row so empty ones are
        // listed too; while searching, drop the ones without matches.
        if (search.active && visible.length === 0 && orphans.length === 0) continue;
        result.push({
          type: "namespace",
          namespace: ns,
          depth: 0,
          count: visible.length,
          pods: orphans.length,
        });
        if (!expanded.has(`ns:${ns}`)) continue;
      }
      const depth = grouped ? 1 : 0;
      for (const workload of visible) {
        const workloadOpen = expanded.has(`w:${workload.id}`) || search.active;
        result.push({ type: "workload", node: workload, depth, open: workloadOpen });
        if (!workloadOpen) continue;
        for (const pod of podsOfWorkload.get(workload.id) ?? []) {
          const workloadMatched = matchesNode(search, workload);
          if (!workloadMatched && !matchesNode(search, pod)) continue;
          const containerHit =
            search.active &&
            pod.containers.some((container) => search.matchAny(container.name, container.image));
          const podOpen = expanded.has(`p:${pod.id}`) || containerHit;
          result.push({ type: "pod", node: pod, depth: depth + 1, open: podOpen });
          if (!podOpen) continue;
          for (const container of pod.containers) {
            if (
              search.active &&
              !workloadMatched &&
              !search.matchAny(container.name, container.image) &&
              !search.matchAny(pod.name, pod.kind, pod.subtitle ?? "")
            ) {
              continue;
            }
            result.push({ type: "container", pod, container, depth: depth + 2 });
          }
        }
      }
      for (const pod of orphans) {
        const containerHit =
          search.active &&
          pod.containers.some((container) => search.matchAny(container.name, container.image));
        const podOpen = expanded.has(`p:${pod.id}`) || containerHit;
        result.push({ type: "pod", node: pod, depth, open: podOpen });
        if (!podOpen) continue;
        const podMatched = matchesNode(search, pod);
        for (const container of pod.containers) {
          if (search.active && !podMatched && !search.matchAny(container.name, container.image)) {
            continue;
          }
          result.push({ type: "container", pod, container, depth: depth + 1 });
        }
      }
    }
    return result;
  }, [snapshot.nodes, namespaces, grouped, search, expanded, podsOfWorkload]);

  const treeRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!selected) return;
    treeRef.current?.querySelector(".k8s-trow.sel")?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  return (
    <div ref={treeRef} className="k8s-tree" role="tree" aria-label="Kubernetes objects">
      {rows.map((row, index) => {
        if (row.type === "namespace") {
          const open = expanded.has(`ns:${row.namespace}`);
          const toggleNamespace = () => onToggle(`ns:${row.namespace}`);
          return (
            <div
              key={`ns:${row.namespace}`}
              className="k8s-trow nsrow"
              role="treeitem"
              aria-expanded={open}
              tabIndex={0}
              onKeyDown={(event) => activateKey(event, toggleNamespace)}
              onClick={toggleNamespace}
            >
              <Indents depth={row.depth} />
              <Chevron open={open} onClick={toggleNamespace} />
              <KubeKindIcon kind="Namespace" color="var(--fog)" />
              <span className="k8s-tname mono truncate">{row.namespace}</span>
              <span className="k8s-tag">
                {row.count} workload{row.count === 1 ? "" : "s"}
                {row.pods ? ` · ${row.pods} pod${row.pods === 1 ? "" : "s"}` : ""}
              </span>
              <Tooltip title={`Inspect Namespace ${row.namespace}`}>
                <button
                  type="button"
                  className="k8s-topen"
                  aria-label={`Inspect Namespace ${row.namespace}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    onOpen({ kind: "Namespace", namespace: null, name: row.namespace });
                  }}
                >
                  <ExportOutlined />
                </button>
              </Tooltip>
            </div>
          );
        }
        if (row.type === "workload") {
          const node = row.node;
          const ready = node.ready ?? 0;
          const desired = node.desired ?? 0;
          const selectedHere = rowKey(selected, node.id);
          const pick = () => onSelect({ id: node.id, container: null });
          const openHere = () => onOpen({ kind: node.kind, namespace: node.namespace, name: node.name });
          return (
            <div
              key={node.id}
              className={`k8s-trow${selectedHere ? " sel" : ""}`}
              role="treeitem"
              aria-selected={selectedHere}
              aria-expanded={row.open}
              title={`${node.kind} ${node.name} · double-click to inspect`}
              tabIndex={0}
              onKeyDown={(event) => activateKey(event, pick)}
              onClick={pick}
              onDoubleClick={(event) => rowDoubleClick(event, openHere)}
            >
              <Indents depth={row.depth} />
              <Chevron open={row.open} onClick={() => onToggle(`w:${node.id}`)} />
              <KubeKindIcon kind={node.kind} color={kindColor(node.kind)} />
              <span className="k8s-tname truncate">{node.name}</span>
              <span className="k8s-tmode truncate">{node.kind}</span>
              <span className="k8s-tright">
                {desired > 0 ? (
                  <Badge
                    tone={ready < desired ? "warn" : undefined}
                    tip={`${ready} of ${desired} ${node.kind === "Job" ? "completions succeeded" : "replicas ready"}`}
                  >
                    {ready}/{desired}
                  </Badge>
                ) : null}
                <span className="k8s-tmeta">{relativeAge(node.createdAt)}</span>
                <Tooltip title={`Inspect ${node.kind}/${node.name}`}>
                  <button
                    type="button"
                    className="k8s-topen"
                    aria-label={`Inspect ${node.kind} ${node.name}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      openHere();
                    }}
                  >
                    <ExportOutlined />
                  </button>
                </Tooltip>
              </span>
            </div>
          );
        }
        if (row.type === "pod") {
          const pod = row.node;
          const ready = podReady(pod);
          const restarts = podRestarts(pod);
          const podSelected = rowKey(selected, pod.id);
          const pick = () => onSelect({ id: pod.id, container: null });
          const openHere = () => onOpen({ kind: "Pod", namespace: pod.namespace, name: pod.name });
          return (
            <div
              key={pod.id}
              className={`k8s-trow${podSelected ? " sel" : ""}`}
              role="treeitem"
              aria-selected={podSelected}
              aria-expanded={row.open}
              title={`${pod.name} · double-click to inspect`}
              tabIndex={0}
              onKeyDown={(event) => activateKey(event, pick)}
              onClick={pick}
              onDoubleClick={(event) => rowDoubleClick(event, openHere)}
            >
              <Indents depth={row.depth} />
              <Chevron
                open={row.open}
                leaf={pod.containers.length === 0}
                onClick={() => onToggle(`p:${pod.id}`)}
              />
              <span
                className="k8s-dot"
                style={{ background: stateColor(pod.state) }}
                aria-label={pod.state ?? "Unknown"}
              />
              <span className="k8s-tname mono truncate">{pod.name}</span>
              <span className="k8s-tright">
                {restarts > 0 ? (
                  <Badge
                    tone={pod.containers.some(restartedRecently) ? "warn" : "muted"}
                    tip={restartTip(restarts, pod.containers)}
                  >
                    ↻ {restarts}
                  </Badge>
                ) : null}
                {ready.total > 1 ? (
                  <Badge
                    tone={ready.ready < ready.total ? "warn" : undefined}
                    tip={`${ready.ready} of ${ready.total} containers ready`}
                  >
                    {ready.ready}/{ready.total}
                  </Badge>
                ) : null}
                <span className="k8s-tmeta">{relativeAge(pod.createdAt)}</span>
                <Tooltip title={`Inspect Pod/${pod.name}`}>
                  <button
                    type="button"
                    className="k8s-topen"
                    aria-label={`Inspect Pod ${pod.name}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      openHere();
                    }}
                  >
                    <ExportOutlined />
                  </button>
                </Tooltip>
              </span>
            </div>
          );
        }
        const podSelected = rowKey(selected, row.pod.id, row.container.name);
        const pick = () => onSelect({ id: row.pod.id, container: row.container.name });
        const openHere = () =>
          onOpen({
            kind: "Pod",
            namespace: row.pod.namespace,
            name: row.pod.name,
            container: row.container.name,
          });
        return (
          <div
            key={`${row.pod.id}:${row.container.name}:${index}`}
            className={`k8s-trow${podSelected ? " sel" : ""}`}
            role="treeitem"
            aria-selected={podSelected}
            title={`${row.container.name} · ${row.container.image} · double-click to inspect`}
            tabIndex={0}
            onKeyDown={(event) => activateKey(event, pick)}
            onClick={pick}
            onDoubleClick={(event) => rowDoubleClick(event, openHere)}
          >
            <Indents depth={row.depth} />
            <Chevron leaf />
            <KubeKindIcon
              kind="Container"
              size={13}
              color={row.container.ready ? "var(--fog)" : "var(--amber)"}
            />
            <span className="k8s-tname mono truncate">{row.container.name}</span>
            <Tooltip title={row.container.image}>
              <span className="k8s-tmode mono k8s-timage truncate">{row.container.image}</span>
            </Tooltip>
            <span className="k8s-tright">
              {row.container.restarts > 0 ? (
                <Badge
                  tone={restartedRecently(row.container) ? "warn" : "muted"}
                  tip={restartTip(row.container.restarts, [row.container])}
                >
                  ↻ {row.container.restarts}
                </Badge>
              ) : null}
              <Tooltip title={`Inspect container ${row.container.name} in Pod/${row.pod.name}`}>
                <button
                  type="button"
                  className="k8s-topen"
                  aria-label={`Inspect container ${row.container.name}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    openHere();
                  }}
                >
                  <ExportOutlined />
                </button>
              </Tooltip>
            </span>
          </div>
        );
      })}
      {rows.length === 0 ? (
        <div className="k8s-tree-empty">
          {search.active ? "No objects match the search." : "No workloads in this namespace."}
        </div>
      ) : null}
    </div>
  );
}
