import type { ThemeConfig } from "antd";
import {
  auroraTheme,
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
  swissMinimalTheme,
  voiceboxTheme,
} from "./themes/lightThemes";
import type { AppTheme, ThemeId } from "./types";

export { ICON_PACKS, getIconPack } from "./iconPacks";
export {
  auroraTheme,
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
  swissMinimalTheme,
  voiceboxTheme,
} from "./themes/lightThemes";
export {
  DEFAULT_ICON_PACK_ID,
  DEFAULT_THEME_ID,
  ICON_PACK_IDS,
  IconPackIdSchema,
  THEME_IDS,
  ThemeIdSchema,
  type AppTheme,
  type IconPack,
  type IconPackId,
  type ThemeId,
  type ThemePalette,
} from "./types";

export const THEMES: readonly AppTheme[] = [
  highPerformanceTheme,
  auroraTheme,
  continuousCommerceTheme,
  immersiveEntertainmentTheme,
  flatDesignTheme,
  flip7Theme,
  genesisTheme,
  linearTheme,
  liquidGlassTheme,
  memphisTheme,
  swissMinimalTheme,
  origamiTheme,
  voiceboxTheme,
].toSorted((a, b) => a.name.localeCompare(b.name));

export const antdTheme: ThemeConfig = linearTheme.antd;

export function getTheme(id: ThemeId): AppTheme {
  return THEMES.find((t) => t.id === id) ?? linearTheme;
}
