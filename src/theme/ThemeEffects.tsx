import { useLayoutEffect } from "react";
import { useAppearanceStore } from "../stores/appearanceStore";
import { getIconPack, getTheme } from "./antdTheme";

/**
 * Mirrors the selected theme into CSS custom properties and the icon pack into
 * a document data attribute. Kept out of the store so state stays pure.
 */
export default function ThemeEffects() {
  const theme = useAppearanceStore((state) => getTheme(state.themeId));
  const iconPackId = useAppearanceStore((state) => state.iconPackId);

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme.id;
    root.style.colorScheme = theme.mode;
    for (const [key, value] of Object.entries(theme.palette)) {
      root.style.setProperty(`--${key}`, value);
    }
    root.style.setProperty("--font-display", theme.fonts.display);
    root.style.setProperty("--font-ui", theme.fonts.ui);
    root.style.setProperty("--font-mono", theme.fonts.mono);
    root.style.setProperty("--font-ui-features", theme.fonts.uiFeatures ?? "normal");
    root.style.setProperty("--font-mono-features", theme.fonts.monoFeatures ?? "normal");
  }, [theme]);

  useLayoutEffect(() => {
    document.documentElement.dataset.iconPack = getIconPack(iconPackId).id;
  }, [iconPackId]);

  return null;
}
