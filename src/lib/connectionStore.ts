import { create } from "zustand";

/** Endpoint picked in the settings dropdown, with the label it shows there. */
export interface EndpointSelection {
  endpoint: string;
  name: string;
}

interface ConnectionStore {
  /**
   * The last endpoint picked in settings. It is applied to the session even
   * when the engine is down, so pages can read which connection the user
   * chose; `null` means "follow the live session endpoint".
   */
  selection: EndpointSelection | null;
  select: (selection: EndpointSelection | null) => void;
}

export const useConnectionStore = create<ConnectionStore>((set) => ({
  selection: null,
  select: (selection) => set({ selection }),
}));
