import { tailToNumber } from "../../components/logs/logBuffer";
import type { LogLine, LogSource } from "../../components/logs/logModel";
import type { ContainerSummary } from "../../types/docker";
import type { KubePodLogTarget, KubeSnapshot } from "../../types/kubernetes";
import { stateColor as kubeStateColor, workloadOfPod } from "../kubernetes/model";

/** Soft cap on simultaneously open log targets (Docker channels + K8s pod/container streams). */
export const MAX_STREAM_BUDGET = 30;
/** Initial default selection tries to stay around this many targets. */
const INITIAL_SELECTION_TARGET = 12;
const MAX_PER_DEFAULT_SCOPE = 8;

export const MAX_LINES = 20_000;
export const DROP_CHUNK = 2_000;

export const DEFAULT_TAIL = "500";
export const TAIL_OPTIONS = [
  { value: "100", label: "Last 100 / source" },
  { value: "500", label: "Last 500 / source" },
  { value: "1000", label: "Last 1000 / source" },
  { value: "all", label: "All lines" },
];

export type UnifiedKind = "docker" | "k8s";
export type ScopeKind = "compose" | "standalone" | "namespace";
export type GroupByMode = "scope" | "workload" | "flat";

export interface UnifiedLogSource extends LogSource {
  kind: UnifiedKind;
  scopeKind: ScopeKind;
  scopeKey: string;
  scopeName: string;
  workload: string;
  workloadKind: string;
  workloadLabel: string;
  origin: string;
  exportTag: string;
  pickerSub: string;
  pickerSearch: string;
  running: boolean;
  containerId?: string;
  pod?: string;
  container?: string;
  namespace?: string;
}

export interface SourcePickerGroup {
  key: string;
  kind: UnifiedKind;
  title: string;
  chip: string;
  meta: string;
  order: number;
  members: UnifiedLogSource[];
}

export interface SourcePickerModel {
  mode: GroupByMode;
  query: string;
  groups: SourcePickerGroup[];
  flatSources: UnifiedLogSource[];
  expandableKeys: string[];
  visibleMembers: UnifiedLogSource[];
}

export type StreamSubscription =
  | {
      key: string;
      kind: "docker";
      containerId: string;
      sourceIds: string[];
      origin: string;
      tailLines: number | null;
    }
  | {
      key: string;
      kind: "k8s";
      namespace: string;
      targets: KubePodLogTarget[];
      sourceIds: string[];
      origin: string;
      tailLines: number | null;
    };

const DOCKER_STATE_COLORS: Record<string, string> = {
  running: "var(--green)",
  exited: "var(--coral)",
  paused: "var(--amber)",
  created: "var(--fog)",
  dead: "var(--coral)",
  restarting: "var(--amber)",
};

const PALETTE = [
  "var(--teal)",
  "var(--lav)",
  "var(--amber)",
  "var(--green)",
  "var(--coral)",
  "var(--violet)",
  "#4db2ff",
  "#f472b6",
  "#34d399",
  "#fb923c",
];

export function dockerSourceId(containerId: string): string {
  return `docker:${containerId}`;
}

export function k8sSourceId(namespace: string, pod: string, container: string): string {
  return `k8s:${namespace}/${pod}/${container}`;
}

