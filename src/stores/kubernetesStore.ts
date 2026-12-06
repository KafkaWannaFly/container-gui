import { z } from "zod";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { zodStorage } from "./persist";

/** Cluster picked in the settings dropdown / status bar drop-up. */
export interface ClusterSelection {
  id: string;
  name: string;
  endpoint: string;
}

/** Stable id for an endpoint typed in by the user (no kubeconfig context). */
export function customClusterId(endpoint: string): string {
  return `custom:${endpoint}`;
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
  select: (selection: ClusterSelection | null) => void;
  addEndpoint: (endpoint: string) => void;
  removeId: (id: string) => void;
  resetRemovedIds: () => void;
}

const PERSIST_VERSION = 1;
const KubernetesPreferencesSchema = z.object({
  selection: z.object({ id: z.string(), name: z.string(), endpoint: z.string() }).nullable().catch(null),
  customEndpoints: z.array(z.string()).catch([]),
  removedIds: z.array(z.string()).catch([]),
});

export const useKubernetesStore = create<KubernetesState>()(
  persist(
    (set) => ({
      selection: null,
      customEndpoints: [],
      removedIds: [],
      select: (selection) => set({ selection }),
      addEndpoint: (raw) =>
        set((state) => {
          const endpoint = raw.trim();
          if (!endpoint) return {};
          const id = customClusterId(endpoint);
          return {
            customEndpoints: state.customEndpoints.includes(endpoint)
              ? state.customEndpoints
              : [...state.customEndpoints, endpoint],
            removedIds: state.removedIds.filter((item) => item !== id),
          };
        }),
      removeId: (id) =>
        set((state) => ({
          customEndpoints: id.startsWith("custom:")
            ? state.customEndpoints.filter((item) => customClusterId(item) !== id)
            : state.customEndpoints,
          removedIds: state.removedIds.includes(id) ? state.removedIds : [...state.removedIds, id],
          selection: state.selection?.id === id ? null : state.selection,
        })),
      resetRemovedIds: () => set({ removedIds: [] }),
    }),
    {
      name: "cgui:kubernetes",
      version: PERSIST_VERSION,
      storage: zodStorage(KubernetesPreferencesSchema, PERSIST_VERSION),
      partialize: (state) => ({
        selection: state.selection,
        customEndpoints: state.customEndpoints,
        removedIds: state.removedIds,
      }),
    },
  ),
);
