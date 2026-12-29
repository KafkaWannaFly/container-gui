import { type ThemeConfig, theme } from "antd";
import type { AntdThemeOptions, ThemePalette } from "./types";

export function buildAntdTheme(
  mode: "dark" | "light",
  p: ThemePalette,
  opts: AntdThemeOptions = {},
): ThemeConfig {
  // Palette colors are 6-digit hex, so an alpha byte can be appended.
  const subtleFill = `${p.paper}05`;
  const tagFill = `${p.paper}0d`;
  const radius = opts.buttonRadius ?? 6;
  const radiusLG = opts.cardRadius ?? 12;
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
      colorPrimary: p.lime,
      colorTextLightSolid: opts.primaryText ?? p.void,
      colorError: p.coral,
      colorSuccess: p.green,
      colorWarning: p.amber,
      colorInfo: p.teal,
      borderRadius: radius,
      borderRadiusLG: radiusLG,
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
        headerBorderRadius: Math.min(radiusLG, 8),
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