function dockerDisplayName(ctr: ContainerSummary): string {
  return (ctr.names[0] ?? ctr.id.slice(0, 12)).replace(/^\//, "");
}

function k8sWorkloadLeafLabel(pod: string, container: string): string {
  const last = pod.split("-").pop() ?? pod;
  const podPart = last.length <= 5 && /[a-z]/.test(last) ? last : pod;
  return `${podPart}/${container}`;
}

function isSystemNamespace(name: string): boolean {
  return name.startsWith("kube-");
}

/** Combines Docker container summaries and a Kubernetes snapshot into one flat source catalog. */
export function buildUnifiedCatalog(
  containers: readonly ContainerSummary[],
  snapshot: KubeSnapshot | undefined,
): UnifiedLogSource[] {
  const out: UnifiedLogSource[] = [];

  for (const ctr of containers) {
    const name = dockerDisplayName(ctr);
    const project = ctr.composeProject;
    const service = ctr.composeService ?? name;
    const label = project ? service : name;
    const running = ctr.state === "running";
    const origin = project
      ? `Docker · ${name} (compose project ${project})`
      : `Docker · ${name} (standalone container)`;
    const pickerSub = running ? (label !== name ? name : `ctr ${ctr.id.slice(0, 8)}`) : ctr.state;
    out.push({
      id: dockerSourceId(ctr.id),
      kind: "docker",
      label,
      secondary: label !== name ? name : null,
      color: PALETTE[out.length % PALETTE.length] ?? "var(--teal)",
      state: ctr.state,
      stateColor: DOCKER_STATE_COLORS[ctr.state] ?? "var(--fog)",
      scopeKind: project ? "compose" : "standalone",
      scopeKey: project ?? "__standalone",
      scopeName: project ?? "Standalone",
      workload: service,
      workloadKind: project ? "Service" : "Container",
      workloadLabel: name,
      origin,
      exportTag: project ? `docker:${project}/${service}` : `docker:${name}`,
      pickerSub,
      running,
      containerId: ctr.id,
      pickerSearch: "",
    });
  }

  const snapshotNodes = snapshot?.nodes ?? [];
  const edges = snapshot?.edges ?? [];
  const byId = new Map(snapshotNodes.map((node) => [node.id, node]));

  for (const node of snapshotNodes) {
    if (node.kind !== "Pod" || node.containers.length === 0) continue;
    const namespace = node.namespace;
    const ownerId = workloadOfPod(node.id, edges);
    const owner = ownerId ? byId.get(ownerId) : undefined;
    const ownerKind = owner?.kind ?? ownerId?.split("/")[0];
    const workload = owner?.name ?? (ownerId ? (ownerId.split("/").pop() ?? node.name) : node.name);
    const workloadKind = ownerKind ?? (workload === node.name ? "Pod" : "Workload");
    const multiCtr = node.containers.length > 1;
    const running = node.state === "Running";

    for (const ctr of node.containers) {
      const lastSeg = node.name.split("-").pop() ?? "";
      const hashSuffix = lastSeg.length <= 5 && /[a-z]/.test(lastSeg);
      const podLabel = workloadKind !== "Pod" && hashSuffix ? `${workload}/${lastSeg}` : node.name;
      const label = multiCtr ? `${podLabel}/${ctr.name}` : podLabel;
      const state = ctr.state || node.state;
      const origin = `Kubernetes · ${namespace}/${node.name} · ${ctr.name}`;
      out.push({
        id: k8sSourceId(namespace, node.name, ctr.name),
        kind: "k8s",
        label,
        secondary: ctr.name,
        color: PALETTE[out.length % PALETTE.length] ?? "var(--teal)",
        state: node.state || state,
        stateColor: kubeStateColor(node.state || state),
        scopeKind: "namespace",
        scopeKey: namespace,
        scopeName: namespace,
        workload,
        workloadKind,
        workloadLabel: k8sWorkloadLeafLabel(node.name, ctr.name),
        origin,
        exportTag: `k8s:${namespace}/${node.name}/${ctr.name}`,
        pickerSub: `${ctr.name} · ${namespace}`,
        running: running || state === "Running",
        pod: node.name,
        container: ctr.name,
        namespace,
        pickerSearch: "",
      });
    }
  }

  // Keep Docker sources first and Standalone after named Compose projects; K8s namespaces alphabetical.
  const scopeRank = (s: UnifiedLogSource) => (s.scopeKind === "standalone" ? 1 : 0);
  out.sort(
    (a, b) =>
      (a.kind === b.kind ? 0 : a.kind === "docker" ? -1 : 1) ||
      scopeRank(a) - scopeRank(b) ||
      a.scopeName.localeCompare(b.scopeName) ||
      a.label.localeCompare(b.label) ||
      a.id.localeCompare(b.id),
  );

  for (let i = 0; i < out.length; i++) {
    const s = out[i];
    if (!s) continue;
    s.color = PALETTE[i % PALETTE.length] ?? "var(--teal)";
    s.pickerSearch = [
      s.label,
      s.workloadLabel,
      s.origin,
      s.pickerSub,
      s.workload,
      s.workloadKind,
      s.containerId ? dockerShortId(s.containerId) : "",
      s.container ?? "",
      s.namespace ?? "",
      s.scopeKind === "compose" ? s.scopeName : "",
      s.scopeKind === "compose"
        ? "compose project"
        : s.scopeKind === "namespace"
          ? "namespace"
          : "standalone",
    ]
      .join(" ")
      .toLowerCase();
  }

  return out;
}

function dockerShortId(id: string): string {
  return id.replace(/^sha256:/, "").slice(0, 12);
}

export function hiddenFromSelected(
  sources: readonly UnifiedLogSource[],
  selectedIds: Iterable<string>,
): string[] {
  const selected = new Set(selectedIds);
  return sources.filter((s) => !selected.has(s.id)).map((s) => s.id);
}

export function countEnabledSources(
  sources: readonly UnifiedLogSource[],
  hidden: ReadonlySet<string>,
): number {
  return sources.reduce((n, s) => n + (hidden.has(s.id) ? 0 : 1), 0);
}

/** Default hidden IDs: stream the first Compose project and one user/non-system namespace. */
export function defaultHiddenIds(
  sources: readonly UnifiedLogSource[],
  preferredNamespaces: readonly string[] = [],
): string[] {
  const selected = new Set<string>();
  const dockerRunning = sources.filter((s) => s.kind === "docker" && s.running);
  const firstProject = dockerRunning.find((s) => s.scopeKind === "compose")?.scopeName;
  if (firstProject) {
    for (const s of dockerRunning
      .filter((d) => d.scopeName === firstProject)
      .slice(0, MAX_PER_DEFAULT_SCOPE)) {
      selected.add(s.id);
    }
  } else {
    for (const s of dockerRunning.slice(0, MAX_PER_DEFAULT_SCOPE)) selected.add(s.id);
  }

  const k8sRunning = sources.filter((s) => s.kind === "k8s" && s.running);
  const namespaces = [...new Set(k8sRunning.map((s) => s.namespace ?? ""))].filter(Boolean);
  const preferred = new Set(preferredNamespaces.filter((n) => n !== "__all" && namespaces.includes(n)));
  const sortedNamespaces = [...namespaces].toSorted((a, b) => {
    const aPref = preferred.has(a) ? 0 : isSystemNamespace(a) ? 2 : 1;
    const bPref = preferred.has(b) ? 0 : isSystemNamespace(b) ? 2 : 1;
    if (aPref !== bPref) return aPref - bPref;
    if (a === "default") return -1;
    if (b === "default") return 1;
    return a.localeCompare(b);
  });
  const k8sNamespace = sortedNamespaces[0];
  if (k8sNamespace) {
    for (const s of k8sRunning.filter((k) => k.namespace === k8sNamespace).slice(0, MAX_PER_DEFAULT_SCOPE)) {
      selected.add(s.id);
    }
  }

  if (selected.size === 0 && sources.length > 0) {
    // Fallback when the preferred project/namespace have nothing running.
    const running = sources.filter((s) => s.running);
    const fallback = running.length > 0 ? running : [...sources];
    for (const s of fallback.slice(0, INITIAL_SELECTION_TARGET)) selected.add(s.id);
  }
  const capped = [...selected].slice(0, MAX_STREAM_BUDGET);
  return hiddenFromSelected(sources, capped);
}

/** Groups the picker tree by Project/Namespace, Workload, or Flat, narrowed by `query`. */
export function buildSourcePickerModel(
  sources: readonly UnifiedLogSource[],
  groupBy: GroupByMode,
  query: string,
): SourcePickerModel {
  const q = query.trim().toLowerCase();
  const matchSrc = (src: UnifiedLogSource) => !q || src.pickerSearch.includes(q);
  const allVisibleMembers: UnifiedLogSource[] = [];

  if (groupBy === "flat") {
    const flatSources = sources.filter(matchSrc);
    allVisibleMembers.push(...flatSources);
    return {
      mode: groupBy,
      query: q,
      groups: [],
      flatSources,
      expandableKeys: [],
      visibleMembers: allVisibleMembers,
    };
  }

  const rawGroups: SourcePickerGroup[] = [];
  for (const kind of ["docker", "k8s"] as const) {
    const list = sources.filter((s) => s.kind === kind);
    const map = new Map<string, SourcePickerGroup>();
    for (const src of list) {
      if (groupBy === "scope") {
        const keyId = src.scopeKind === "standalone" ? "__standalone" : src.scopeKey;
        if (!map.has(keyId)) {
          map.set(keyId, {
            key: `scope:${kind}:${keyId}`,
            kind,
            title: src.scopeName,
            chip:
              src.scopeKind === "compose"
                ? "Compose"
                : src.scopeKind === "namespace"
                  ? "Namespace"
                  : "Ungrouped",
            meta: "",
            order: src.scopeKind === "standalone" ? 2 : 0,
            members: [],
          });
        }
        map.get(keyId)?.members.push(src);
      } else {
        const meta = src.kind === "docker" ? src.scopeName : (src.namespace ?? "");
        const gKey = `${meta}::${src.workload}`;
        if (!map.has(gKey)) {
          map.set(gKey, {
            key: `wl:${kind}:${encodeURIComponent(gKey)}`,
            kind,
            title: src.workload,
            chip: src.workloadKind,
            meta: src.scopeKind === "standalone" ? "standalone" : meta,
            order: 0,
            members: [],
          });
        }
        map.get(gKey)?.members.push(src);
      }
    }
    const listGroups = [...map.values()];
    for (const g of listGroups) {
      if (groupBy === "workload") g.order = 0;
      const hasDefault = g.members.some((m) => m.running && m.scopeKind !== "standalone" && m.workload);
      if (groupBy === "workload" && hasDefault) g.order = -1;
      if (groupBy === "scope" && g.order === 0) {
        const runningCount = g.members.filter((m) => m.running).length;
        g.order = runningCount > 0 ? 0 : 1;
      }
    }
    const sorted = listGroups.toSorted(
      (a, b) =>
        a.order - b.order ||
        a.title.localeCompare(b.title) ||
        a.meta.localeCompare(b.meta) ||
        a.key.localeCompare(b.key),
    );
    rawGroups.push(...sorted);
  }

  const groups: SourcePickerGroup[] = [];
  for (const raw of rawGroups) {
    const selfMatch =
      Boolean(q) &&
      (raw.title.toLowerCase().includes(q) ||
        raw.chip.toLowerCase().includes(q) ||
        raw.meta.toLowerCase().includes(q));
    const members = selfMatch ? raw.members : raw.members.filter(matchSrc);
    if (!members.length) continue;
    groups.push({ ...raw, members });
    allVisibleMembers.push(...members);
  }

  return {
    mode: groupBy,
    query: q,
    groups,
    flatSources: [],
    expandableKeys: groups.map((g) => g.key),
    visibleMembers: allVisibleMembers,
  };
}

/** Default collapsed groups: groups with zero selected sources (expanded groups stay open). */
export function defaultCollapsedGroups(
  sources: readonly UnifiedLogSource[],
  hidden: ReadonlySet<string>,
  groupBy: Exclude<GroupByMode, "flat">,
): Set<string> {
  const model = buildSourcePickerModel(sources, groupBy, "");
  const collapsed = new Set<string>();
  for (const group of model.groups) {
    if (group.members.every((m) => hidden.has(m.id))) collapsed.add(group.key);
  }
  return collapsed;
}

/** Toggles a group/leaf list of IDs against the hidden set (all-on -> all hidden; otherwise all enabled). */
export function toggleMemberIds(hidden: ReadonlySet<string>, memberIds: readonly string[]): Set<string> {
  const next = new Set(hidden);
  const allOn = memberIds.every((id) => !next.has(id));
  for (const id of memberIds) {
    if (allOn) next.add(id);
    else next.delete(id);
  }
  return next;
}

/** Budget check: returns a human-readable error when enabling would exceed the stream budget. */
export function streamBudgetError(
  sources: readonly UnifiedLogSource[],
  nextHidden: ReadonlySet<string>,
  budget = MAX_STREAM_BUDGET,
): string | null {
  const enabled = countEnabledSources(sources, nextHidden);
  if (enabled <= budget) return null;
  return `Stream budget: selecting ${enabled} sources exceeds the ${budget}-stream limit. Deselect another group or narrow the filter.`;
}

export function compareLogLines(a: LogLine, b: LogLine): number {
  if (a.sortKey === b.sortKey) return a.seq - b.seq;
  return a.sortKey < b.sortKey ? -1 : 1;
}

/** Splits selected sources into stream subscriptions: one per Docker container, one per K8s namespace. */
export function buildStreamSubscriptions(
  selectedSources: readonly UnifiedLogSource[],
  tail: string,
): StreamSubscription[] {
  const tailLines = tailToNumber(tail);
  const subs: StreamSubscription[] = [];
  const k8sByNs = new Map<string, UnifiedLogSource[]>();

  for (const src of selectedSources) {
    if (src.kind === "docker" && src.containerId) {
      subs.push({
        key: `${src.id}:${tail}`,
        kind: "docker",
        containerId: src.containerId,
        sourceIds: [src.id],
        origin: src.origin,
        tailLines,
      });
    } else if (src.kind === "k8s" && src.namespace && src.pod) {
      const list = k8sByNs.get(src.namespace) ?? [];
      list.push(src);
      k8sByNs.set(src.namespace, list);
    }
  }

  for (const [namespace, list] of [...k8sByNs.entries()].toSorted((a, b) => a[0].localeCompare(b[0]))) {
    const sorted = list.toSorted((a, b) => a.id.localeCompare(b.id));
    const targets: KubePodLogTarget[] = sorted
      .filter((s): s is UnifiedLogSource & { pod: string; container: string } => Boolean(s.pod))
      .map((s) => ({ pod: s.pod, container: s.container ?? "" }));
    const key = `k8s:${namespace}:${sorted.map((s) => s.id).join("|")}:${tail}`;
    subs.push({
      key,
      kind: "k8s",
      namespace,
      targets,
      sourceIds: sorted.map((s) => s.id),
      origin: `Kubernetes · ${namespace} (${targets.length} target${targets.length === 1 ? "" : "s"})`,
      tailLines,
    });
  }

  return subs;
}
