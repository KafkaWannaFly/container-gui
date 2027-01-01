import { buildAntdTheme } from "../buildAntdTheme";
import type { AppTheme, ThemePalette, ThemeRadii } from "../types";

const BE_VIETNAM_PRO = '"Be Vietnam Pro", system-ui, -apple-system, sans-serif';
const JETBRAINS_MONO = '"JetBrains Mono", ui-monospace, monospace';
const SPACE_MONO = '"Space Mono", ui-monospace, monospace';
const ARCHIVO_BLACK = '"Archivo Black", Impact, "Arial Black", sans-serif';
const ZERO_RADII: ThemeRadii = { sm: 0, md: 0, lg: 0, xl: 0 };

const continuousCommercePalette: ThemePalette = {
  void: "#f3f5f7",
  carbon: "#ffffff",
  obsidian: "#eaeded",
  graphite: "#d5dbdb",
  smoke: "#aeb6bf",
  ash: "#687078",
  fog: "#414d5c",
  mist: "#232f3e",
  bone: "#161e2d",
  paper: "#0f141a",
  lime: "#ff9900",
  green: "#008000",
  coral: "#d13212",
  teal: "#00a8e1",
  violet: "#527fff",
  lav: "#8c6eff",
  amber: "#d49b00",
};

const continuousCommerceRadii: ThemeRadii = { sm: 2, md: 3, lg: 4, xl: 4 };

/**
 * Continuous Commerce theme (designs/continuous-commerce.md:
 * Retail Orange #FF9900, Dark Slate #232F3E, Teal #00A8E1, 3px radius).
 */
export const continuousCommerceTheme: AppTheme = {
  id: "continuous-commerce",
  name: "Compra Contínua",
  description: "Trustworthy retail workspace with warm orange & slate navy",
  mode: "light",
  palette: continuousCommercePalette,
  fonts: {
    display: BE_VIETNAM_PRO,
    ui: BE_VIETNAM_PRO,
    mono: JETBRAINS_MONO,
  },
  radii: continuousCommerceRadii,
  swatches: ["#ff9900", "#232f3e", "#00a8e1"],
  antd: buildAntdTheme("light", continuousCommercePalette, {
    primaryText: "#232f3e",
    radii: continuousCommerceRadii,
    buttonWeight: 600,
  }),
};

const flatDesignPalette: ThemePalette = {
  void: "#f8f9fa",
  carbon: "#ffffff",
  obsidian: "#eef1f4",
  graphite: "#dee2e6",
  smoke: "#adb5bd",
  ash: "#6c757d",
  fog: "#495057",
  mist: "#343a40",
  bone: "#212529",
  paper: "#16191c",
  lime: "#007bff",
  green: "#28a745",
  coral: "#dc3545",
  teal: "#17a2b8",
  violet: "#6610f2",
  lav: "#6f42c1",
  amber: "#d99b00",
};

const flatDesignRadii: ThemeRadii = { sm: 2, md: 4, lg: 4, xl: 4 };

/**
 * Corporate Flat Design theme (designs/flat-design.md:
 * Corporate Blue #007BFF, Dark Grey #343A40, Light Grey #F8F9FA, 4px radius).
 */
export const flatDesignTheme: AppTheme = {
  id: "flat-design",
  name: "Flat Design",
  description: "Clean corporate geometry with solid semantic colors",
  mode: "light",
  palette: flatDesignPalette,
  fonts: {
    display: '"Lato", system-ui, -apple-system, sans-serif',
    ui: '"Lato", system-ui, -apple-system, sans-serif',
    mono: JETBRAINS_MONO,
  },
  radii: flatDesignRadii,
  swatches: ["#007bff", "#28a745", "#ffc107"],
  antd: buildAntdTheme("light", flatDesignPalette, {
    primaryText: "#ffffff",
    radii: flatDesignRadii,
    buttonWeight: 600,
  }),
};

const swissMinimalPalette: ThemePalette = {
  void: "#f5f1e8",
  carbon: "#ffffff",
  obsidian: "#ebe5d8",
  graphite: "#d4cdc0",
  smoke: "#808080",
  ash: "#6e6a63",
  fog: "#4a4742",
  mist: "#1f1e1c",
  bone: "#141413",
  paper: "#141413",
  lime: "#141413",
  green: "#2d6a4f",
  coral: "#c1121f",
  teal: "#457b9d",
  violet: "#5e548e",
  lav: "#b38b6d",
  amber: "#b38b6d",
};

/**
 * Minimalism & Swiss Style theme (designs/swiss-minimal.md:
 * Warm Beige #F5F1E8, White #FFFFFF, Taupe #B38B6D, sharp 0px edges).
 */
