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
});
