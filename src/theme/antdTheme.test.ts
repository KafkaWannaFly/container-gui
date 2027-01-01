/// <reference types="node" />
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { theme as antdThemeApi } from "antd";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_ICON_PACK_ID,
  DEFAULT_THEME_ID,
  getIconPack,
  getTheme,
  ICON_PACK_IDS,
  ICON_PACKS,
  linearTheme,
  THEME_IDS,
  THEMES,
} from "./antdTheme";

const SYSTEM_FONTS = new Set([
  "-apple-system",
  "Arial",
  "Arial Black",
  "BlinkMacSystemFont",
  "Consolas",
  "Courier New",
  "Geneva",
  "Helvetica",
  "Helvetica Neue",
  "Impact",
  "Microsoft YaHei",
  "monospace",
  "PingFang SC",
  "sans-serif",
  "Segoe UI",
  "system-ui",
  "ui-monospace",
  "Verdana",
]);

function splitFamilies(stack: string): string[] {
  return stack.split(",").map((part) => part.trim().replace(/^["']|["']$/g, ""));
}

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

function hexContrast(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

describe("antdTheme", () => {
  it("registers every theme id in THEMES sorted by name", () => {
    expect(THEMES).toHaveLength(THEME_IDS.length);
    for (const id of THEME_IDS) {
      expect(getTheme(id).id).toBe(id);
    }
    const names = THEMES.map((t) => t.name);
    expect(names).toEqual([...names].toSorted((a, b) => a.localeCompare(b)));
  });

  it("falls back to linearTheme for unknown theme ids", () => {
    expect(getTheme("unknown" as never)).toBe(linearTheme);
    expect(getTheme(DEFAULT_THEME_ID)).toBe(linearTheme);
  });

  it("has one lowercase kebab-case design doc named after each theme id in designs/", () => {
    const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
    const designsDir = path.join(repoRoot, "designs");
    const expectedFiles = THEME_IDS.map((id) => `${id}.md`).toSorted();

    expect(readdirSync(designsDir).toSorted()).toEqual(expectedFiles);
  });

  it("registers every icon pack id in ICON_PACKS", () => {
    expect(ICON_PACKS).toHaveLength(ICON_PACK_IDS.length);
    for (const id of ICON_PACK_IDS) {
      expect(getIconPack(id).id).toBe(id);
    }
    expect(getIconPack(DEFAULT_ICON_PACK_ID).id).toBe(DEFAULT_ICON_PACK_ID);
  });

  it("declares display, ui, and mono fonts backed by bundled webfonts", () => {
    const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
    const fontsDir = path.join(repoRoot, "public", "fonts");
    const fontsCss = readFileSync(path.join(fontsDir, "fonts.css"), "utf8");

    const declaredFamilies = new Set(
      [...fontsCss.matchAll(/font-family:\s*["']([^"']+)["']/g)].map((match) => match[1] ?? ""),
    );

    for (const match of fontsCss.matchAll(/url\(([^)]+)\)/g)) {
      const file = (match[1] ?? "").trim().replace(/^["']|["']$/g, "");
      expect(existsSync(path.join(fontsDir, file)), `Missing font asset: ${file}`).toBe(true);
    }

    for (const theme of THEMES) {
      expect(theme.antd.token?.fontFamily).toBe("var(--font-ui)");
      expect(theme.antd.token?.fontFamilyCode).toBe("var(--font-mono)");

      for (const role of [theme.fonts.display, theme.fonts.ui, theme.fonts.mono]) {
        const families = splitFamilies(role);
        expect(families.length, `Empty font stack in theme "${theme.id}"`).toBeGreaterThan(0);
        expect(
          declaredFamilies.has(families[0] ?? ""),
          `Theme "${theme.id}" primary font "${families[0]}" must be declared in public/fonts/fonts.css`,
        ).toBe(true);
        for (const family of families) {
          if (SYSTEM_FONTS.has(family)) continue;
          expect(
            declaredFamilies.has(family),
            `Theme "${theme.id}" references "${family}" which is not declared in public/fonts/fonts.css`,
          ).toBe(true);
        }
      }
    }
  });

  it("produces high-contrast active/selected item tokens across all themes", () => {
    for (const appTheme of THEMES) {
      const tokens = antdThemeApi.getDesignToken(appTheme.antd);
      expect(
        hexContrast(tokens.colorText, tokens.controlItemBgActive),
        `Theme "${appTheme.id}" colorText (${tokens.colorText}) vs controlItemBgActive (${tokens.controlItemBgActive})`,
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        hexContrast(tokens.colorText, tokens.controlItemBgActiveHover),
        `Theme "${appTheme.id}" colorText (${tokens.colorText}) vs controlItemBgActiveHover (${tokens.controlItemBgActiveHover})`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("produces readable alert text on semantic backgrounds across all themes", () => {
    for (const appTheme of THEMES) {
      const tokens = antdThemeApi.getDesignToken(appTheme.antd);
      for (const key of ["colorInfoBg", "colorSuccessBg", "colorWarningBg", "colorErrorBg"] as const) {
        expect(
          hexContrast(tokens.colorText, tokens[key]),
          `Theme "${appTheme.id}" colorText (${tokens.colorText}) vs ${key} (${tokens[key]})`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("shares the same radii between AppTheme.radii and Ant Design tokens", () => {
    for (const appTheme of THEMES) {
      for (const value of Object.values(appTheme.radii)) {
        expect(Number.isFinite(value) && value >= 0, `Theme "${appTheme.id}" radius ${value}`).toBe(true);
      }
      const tokens = antdThemeApi.getDesignToken(appTheme.antd);
      expect(tokens.borderRadius, `Theme "${appTheme.id}" borderRadius`).toBe(appTheme.radii.md);
      expect(tokens.borderRadiusSM, `Theme "${appTheme.id}" borderRadiusSM`).toBe(appTheme.radii.sm);
      expect(tokens.borderRadiusLG, `Theme "${appTheme.id}" borderRadiusLG`).toBe(appTheme.radii.xl);
    }
  });

  it("keeps palette, font, and radius-scale defaults out of base.css", () => {
    const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
    const baseCss = readFileSync(path.join(repoRoot, "src", "styles", "base.css"), "utf8").replace(
      /\/\*[\s\S]*?\*\//g,
      "",
    );
    const themeOwnedVars = [
      ...Object.keys(linearTheme.palette),
      "font-display",
      "font-ui",
      "font-mono",
      "font-ui-features",
      "font-mono-features",
      "radius-sm",
      "radius-md",
      "radius-lg",
      "radius-xl",
    ];

    for (const name of themeOwnedVars) {
      const defined = new RegExp(`(?<![\\w-])--${name}\\s*:`).test(baseCss);
      expect(defined, `base.css must not define --${name}; it is set from AppTheme`).toBe(false);
    }
  });
});
