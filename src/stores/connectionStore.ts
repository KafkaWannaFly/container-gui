import { z } from "zod";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { migrateWith, readLegacyJSON, retireLegacyKeys, zodStorage } from "./persist";

/** Endpoint picked in the settings dropdown, with the label it shows there. */
export interface EndpointSelection {
  endpoint: string;
  name: string;
}

interface ConnectionState {
  /**
   * The last endpoint picked in settings. It is applied to the session even
   * when the engine is down, so pages can read which connection the user
   * chose; `null` means "follow the live session endpoint".
   */
  selection: EndpointSelection | null;
  /** Endpoints typed into the settings dropdown. */
  customEndpoints: string[];
  /** Endpoints hidden from the dropdown until the next context scan. */
  removedEndpoints: string[];
  /**
   * Bumped on every endpoint switch request. Each switcher hook instance
   * shares it, so only the latest request's reply is applied.
   */
  switchSeq: number;
  /** Start a switch; returns its sequence number. */
  beginSwitch: () => number;
  select: (selection: EndpointSelection | null) => void;
  addEndpoint: (endpoint: string) => void;
  removeEndpoint: (endpoint: string) => void;
  resetRemovedEndpoints: () => void;
}

const StringListSchema = z.array(z.string());
const ConnectionPreferencesSchema = z.object({
  customEndpoints: StringListSchema.catch([]),
  removedEndpoints: StringListSchema.catch([]),
});
const PERSIST_VERSION = 1;
const LEGACY_KEYS = ["custom-endpoints", "removed-endpoints"] as const;

// Endpoint lists originally lived under separate keys; read them once so the
// first launch after this refactor keeps the user's custom endpoints.
const legacy = {
  customEndpoints: readLegacyJSON(LEGACY_KEYS[0], StringListSchema) ?? [],
  removedEndpoints: readLegacyJSON(LEGACY_KEYS[1], StringListSchema) ?? [],
};

export const useConnectionStore = create<ConnectionState>()(
  persist(
    (set, get) => ({
      selection: null,
      ...legacy,
      switchSeq: 0,
      beginSwitch: () => {
        const next = get().switchSeq + 1;
        set({ switchSeq: next });
        return next;
      },
      select: (selection) => set({ selection }),
      addEndpoint: (raw) =>
        set((state) => {
          const endpoint = raw.trim();
          if (!endpoint) return {};
          return {
            customEndpoints: state.customEndpoints.includes(endpoint)
              ? state.customEndpoints
              : [...state.customEndpoints, endpoint],
            removedEndpoints: state.removedEndpoints.filter((item) => item !== endpoint),
          };
        }),
      removeEndpoint: (endpoint) =>
        set((state) => ({
          customEndpoints: state.customEndpoints.filter((item) => item !== endpoint),
          removedEndpoints: state.removedEndpoints.includes(endpoint)
            ? state.removedEndpoints
            : [...state.removedEndpoints, endpoint],
          selection: state.selection?.endpoint === endpoint ? null : state.selection,
        })),
      resetRemovedEndpoints: () => set({ removedEndpoints: [] }),
    }),
    {
      name: "cgui:connection",
      version: PERSIST_VERSION,
      storage: zodStorage(ConnectionPreferencesSchema, PERSIST_VERSION),
      migrate: migrateWith(ConnectionPreferencesSchema, () => legacy),
      partialize: (state) => ({
        customEndpoints: state.customEndpoints,
        removedEndpoints: state.removedEndpoints,
      }),
    },
  ),
);

retireLegacyKeys(useConnectionStore, LEGACY_KEYS);
