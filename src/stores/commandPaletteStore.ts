import type { ReactNode } from "react";
import { create } from "zustand";

export interface PaletteCommand {
  id: string;
  group: string;
  label: string;
  keywords?: string | undefined;
  icon: ReactNode;
  badge?: string | undefined;
  danger?: boolean | undefined;
  disabled?: boolean | undefined;
  action: () => void | Promise<void>;
}

interface CommandPaletteState {
  open: boolean;
  query: string;
  activeIndex: number;
  /** Commands registered by the page that is currently mounted. */
  pageCommands: PaletteCommand[];
  openPalette: () => void;
  closePalette: () => void;
  togglePalette: () => void;
  setQuery: (query: string) => void;
  setActiveIndex: (index: number) => void;
  setPageCommands: (commands: PaletteCommand[]) => void;
  /** Merge commands from a mounted page/tab without clobbering siblings. */
  registerPageCommands: (source: string, commands: PaletteCommand[]) => void;
  unregisterPageCommands: (source: string) => void;
}

// Sibling components (page + active tab + settings sections) each register
// their own slice. The flattened list is mirrored into pageCommands so the
// palette and existing store consumers keep reading one array.
const commandSources = new Map<string, PaletteCommand[]>();

function flattenCommands(): PaletteCommand[] {
  return [...commandSources.values()].flat();
}

export const useCommandPaletteStore = create<CommandPaletteState>((set) => ({
  open: false,
  query: "",
  activeIndex: 0,
  pageCommands: [],
  openPalette: () => set({ open: true, query: "", activeIndex: 0 }),
  closePalette: () => set({ open: false }),
  togglePalette: () =>
    set((state) => (state.open ? { open: false } : { open: true, query: "", activeIndex: 0 })),
  setQuery: (query) => set({ query, activeIndex: 0 }),
  setActiveIndex: (activeIndex) => set({ activeIndex }),
  setPageCommands: (pageCommands) => {
    commandSources.clear();
    if (pageCommands.length) commandSources.set("__direct__", pageCommands);
    set({ pageCommands });
  },
  registerPageCommands: (source, commands) => {
    commandSources.set(source, commands);
    set({ pageCommands: flattenCommands() });
  },
  unregisterPageCommands: (source) => {
    commandSources.delete(source);
    set({ pageCommands: flattenCommands() });
  },
}));
