import { buildAntdTheme } from "../buildAntdTheme";
import { type AppTheme, DEFAULT_THEME_RADII, type ThemePalette, type ThemeRadii } from "../types";

const BE_VIETNAM_PRO = '"Be Vietnam Pro", system-ui, -apple-system, sans-serif';
const JETBRAINS_MONO = '"JetBrains Mono", ui-monospace, monospace';

const linearPalette: ThemePalette = {
  void: "#08090a",
  carbon: "#0f1011",
  obsidian: "#161718",
  graphite: "#23252a",
  smoke: "#383b3f",
  ash: "#62666d",
  fog: "#8a8f98",
  mist: "#d0d6e0",
  bone: "#e5e5e6",
  paper: "#ffffff",
  lime: "#e4f222",
  green: "#27a644",
  coral: "#eb5757",
  teal: "#02b8cc",
  violet: "#6366f1",
  lav: "#8b5cf6",
  amber: "#d9a441",
};

/**
 * Linear-inspired "midnight precision instrument" theme.
 * Tokens mirror designs/linear.md.
 */
export const linearTheme: AppTheme = {
  id: "linear",
  name: "Linear",
  description: "Midnight precision instrument",
  mode: "dark",
  palette: linearPalette,
  fonts: {
    display: '"Inter", system-ui, -apple-system, sans-serif',
    ui: '"Inter", system-ui, -apple-system, sans-serif',
    mono: JETBRAINS_MONO,
    uiFeatures: '"cv01" 1, "ss03" 1, "zero" 1',
    monoFeatures: '"cv01" 1, "ss03" 1',
  },
  radii: DEFAULT_THEME_RADII,
  swatches: ["#08090a", "#e4f222", "#d0d6e0"],
  antd: buildAntdTheme("dark", linearPalette),
};

const auroraPalette: ThemePalette = {
  void: "#070b14",
  carbon: "#0c1222",
  obsidian: "#131c33",
  graphite: "#1f2d4d",
  smoke: "#314570",
  ash: "#6b7fa8",
  fog: "#94a7cc",
  mist: "#d8e4ff",
  bone: "#eef4ff",
  paper: "#ffffff",
  lime: "#0080ff",
  green: "#10b981",
  coral: "#ff4d6d",
  teal: "#00ffff",
  violet: "#7c5cff",
  lav: "#ff1493",
  amber: "#f59e0b",
};

const auroraRadii: ThemeRadii = { sm: 6, md: 10, lg: 12, xl: 12 };

/**
 * Aurora UI theme inspired by Northern Lights mesh gradients
 * (designs/aurora.md: Electric Blue #0080FF, Magenta #FF1493, Cyan #00FFFF).
 */
export const auroraTheme: AppTheme = {
  id: "aurora",
  name: "Aurora",
  description: "Northern Lights mesh gradients & electric accents",
  mode: "dark",
  palette: auroraPalette,
  fonts: {
    display: BE_VIETNAM_PRO,
    ui: BE_VIETNAM_PRO,
    mono: JETBRAINS_MONO,
  },
  radii: auroraRadii,
  swatches: ["#0080ff", "#ff1493", "#00ffff"],
  antd: buildAntdTheme("dark", auroraPalette, {
    primaryText: "#ffffff",
    radii: auroraRadii,
    buttonWeight: 600,
  }),
};

const highPerformancePalette: ThemePalette = {
  void: "#0a0b0d",
  carbon: "#121418",
  obsidian: "#1b1f26",
  graphite: "#2b313b",
  smoke: "#3d4654",
  ash: "#737d8c",
  fog: "#a0aab8",
  mist: "#d8dee8",
  bone: "#eef2f6",
  paper: "#ffffff",
  lime: "#ed1c24",
  green: "#00e676",
  coral: "#ff5252",
  teal: "#00bfff",
  violet: "#5c6bc0",
  lav: "#90a4ae",
  amber: "#ffab00",
};

const highPerformanceRadii: ThemeRadii = { sm: 4, md: 8, lg: 8, xl: 8 };

/**
 * High Performance Computing theme (designs/high-performance.md:
 * Performance Red #ED1C24, Electric Blue #00BFFF, Silver #C0C0C0).
 */
export const highPerformanceTheme: AppTheme = {
  id: "high-performance",
  name: "Alta Performance",
  description: "Server silicon telemetry with performance red & electric blue",
  mode: "dark",
  palette: highPerformancePalette,
  fonts: {
    display: '"Roboto", system-ui, -apple-system, sans-serif',
    ui: '"Roboto", system-ui, -apple-system, sans-serif',
    mono: JETBRAINS_MONO,
  },
  radii: highPerformanceRadii,
  swatches: ["#ed1c24", "#00bfff", "#c0c0c0"],
  antd: buildAntdTheme("dark", highPerformancePalette, {
    primaryText: "#ffffff",
    radii: highPerformanceRadii,
    buttonWeight: 600,
  }),
};

const immersiveEntertainmentPalette: ThemePalette = {
  void: "#0b0b0e",
  carbon: "#141419",
  obsidian: "#1e1e26",
  graphite: "#2c2c38",
  smoke: "#424254",
  ash: "#727287",
  fog: "#a3a3b5",
  mist: "#dedee8",
  bone: "#f2f2f7",
  paper: "#ffffff",
  lime: "#e50914",
  green: "#2ecc71",
  coral: "#ff4757",
  teal: "#3b82f6",
  violet: "#800080",
  lav: "#a855f7",
  amber: "#ffd700",
};

const immersiveEntertainmentRadii: ThemeRadii = { sm: 4, md: 8, lg: 8, xl: 8 };

