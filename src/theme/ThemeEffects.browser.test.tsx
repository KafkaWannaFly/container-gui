import { act } from "react";
import { afterEach, expect, it } from "vitest";
import { render } from "vitest-browser-react";
import { useAppearanceStore } from "../stores/appearanceStore";
import { DEFAULT_ICON_PACK_ID, DEFAULT_THEME_ID, getTheme } from "./antdTheme";
import ThemeEffects from "./ThemeEffects";

afterEach(() => {
  useAppearanceStore.setState({ themeId: DEFAULT_THEME_ID, iconPackId: DEFAULT_ICON_PACK_ID });
});

it("mirrors active theme display, ui, mono fonts and OpenType features to :root", async () => {
  useAppearanceStore.setState({ themeId: "linear" });
  await render(<ThemeEffects />);

  const root = document.documentElement;
  const linear = getTheme("linear");
  expect(root.dataset.theme).toBe("linear");
  expect(root.style.getPropertyValue("--font-display")).toBe(linear.fonts.display);
  expect(root.style.getPropertyValue("--font-ui")).toBe(linear.fonts.ui);
  expect(root.style.getPropertyValue("--font-mono")).toBe(linear.fonts.mono);
  expect(root.style.getPropertyValue("--font-ui-features")).toBe(linear.fonts.uiFeatures);
  expect(root.style.getPropertyValue("--font-mono-features")).toBe(linear.fonts.monoFeatures);

  // Switch to a multi-font theme (distinct display, ui, and mono fonts, default OpenType features).
  act(() => {
    useAppearanceStore.getState().setThemeId("genesis");
  });
  const genesis = getTheme("genesis");
  expect(root.dataset.theme).toBe("genesis");
  expect(root.style.getPropertyValue("--font-display")).toBe(genesis.fonts.display);
  expect(root.style.getPropertyValue("--font-ui")).toBe(genesis.fonts.ui);
  expect(root.style.getPropertyValue("--font-mono")).toBe(genesis.fonts.mono);
  expect(root.style.getPropertyValue("--font-display")).not.toBe(root.style.getPropertyValue("--font-ui"));
  expect(root.style.getPropertyValue("--font-ui-features")).toBe("normal");
  expect(root.style.getPropertyValue("--font-mono-features")).toBe("normal");

  act(() => {
    useAppearanceStore.getState().setThemeId("rawblock");
  });
  const rawblock = getTheme("rawblock");
  expect(root.style.getPropertyValue("--font-display")).toBe(rawblock.fonts.display);
  expect(root.style.getPropertyValue("--font-ui")).toBe(rawblock.fonts.ui);
  expect(root.style.getPropertyValue("--font-mono")).toBe(rawblock.fonts.mono);
});
