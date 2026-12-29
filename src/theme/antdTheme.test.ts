/// <reference types="node" />
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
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
});