export const swissMinimalTheme: AppTheme = {
  id: "swiss-minimal",
  name: "Minimalism & Swiss",
  description: "Objective mathematical grid with sharp edges & warm paper",
  mode: "light",
  palette: swissMinimalPalette,
  fonts: {
    display: BE_VIETNAM_PRO,
    ui: BE_VIETNAM_PRO,
    mono: JETBRAINS_MONO,
  },
  radii: ZERO_RADII,
  swatches: ["#141413", "#f5f1e8", "#b38b6d"],
  antd: buildAntdTheme("light", swissMinimalPalette, {
    primaryText: "#ffffff",
    radii: ZERO_RADII,
    buttonWeight: 600,
  }),
};

const origamiPalette: ThemePalette = {
  void: "#f2f0ec",
  carbon: "#fafafa",
  obsidian: "#e7e4de",
  graphite: "#d2cec6",
  smoke: "#b0b0b0",
  ash: "#6e6e6e",
  fog: "#4a4a4a",
  mist: "#262626",
  bone: "#1a1a1a",
  paper: "#1a1a1a",
  lime: "#ff6b6b",
  green: "#3b9c6e",
  coral: "#e04848",
  teal: "#3898c4",
  violet: "#6c7a89",
  lav: "#87ceeb",
  amber: "#d49a3d",
};

/**
 * Origami Geométrico theme (designs/origami.md:
 * Paper White #FAFAFA, Ink #1A1A1A, Coral #FF6B6B, Sky Fold #87CEEB, Sage #A8D5BA, 0px corners).
 */
export const origamiTheme: AppTheme = {
  id: "origami",
  name: "Origami Geométrico",
  description: "Folded paper geometry with coral, sky fold & sage accents",
  mode: "light",
  palette: origamiPalette,
  fonts: {
    display: '"Poppins", system-ui, -apple-system, sans-serif',
    ui: '"Poppins", system-ui, -apple-system, sans-serif',
    mono: JETBRAINS_MONO,
  },
  radii: ZERO_RADII,
  swatches: ["#ff6b6b", "#87ceeb", "#a8d5ba"],
  antd: buildAntdTheme("light", origamiPalette, {
    primaryText: "#ffffff",
    radii: ZERO_RADII,
    buttonWeight: 600,
  }),
};

const flip7Palette: ThemePalette = {
  void: "#eff8f7",
  carbon: "#ffffff",
  obsidian: "#e8f6f5",
  graphite: "#c8e6e4",
  smoke: "#96ccc8",
  ash: "#5f8583",
  fog: "#385c5a",
  mist: "#163836",
  bone: "#0f2927",
  paper: "#0a1f1e",
  lime: "#2ba8a2",
  green: "#27ae60",
  coral: "#ef6c4a",
  teal: "#5dade2",
  violet: "#1e8c86",
  lav: "#ff8a6a",
  amber: "#e6b800",
};

const flip7Radii: ThemeRadii = { sm: 8, md: 16, lg: 12, xl: 12 };

/**
 * Flip7 Card Game theme (designs/flip7.md:
 * Primary Teal #2BA8A2, Accent Gold #FFD23F, Coral #EF6C4A, Surface Base #EFF8F7).
 */
export const flip7Theme: AppTheme = {
  id: "flip7",
  name: "Flip7",
  description: "Retro-playful card game palette with teal, gold & coral",
  mode: "light",
  palette: flip7Palette,
  fonts: {
    display: BE_VIETNAM_PRO,
    ui: BE_VIETNAM_PRO,
    mono: '"Paper Mono", ui-monospace, monospace',
  },
  radii: flip7Radii,
  swatches: ["#2ba8a2", "#ffd23f", "#ef6c4a"],
  antd: buildAntdTheme("light", flip7Palette, {
    primaryText: "#ffffff",
    radii: flip7Radii,
    buttonWeight: 700,
  }),
};

const genesisPalette: ThemePalette = {
  void: "#fafafa",
  carbon: "#ffffff",
  obsidian: "#f3f3f6",
  graphite: "#e8e8ec",
  smoke: "#d1d1d8",
  ash: "#9c9c9c",
  fog: "#6b6b6b",
  mist: "#0a0a0a",
  bone: "#0a0a0a",
  paper: "#0a0a0a",
  lime: "#6366f1",
  green: "#10b981",
  coral: "#ef4444",
  teal: "#4f46e5",
  violet: "#6366f1",
  lav: "#20970b",
  amber: "#f59e0b",
};

const genesisRadii: ThemeRadii = { sm: 4, md: 6, lg: 8, xl: 12 };

/**
 * Genesis theme (designs/genesis.md:
 * Indigo #6366F1, Near-Black #0A0A0A, Warm Gray #FAFAFA, Border #E8E8EC, 6px/12px radius).
 */
export const genesisTheme: AppTheme = {
  id: "genesis",
  name: "Genesis",
  description: "Editorial precision gallery surfaces with indigo highlights",
  mode: "light",
  palette: genesisPalette,
  fonts: {
    display: '"General Sans", "DM Sans", system-ui, sans-serif',
    ui: '"DM Sans", system-ui, -apple-system, sans-serif',
    mono: JETBRAINS_MONO,
  },
  radii: genesisRadii,
  swatches: ["#6366f1", "#0a0a0a", "#20970b"],
  antd: buildAntdTheme("light", genesisPalette, {
    primaryText: "#ffffff",
    radii: genesisRadii,
    buttonWeight: 500,
  }),
};

