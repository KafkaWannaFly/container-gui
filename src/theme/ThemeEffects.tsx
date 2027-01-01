import { useLayoutEffect } from "react";
import { useAppearanceStore } from "../stores/appearanceStore";
import { type AppTheme, getIconPack, getTheme } from "./antdTheme";

/**
 * Writes the theme's palette, fonts, and radii onto `:root` as CSS custom properties
 * and sets `data-theme` / `data-mode` for per-theme CSS rules. Pure DOM output of `AppTheme`.
 */
export function applyThemeToDocument(theme: AppTheme, root: HTMLElement = document.documentElement) {
  root.dataset.theme = theme.id;
  root.dataset.mode = theme.mode;
  root.style.colorScheme = theme.mode;
  for (const [key, value] of Object.entries(theme.palette)) {
    root.style.setProperty(`--${key}`, value);
  }
  root.style.setProperty("--font-display", theme.fonts.display);
  root.style.setProperty("--font-ui", theme.fonts.ui);
  root.style.setProperty("--font-mono", theme.fonts.mono);
  root.style.setProperty("--font-ui-features", theme.fonts.uiFeatures ?? "normal");
  root.style.setProperty("--font-mono-features", theme.fonts.monoFeatures ?? "normal");
  root.style.setProperty("--radius-sm", `${theme.radii.sm}px`);
  root.style.setProperty("--radius-md", `${theme.radii.md}px`);
  root.style.setProperty("--radius-lg", `${theme.radii.lg}px`);
  root.style.setProperty("--radius-xl", `${theme.radii.xl}px`);
}

/**
 * Mirrors the selected theme into CSS custom properties and the icon pack into
 * a document data attribute. Kept out of the store so state stays pure.
 */
export default function ThemeEffects() {
  const theme = useAppearanceStore((state) => getTheme(state.themeId));
  const iconPackId = useAppearanceStore((state) => state.iconPackId);

  useLayoutEffect(() => {
    applyThemeToDocument(theme);
  }, [theme]);

  useLayoutEffect(() => {
    document.documentElement.dataset.iconPack = getIconPack(iconPackId).id;
  }, [iconPackId]);

  return null;
}