/**
 * Immersive Entertainment theme (designs/immersive-entertainment.md:
 * Streaming Red #E50914, Gold #FFD700, Purple #800080).
 */
export const immersiveEntertainmentTheme: AppTheme = {
  id: "immersive-entertainment",
  name: "Entretenimento Imersivo",
  description: "Cinematic dark theater with streaming red & gold highlights",
  mode: "dark",
  palette: immersiveEntertainmentPalette,
  fonts: {
    display: BE_VIETNAM_PRO,
    ui: BE_VIETNAM_PRO,
    mono: JETBRAINS_MONO,
  },
  radii: immersiveEntertainmentRadii,
  swatches: ["#e50914", "#ffd700", "#800080"],
  antd: buildAntdTheme("dark", immersiveEntertainmentPalette, {
    primaryText: "#ffffff",
    radii: immersiveEntertainmentRadii,
    buttonWeight: 600,
  }),
};

const liquidGlassPalette: ThemePalette = {
  void: "#0c101c",
  carbon: "#151d30",
  obsidian: "#1f2a44",
  graphite: "#2e3d5e",
  smoke: "#445985",
  ash: "#788cb8",
  fog: "#a3b4db",
  mist: "#dce6fa",
  bone: "#f0f4ff",
  paper: "#ffffff",
  lime: "#0066ff",
  green: "#2dd4bf",
  coral: "#fb7185",
  teal: "#38bdf8",
  violet: "#818cf8",
  lav: "#c084fc",
  amber: "#fbbf24",
};

const liquidGlassRadii: ThemeRadii = { sm: 8, md: 12, lg: 12, xl: 12 };

/**
 * Liquid Glass theme (designs/liquid-glass.md:
 * Translucent fluid glass, #0066FF tertiary accent, 12px radius).
 */
export const liquidGlassTheme: AppTheme = {
  id: "liquid-glass",
  name: "Liquid Glass",
  description: "Translucent refractive glass with iridescent highlights",
  mode: "dark",
  palette: liquidGlassPalette,
  fonts: {
    display: BE_VIETNAM_PRO,
    ui: BE_VIETNAM_PRO,
    mono: JETBRAINS_MONO,
  },
  radii: liquidGlassRadii,
  swatches: ["#0066ff", "#38bdf8", "#c084fc"],
  antd: buildAntdTheme("dark", liquidGlassPalette, {
    primaryText: "#ffffff",
    radii: liquidGlassRadii,
    buttonWeight: 600,
  }),
};

const memphisPalette: ThemePalette = {
  void: "#18192c",
  carbon: "#21233c",
  obsidian: "#2b2e4d",
  graphite: "#3e436e",
  smoke: "#6a7bb4",
  ash: "#8d99c9",
  fog: "#b4bee3",
  mist: "#e6e9f8",
  bone: "#f5f6fc",
  paper: "#ffffff",
  lime: "#ff71ce",
  green: "#86ccca",
  coral: "#ff5c77",
  teal: "#86ccca",
  violet: "#6a7bb4",
  lav: "#b983ff",
  amber: "#ffce5c",
};

const memphisRadii: ThemeRadii = { sm: 4, md: 8, lg: 8, xl: 8 };

/**
 * Memphis Design theme (designs/memphis.md:
 * Pink #FF71CE, Yellow #FFCE5C, Mint #86CCCA, Periwinkle #6A7BB4).
 */
export const memphisTheme: AppTheme = {
  id: "memphis",
  name: "Memphis",
  description: "1980s postmodern geometry with bold pastel-neon contrasts",
  mode: "dark",
  palette: memphisPalette,
  fonts: {
    display: BE_VIETNAM_PRO,
    ui: BE_VIETNAM_PRO,
    mono: JETBRAINS_MONO,
  },
  radii: memphisRadii,
  swatches: ["#ff71ce", "#ffce5c", "#86ccca"],
  antd: buildAntdTheme("dark", memphisPalette, {
    primaryText: "#18192c",
    radii: memphisRadii,
    buttonWeight: 600,
  }),
};

const greenDeckPalette: ThemePalette = {
  void: "#121212",
  carbon: "#181818",
  obsidian: "#282828",
  graphite: "#333333",
  smoke: "#535353",
  ash: "#727272",
  fog: "#a7a7a7",
  mist: "#d9d9d9",
  bone: "#f2f2f2",
  paper: "#ffffff",
  lime: "#1db954",
  green: "#1db954",
  coral: "#e22134",
  teal: "#26b7d4",
  violet: "#509bf5",
  lav: "#b49bc8",
  amber: "#f59b23",
};

const greenDeckRadii: ThemeRadii = { sm: 4, md: 4, lg: 8, xl: 8 };

/**
 * Green Deck theme (designs/green-deck.md:
 * Spotify Green #1DB954, Hover #1ED760, Void Black #121212, Surface #181818, pill buttons).
 */
export const greenDeckTheme: AppTheme = {
  id: "green-deck",
  name: "Green Deck",
  description: "Dark-first concert surfaces with electric green accents",
  mode: "dark",
  palette: greenDeckPalette,
  fonts: {
    display: '"DM Sans", system-ui, -apple-system, sans-serif',
    ui: '"DM Sans", system-ui, -apple-system, sans-serif',
    mono: JETBRAINS_MONO,
  },
  radii: greenDeckRadii,
  swatches: ["#1db954", "#121212", "#ffffff"],
  antd: buildAntdTheme("dark", greenDeckPalette, {
    primaryText: "#ffffff",
    radii: greenDeckRadii,
    buttonWeight: 700,
  }),
};
