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
import { migrateWith, readLegacyJSON, retireLegacyKeys, zodStorage } from "./persist";

interface AppearanceState {
  themeId: ThemeId;
  iconPackId: IconPackId;
  setThemeId: (themeId: ThemeId) => void;
  setIconPackId: (iconPackId: IconPackId) => void;
}

const AppearanceSchema = z.object({
  themeId: ThemeIdSchema.catch(DEFAULT_THEME_ID),
  iconPackId: IconPackIdSchema.catch(DEFAULT_ICON_PACK_ID),
});
const PERSIST_VERSION = 1;
const LEGACY_KEYS = ["theme", "icon-pack"] as const;

// Preferences originally lived under separate keys; read them once so the
// first launch after this refactor keeps the user's choices.
const legacy = {
  themeId: readLegacyJSON(LEGACY_KEYS[0], ThemeIdSchema) ?? DEFAULT_THEME_ID,
  iconPackId: readLegacyJSON(LEGACY_KEYS[1], IconPackIdSchema) ?? DEFAULT_ICON_PACK_ID,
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
      version: PERSIST_VERSION,
      storage: zodStorage(AppearanceSchema, PERSIST_VERSION),
      migrate: migrateWith(AppearanceSchema, () => legacy),
      partialize: (state) => ({ themeId: state.themeId, iconPackId: state.iconPackId }),
    },
  ),
);

retireLegacyKeys(useAppearanceStore, LEGACY_KEYS);
