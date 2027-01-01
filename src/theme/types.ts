import type { ThemeConfig } from "antd";
import { z } from "zod";

export interface ThemePalette {
  void: string;
  carbon: string;
  obsidian: string;
  graphite: string;
  smoke: string;
  ash: string;
  fog: string;
  mist: string;
  bone: string;
  paper: string;
  lime: string;
  green: string;
  coral: string;
  teal: string;
  violet: string;
  lav: string;
  amber: string;
}

export interface ThemeFonts {
  /** Headings, detail titles, section headers, and display numerals. */
  display: string;
  /** Body copy and general UI controls. */
  ui: string;
  /** Code, logs, terminal, keyboard hints, and technical metadata. */
  mono: string;
  /** Optional OpenType feature settings for body/UI text. */
  uiFeatures?: string;
  /** Optional OpenType feature settings for monospace text. */
  monoFeatures?: string;
}

export const THEME_IDS = [
  "linear",
  "aurora",
  "high-performance",
  "continuous-commerce",
  "immersive-entertainment",
  "flat-design",
  "liquid-glass",
  "memphis",
  "swiss-minimal",
  "origami",
  "flip7",
  "genesis",
  "voicebox",
  "green-deck",
  "rawblock",
  "shopvibe",
] as const;
export const ThemeIdSchema = z.enum(THEME_IDS);
export type ThemeId = z.infer<typeof ThemeIdSchema>;
export const DEFAULT_THEME_ID: ThemeId = "linear";

export interface ThemeRadii {
  /** Small inline elements (.kbd, compact chips); also AntD borderRadiusSM and CSS --radius-sm. */
  sm: number;
  /** Controls such as buttons, inputs, and nav items; AntD borderRadius and CSS --radius-md. */
  md: number;
  /** Framed panels and medium containers (.panel); CSS --radius-lg. */
  lg: number;
  /** Cards and large surfaces (.card); AntD borderRadiusLG and CSS --radius-xl. */
  xl: number;
}

export const DEFAULT_THEME_RADII: ThemeRadii = { sm: 4, md: 6, lg: 8, xl: 12 };

export interface AppTheme {
  id: ThemeId;
  name: string;
  description: string;
  mode: "dark" | "light";
  palette: ThemePalette;
  fonts: ThemeFonts;
  radii: ThemeRadii;
  /** Swatch colors shown in the theme picker. */
  swatches: [string, string, string];
  antd: ThemeConfig;
}

export interface AntdThemeOptions {
  primaryText?: string;
  radii?: ThemeRadii;
  buttonWeight?: number;
}

export const ICON_PACK_IDS = [
  "vscode-icons",
  "catppuccin",
  "material-icon-theme",
  "fluent-color",
  "icon-park",
  "streamline-color",
  "lucide",
  "withicons-soft3d",
  "withicons-sticker",
  "withicons-anime",
  "withicons-glass",
  "withicons-gothic",
  "withicons-pastel",
] as const;
export const IconPackIdSchema = z.enum(ICON_PACK_IDS);
export type IconPackId = z.infer<typeof IconPackIdSchema>;
export const DEFAULT_ICON_PACK_ID: IconPackId = "vscode-icons";

export interface IconPack {
  id: IconPackId;
  name: string;
  description: string;
  keywords: string;
}
