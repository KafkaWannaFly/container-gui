import { z } from "zod";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
  DEFAULT_ICON_PACK_ID,
  DEFAULT_THEME_ID,
  type IconPackId,
  IconPackIdSchema,
  type ThemeId,
  ThemeIdSchema,
} from "../theme/antdTheme";
import { readLegacyJSON, zodStorage } from "./persist";

interface AppearanceState {
  themeId: ThemeId;
  iconPackId: IconPackId;
  setThemeId: (themeId: ThemeId) => void;
  setIconPackId: (iconPackId: IconPackId) => void;
}

const AppearanceSchema = z.object({
  themeId: ThemeIdSchema,
  iconPackId: IconPackIdSchema,
});

// Preferences originally lived under separate keys; read them once so the
// first launch after this refactor keeps the user's choices.
const legacy = {
  themeId: readLegacyJSON("theme", ThemeIdSchema) ?? DEFAULT_THEME_ID,
  iconPackId: readLegacyJSON("icon-pack", IconPackIdSchema) ?? DEFAULT_ICON_PACK_ID,
};

/** Theme and icon-pack selection, persisted across sessions. */
export const useAppearanceStore = create<AppearanceState>()(
  persist(
    (set) => ({
      ...legacy,
      setThemeId: (themeId) => set({ themeId }),
      setIconPackId: (iconPackId) => set({ iconPackId }),
    }),
    {
      name: "cgui:appearance",
      storage: zodStorage(AppearanceSchema),
      partialize: (state) => ({ themeId: state.themeId, iconPackId: state.iconPackId }),
    },
  ),
);
