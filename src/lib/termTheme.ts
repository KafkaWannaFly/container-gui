import type { ThemePalette } from "../theme/antdTheme";

/** xterm color theme derived from the app appearance palette. */
export function buildTermTheme(p: ThemePalette) {
  return {
    background: p.void,
    foreground: p.mist,
    cursor: p.lime,
    selectionBackground: p.smoke,
    black: p.graphite,
    brightBlack: p.ash,
    red: p.coral,
    green: p.green,
    yellow: p.amber,
    blue: p.violet,
    magenta: p.lav,
    cyan: p.teal,
    white: p.mist,
    brightWhite: p.paper,
  };
}
