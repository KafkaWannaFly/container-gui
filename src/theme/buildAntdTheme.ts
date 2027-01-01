import { type ThemeConfig, theme } from "antd";
import { type AntdThemeOptions, DEFAULT_THEME_RADII, type ThemePalette } from "./types";

function parseHex(hex: string): [number, number, number] {
  return [
    Number.parseInt(hex.slice(1, 3), 16),
    Number.parseInt(hex.slice(3, 5), 16),
    Number.parseInt(hex.slice(5, 7), 16),
  ];
}

function channelLuminance(v: number): number {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHex(hex);
  return 0.2126 * channelLuminance(r) + 0.7152 * channelLuminance(g) + 0.0722 * channelLuminance(b);
}

function mixHex(base: string, target: string, ratio: number): string {
  const [r1, g1, b1] = parseHex(base);
  const [r2, g2, b2] = parseHex(target);
  const mix = (a: number, b: number) =>
    Math.round(a + (b - a) * ratio)
      .toString(16)
      .padStart(2, "0");
  return `#${mix(r1, r2)}${mix(g1, g2)}${mix(b1, b2)}`;
}

export function buildAntdTheme(
  mode: "dark" | "light",
  p: ThemePalette,
  opts: AntdThemeOptions = {},
): ThemeConfig {
  // Palette colors are 6-digit hex, so an alpha byte can be appended.
  const subtleFill = `${p.paper}05`;
  const tagFill = `${p.paper}0d`;
  const radii = opts.radii ?? DEFAULT_THEME_RADII;
  // Ant Design's light algorithm generates a dark charcoal tint (#404040/#333333) for
  // near-black primaries, making selected Dropdown/Select/Steps items unreadable against dark text.
  const darkPrimaryOnLight = mode === "light" && relativeLuminance(p.lime) < 0.08;
  const darkSuccessOnLight = mode === "light" && relativeLuminance(p.green) < 0.18;
  // Near-black info colors (e.g. VoiceBox's ink teal) get a dark grey tint from Ant
  // Design's light palette generator, making Alert text unreadable on top of it.
  const darkInfoOnLight = mode === "light" && relativeLuminance(p.teal) < 0.05;
  const activeBgHover = mixHex(p.graphite, p.paper, 0.12);
  return {
    algorithm: mode === "dark" ? theme.darkAlgorithm : theme.defaultAlgorithm,
    token: {
      colorBgBase: p.void,
      colorBgContainer: p.carbon,
      colorBgElevated: p.obsidian,
      colorBorder: p.graphite,
      colorBorderSecondary: p.graphite,
      colorText: p.mist,
      colorTextSecondary: p.fog,
      colorTextTertiary: p.ash,
      colorTextPlaceholder: p.ash,
      colorTextDisabled: p.ash,
      colorPrimary: p.lime,
      controlItemBgActive: p.graphite,
      controlItemBgActiveHover: activeBgHover,
      ...(darkPrimaryOnLight
        ? {
            colorPrimaryBg: p.graphite,
            colorPrimaryBgHover: activeBgHover,
            colorPrimaryBorder: p.smoke,
            colorPrimaryBorderHover: p.fog,
          }
        : {}),
      ...(darkSuccessOnLight
        ? {
            colorSuccessBg: mixHex(p.void, p.green, 0.12),
          }
        : {}),
      ...(darkInfoOnLight
        ? {
            colorInfoBg: mixHex(p.void, p.teal, 0.12),
            colorInfoBorder: mixHex(p.void, p.teal, 0.28),
          }
        : {}),
      colorTextLightSolid: opts.primaryText ?? p.void,
      colorError: p.coral,
      colorSuccess: p.green,
      colorWarning: p.amber,
      colorInfo: p.teal,
      borderRadius: radii.md,
      borderRadiusSM: radii.sm,
      borderRadiusLG: radii.xl,
      fontFamily: "var(--font-ui)",
      fontFamilyCode: "var(--font-mono)",
      fontSize: 13,
      controlHeight: 32,
      controlHeightSM: 26,
      lineHeight: 1.5,
      wireframe: false,
    },
    components: {
      Button: {
        primaryShadow: "none",
        defaultBg: "transparent",
        defaultBorderColor: p.graphite,
        fontWeight: opts.buttonWeight ?? 400,
        paddingInline: 12,
      },
      Table: {
        headerBg: p.carbon,
        headerColor: p.fog,
        headerSplitColor: "transparent",
        rowHoverBg: p.obsidian,
        rowSelectedBg: "transparent",
        rowSelectedHoverBg: p.obsidian,
        borderColor: p.graphite,
        headerBorderRadius: Math.min(radii.xl, 8),
        cellPaddingBlock: 10,
        cellPaddingInline: 12,
      },
      Input: {
        colorBgContainer: subtleFill,
        activeBorderColor: p.mist,
        hoverBorderColor: p.smoke,
        activeShadow: "none",
      },
      Select: {
        colorBgContainer: subtleFill,
        optionSelectedBg: p.graphite,
      },
      Modal: {
        contentBg: p.carbon,
        headerBg: p.carbon,
        titleColor: p.paper,
      },
      Drawer: {
        colorBgElevated: p.carbon,
      },
      Descriptions: {
        labelBg: "transparent",
        titleColor: p.paper,
      },
      Tabs: {
        itemColor: p.fog,
        itemSelectedColor: p.paper,
        inkBarColor: p.lime,
      },
      Progress: {
        defaultColor: p.lime,
      },
      Tag: {
        defaultBg: tagFill,
        defaultColor: p.fog,
      },
      Segmented: {
        itemSelectedBg: p.graphite,
        itemColor: p.fog,
        itemSelectedColor: p.paper,
      },
      Divider: {
        colorSplit: p.graphite,
      },
      Tooltip: {
        colorBgSpotlight: p.graphite,
        colorTextLightSolid: p.bone,
      },
      Tree: {
        nodeHoverBg: p.obsidian,
        nodeSelectedBg: p.graphite,
        titleHeight: 26,
        indentSize: 14,
      },
    },
  };
}
