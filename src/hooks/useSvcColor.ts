import { useCallback } from "react";
import { svcColor } from "../pages/containers/group/model";
import { useAppearanceStore } from "../stores/appearanceStore";
import { getTheme } from "../theme/antdTheme";

/** `svcColor` bound to the active theme; re-renders the caller when it changes. */
export function useSvcColor() {
  const mode = useAppearanceStore((state) => getTheme(state.themeId).mode);
  return useCallback((name: string) => svcColor(name, mode), [mode]);
}