const voiceboxPalette: ThemePalette = {
  void: "#fafafa",
  carbon: "#f5f5f5",
  obsidian: "#e5e5e5",
  graphite: "#d4d4d4",
  smoke: "#a3a3a3",
  ash: "#737373",
  fog: "#525252",
  mist: "#0a0a0a",
  bone: "#0a0a0a",
  paper: "#0a0a0a",
  lime: "#0a0a0a",
  green: "#16a34a",
  coral: "#ef4444",
  teal: "#0a0a0a",
  violet: "#525252",
  lav: "#dc2626",
  amber: "#ca8a04",
};

/**
 * VoiceBox theme (designs/voicebox.md:
 * Black #0A0A0A, Red #EF4444, White #FAFAFA, Surface #F5F5F5, sharp 0px edges).
 */
export const voiceboxTheme: AppTheme = {
  id: "voicebox",
  name: "VoiceBox",
  description: "High-contrast magazine editorial with stark black & red accents",
  mode: "light",
  palette: voiceboxPalette,
  fonts: {
    display: ARCHIVO_BLACK,
    ui: '"Work Sans", -apple-system, "Segoe UI", Helvetica, sans-serif',
    mono: '"Space Mono", "Courier New", Consolas, monospace',
  },
  radii: ZERO_RADII,
  swatches: ["#0a0a0a", "#ef4444", "#fafafa"],
  antd: buildAntdTheme("light", voiceboxPalette, {
    primaryText: "#fafafa",
    radii: ZERO_RADII,
    buttonWeight: 700,
  }),
};

const rawblockPalette: ThemePalette = {
  void: "#ffffff",
  carbon: "#ffffff",
  obsidian: "#f0f0f0",
  graphite: "#cccccc",
  smoke: "#888888",
  ash: "#666666",
  fog: "#333333",
  mist: "#000000",
  bone: "#000000",
  paper: "#000000",
  lime: "#000000",
  green: "#008000",
  coral: "#ff0000",
  teal: "#0000ff",
  violet: "#0000ff",
  lav: "#ff0000",
  amber: "#b35900",
};

/**
 * RawBlock Design System theme (designs/rawblock.md:
 * Black #000000, White #FFFFFF, Hyperlink Blue #0000FF, thick borders, 0px corners).
 */
export const rawblockTheme: AppTheme = {
  id: "rawblock",
  name: "RawBlock",
  description: "Unapologetic black-on-white brutalism with thick borders & sharp corners",
  mode: "light",
  palette: rawblockPalette,
  fonts: {
    display: ARCHIVO_BLACK,
    ui: '"Work Sans", system-ui, -apple-system, sans-serif',
    mono: SPACE_MONO,
  },
  radii: ZERO_RADII,
  swatches: ["#000000", "#ffffff", "#0000ff"],
  antd: buildAntdTheme("light", rawblockPalette, {
    primaryText: "#ffffff",
    radii: ZERO_RADII,
    buttonWeight: 700,
  }),
};

const shopvibePalette: ThemePalette = {
  void: "#fafafa",
  carbon: "#ffffff",
  obsidian: "#f5f5f5",
  graphite: "#e5e5e5",
  smoke: "#d4d4d4",
  ash: "#737373",
  fog: "#525252",
  mist: "#171717",
  bone: "#171717",
  paper: "#0a0a0a",
  lime: "#d946ef",
  green: "#22c55e",
  coral: "#ef4444",
  teal: "#06b6d4",
  violet: "#3b82f6",
  lav: "#c026d3",
  amber: "#f59e0b",
};

const shopvibeRadii: ThemeRadii = { sm: 8, md: 12, lg: 12, xl: 16 };

/**
 * ShopVibe theme (designs/shopvibe.md:
 * Fuchsia #D946EF, Cyan #22D3EE, Yellow #FACC15, Surface #FFFFFF, Background #FAFAFA).
 */
export const shopvibeTheme: AppTheme = {
  id: "shopvibe",
  name: "ShopVibe",
  description: "Energetic storefront palette with fuchsia CTAs, cyan & sunny yellow",
  mode: "light",
  palette: shopvibePalette,
  fonts: {
    display: '"Poppins", system-ui, -apple-system, sans-serif',
    ui: '"Nunito", system-ui, -apple-system, sans-serif',
    mono: SPACE_MONO,
  },
  radii: shopvibeRadii,
  swatches: ["#d946ef", "#22d3ee", "#facc15"],
  antd: buildAntdTheme("light", shopvibePalette, {
    primaryText: "#ffffff",
    radii: shopvibeRadii,
    buttonWeight: 700,
  }),
};
