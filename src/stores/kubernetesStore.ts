import { z } from "zod";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { migrateWith, zodStorage } from "./persist";

/** Cluster picked in the settings dropdown / status bar drop-up. */
export interface ClusterSelection {
  id: string;
  name: string;
  endpoint: string;
  /** Discovered-cluster details, remembered so the status bar can restore
   * the pick at startup without a WSL scan (which would boot distros). */
  source?: "host" | "wsl";
  distro?: string | null;
  profile?: string | null;
}

/** Stable id for an endpoint typed in by the user (no kubeconfig context). */
export function customClusterId(endpoint: string): string {
  return `custom:${endpoint}`;
}

/** Only http(s) URLs without whitespace or control characters are accepted,
 * mirroring the backend's anonymous-probe validation. */
export function isValidEndpoint(endpoint: string): boolean {
  if (!endpoint.startsWith("https://") && !endpoint.startsWith("http://")) return false;
  for (const ch of endpoint) {
    const code = ch.codePointAt(0) ?? 0;
    if (/\s/.test(ch) || code < 0x20 || code === 0x7f) return false;
  }
  return true;
}

interface KubernetesState {
  /**
   * The last cluster picked. Unlike the Docker session there is no backend
   * session to follow, so the pick is persisted and restored on startup.
   */
  selection: ClusterSelection | null;
  /** Endpoints typed into the settings dropdown. */
  customEndpoints: string[];
  /** Cluster ids hidden from the dropdown until the next scan. */
  removedIds: string[];
  /**
   * Whether the user has opened the cluster list (or scanned) this session.
   * Until then discovery stays host-only: reading WSL shares boots
   * stopped distros. Not persisted — every launch starts cheap.
   */
  wslScanned: boolean;
  /** Kubernetes page kind filter; null means the default kinds. */
  hiddenKinds: string[] | null;
  /** Namespaces picked on the Kubernetes page, per cluster id. */
  namespaces: Record<string, string[]>;
  /** Objects tree panel width in pixels; null means the responsive default. */
  treeWidth: number | null;
  /** Relationships graph zoom factor. */
  graphZoom: number;
  setHiddenKinds: (kinds: string[]) => void;
  setNamespaces: (clusterId: string, namespaces: string[]) => void;
  setTreeWidth: (treeWidth: number | null) => void;
  setGraphZoom: (graphZoom: number) => void;
  select: (selection: ClusterSelection | null) => void;
  /** Returns false when the endpoint is not a valid http(s) URL. */
  addEndpoint: (endpoint: string) => boolean;
  removeId: (id: string) => void;
  resetRemovedIds: () => void;
  markWslScanned: () => void;
}

const PERSIST_VERSION = 2;
export const GRAPH_ZOOM_MIN = 0.4;
export const GRAPH_ZOOM_MAX = 2.5;
export const GRAPH_ZOOM_DEFAULT = 1;
const KubernetesPreferencesSchema = z.object({
  selection: z
    .object({
      id: z.string(),
      name: z.string(),
      endpoint: z.string(),
      source: z.enum(["host", "wsl"]).optional(),
      distro: z.string().nullable().optional(),
      profile: z.string().nullable().optional(),
    })
    .nullable()
    .catch(null),
  customEndpoints: z.array(z.string()).catch([]),
  removedIds: z.array(z.string()).catch([]),
  hiddenKinds: z.array(z.string()).nullable().catch(null),
  namespaces: z
    .record(z.string(), z.union([z.array(z.string()), z.string().transform((value) => [value])]))
    .catch({}),
  treeWidth: z.number().positive().nullable().catch(null),
  graphZoom: z.number().min(GRAPH_ZOOM_MIN).max(GRAPH_ZOOM_MAX).catch(GRAPH_ZOOM_DEFAULT),
});

const renameHostId = (id: string) => id.replace(/^windows:/, "host:");

const V1Schema = z.looseObject({
  selection: z.looseObject({ id: z.string(), source: z.string().optional() }).nullable().catch(null),
  removedIds: z.array(z.string()).catch([]),
  namespaces: z.record(z.string(), z.unknown()).catch({}),
});

/** v1 called the host side "windows", in `source` and in cluster ids. */
function migrate(persisted: unknown) {
  const legacy = V1Schema.safeParse(persisted);
  let state = persisted;
  if (legacy.success) {
    const { selection, removedIds, namespaces } = legacy.data;
    state = {
      ...legacy.data,
      selection: selection && {
        ...selection,
        id: renameHostId(selection.id),
        source: selection.source === "windows" ? "host" : selection.source,
      },
      removedIds: removedIds.map(renameHostId),
      namespaces: Object.fromEntries(
        Object.entries(namespaces).map(([id, value]) => [renameHostId(id), value]),
      ),
    };
  }
  return migrateWith(KubernetesPreferencesSchema, () => KubernetesPreferencesSchema.parse({}))(state);
}

export const useKubernetesStore = create<KubernetesState>()(
  persist(
    (set) => ({
      selection: null,
      customEndpoints: [],
      removedIds: [],
      wslScanned: false,
      hiddenKinds: null,
      namespaces: {},
      treeWidth: null,
      graphZoom: GRAPH_ZOOM_DEFAULT,
      setHiddenKinds: (hiddenKinds) => set({ hiddenKinds }),
      setNamespaces: (clusterId, namespaces) =>
        set((state) => ({ namespaces: { ...state.namespaces, [clusterId]: namespaces } })),
      setTreeWidth: (treeWidth) => set({ treeWidth }),
      setGraphZoom: (graphZoom) => set({ graphZoom }),
      select: (selection) => set({ selection }),
      addEndpoint: (raw) => {
        const endpoint = raw.trim();
        if (!isValidEndpoint(endpoint)) return false;
        const id = customClusterId(endpoint);
        set((state) => ({
          customEndpoints: state.customEndpoints.includes(endpoint)
            ? state.customEndpoints
            : [...state.customEndpoints, endpoint],
          removedIds: state.removedIds.filter((item) => item !== id),
          // Pick the new endpoint right away so the probe and status bar
          // follow it without an extra click.
          selection: { id, name: endpoint, endpoint },
        }));
        return true;
      },
      removeId: (id) =>
        set((state) => {
          const custom = id.startsWith("custom:");
          return {
            customEndpoints: custom
              ? state.customEndpoints.filter((item) => customClusterId(item) !== id)
              : state.customEndpoints,
            // A custom entry disappears with its endpoint; only discovered
            // ids need hiding until the next scan, so removedIds can't grow
            // forever with re-added custom endpoints.
            removedIds:
              custom || state.removedIds.includes(id) ? state.removedIds : [...state.removedIds, id],
            selection: state.selection?.id === id ? null : state.selection,
          };
        }),
      resetRemovedIds: () => set({ removedIds: [] }),
      markWslScanned: () => set({ wslScanned: true }),
    }),
    {
      name: "cgui:kubernetes",
      version: PERSIST_VERSION,
      storage: zodStorage(KubernetesPreferencesSchema, PERSIST_VERSION),
      migrate,
      partialize: (state) => ({
        selection: state.selection,
        customEndpoints: state.customEndpoints,
        removedIds: state.removedIds,
        hiddenKinds: state.hiddenKinds,
        namespaces: state.namespaces,
        treeWidth: state.treeWidth,
        graphZoom: state.graphZoom,
      }),
    },
  ),
);
