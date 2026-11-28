import type { ReactNode } from "react";
import { create } from "zustand";

export interface PaletteCommand {
  id: string;
  group: string;
  label: string;
  keywords?: string;
  icon: ReactNode;
  badge?: string;
  danger?: boolean;
  disabled?: boolean;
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
  setPageCommands: (pageCommands) => set({ pageCommands }),
}));
