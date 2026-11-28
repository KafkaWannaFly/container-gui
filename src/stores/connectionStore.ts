import { z } from "zod";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { readLegacyJSON, zodStorage } from "./persist";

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
  select: (selection: EndpointSelection | null) => void;
  addEndpoint: (endpoint: string) => void;
  removeEndpoint: (endpoint: string) => void;
  resetRemovedEndpoints: () => void;
}

const StringListSchema = z.array(z.string());
const ConnectionPreferencesSchema = z.object({
  customEndpoints: StringListSchema,
  removedEndpoints: StringListSchema,
});

// Endpoint lists originally lived under separate keys; read them once so the
// first launch after this refactor keeps the user's custom endpoints.
const legacy = {
  customEndpoints: readLegacyJSON("custom-endpoints", StringListSchema) ?? [],
  removedEndpoints: readLegacyJSON("removed-endpoints", StringListSchema) ?? [],
};

export const useConnectionStore = create<ConnectionState>()(
  persist(
    (set) => ({
      selection: null,
      ...legacy,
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
      storage: zodStorage(ConnectionPreferencesSchema),
      partialize: (state) => ({
        customEndpoints: state.customEndpoints,
        removedEndpoints: state.removedEndpoints,
      }),
    },
  ),
);
