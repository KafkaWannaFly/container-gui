import type { ThemeConfig } from "antd";
import {
  auroraTheme,
  greenDeckTheme,
  highPerformanceTheme,
  immersiveEntertainmentTheme,
  linearTheme,
  liquidGlassTheme,
  memphisTheme,
} from "./themes/darkThemes";
import {
  continuousCommerceTheme,
  flatDesignTheme,
  flip7Theme,
  genesisTheme,
  origamiTheme,
  rawblockTheme,
  shopvibeTheme,
  swissMinimalTheme,
  voiceboxTheme,
} from "./themes/lightThemes";
import type { AppTheme, ThemeId } from "./types";

export { ICON_PACKS, getIconPack } from "./iconPacks";
export {
  auroraTheme,
  greenDeckTheme,
  highPerformanceTheme,
  immersiveEntertainmentTheme,
  linearTheme,
  liquidGlassTheme,
  memphisTheme,
} from "./themes/darkThemes";
export {
  continuousCommerceTheme,
  flatDesignTheme,
  flip7Theme,
  genesisTheme,
  origamiTheme,
  rawblockTheme,
  shopvibeTheme,
  swissMinimalTheme,
  voiceboxTheme,
} from "./themes/lightThemes";
export {
  DEFAULT_ICON_PACK_ID,
  DEFAULT_THEME_ID,
  DEFAULT_THEME_RADII,
  ICON_PACK_IDS,
  IconPackIdSchema,
  THEME_IDS,
  ThemeIdSchema,
  type AppTheme,
  type IconPack,
  type IconPackId,
  type ThemeFonts,
  type ThemeId,
  type ThemePalette,
  type ThemeRadii,
} from "./types";

export const THEMES: readonly AppTheme[] = [
  highPerformanceTheme,
  auroraTheme,
  continuousCommerceTheme,
  immersiveEntertainmentTheme,
  flatDesignTheme,
  flip7Theme,
  genesisTheme,
  greenDeckTheme,
  linearTheme,
  liquidGlassTheme,
  memphisTheme,
  swissMinimalTheme,
  origamiTheme,
  rawblockTheme,
  shopvibeTheme,
  voiceboxTheme,
].toSorted((a, b) => a.name.localeCompare(b.name));

export const antdTheme: ThemeConfig = linearTheme.antd;

export function getTheme(id: ThemeId): AppTheme {
  return THEMES.find((t) => t.id === id) ?? linearTheme;
}
