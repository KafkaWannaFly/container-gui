import { create } from "zustand";
import type { LogLevelFilter, LogViewMode } from "../components/logs";
import { DEFAULT_TAIL } from "../pages/logs/model";

export interface UnifiedLogsFilterState {
  /** Explicitly selected source IDs; null means use smart defaults until the user changes selection. */
  selectedIds: string[] | null;
  level: LogLevelFilter;
  tail: string;
  view: LogViewMode;
  query: string;
}

const INITIAL_FILTER: UnifiedLogsFilterState = {
  selectedIds: null,
  level: "all",
  tail: DEFAULT_TAIL,
  view: "merged",
  query: "",
};

interface LogsFilterStore {
  /** Kept per connection scope (Docker endpoint + K8s cluster) so switching runtimes doesn't leak filters. */
  byScope: Record<string, UnifiedLogsFilterState>;
  setFilter: (scopeKey: string, patch: Partial<UnifiedLogsFilterState>) => void;
}

/**
 * Session-lifetime filter state for the unified /logs page. Kept in memory (not persisted to
 * localStorage) so navigating to another page and back restores source/level/tail/search filters,
 * while an app restart starts from fresh smart defaults rather than stale container/pod IDs.
 */
export const useLogsFilterStore = create<LogsFilterStore>()((set) => ({
  byScope: {},
  setFilter: (scopeKey, patch) =>
    set((state) => {
      const prev = state.byScope[scopeKey] ?? INITIAL_FILTER;
      return {
        byScope: { ...state.byScope, [scopeKey]: { ...prev, ...patch } },
      };
    }),
}));
