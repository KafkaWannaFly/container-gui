import type { AnserJsonEntry } from "anser";
import { Fragment, type CSSProperties, type ReactNode } from "react";
import { hasControlChars, logTextChunks } from "../lib/ansi";

/**
 * Renders log text with ANSI escape codes (colors, bold, underline, …) as
 * styled spans. Parsing is done by anser — the same parser `ansi-to-react`
 * uses — covering 16-color, 256-color and truecolor sequences. Terminal
 * control sequences (spinner \r overwrites, ESC M cursor-up, …) are
 * resolved by the shared pipeline in `lib/ansi`. `highlight` (search
 * matches) is applied inside each styled chunk so both compose.
 */
export function AnsiText({ text, highlight }: { text: string; highlight?: (text: string) => ReactNode }) {
  const render = highlight ?? ((t: string) => t);
  // Most log lines carry no escapes; skip the pipeline for them.
  if (!hasControlChars(text)) return <>{render(text)}</>;
  return (
    <>
      {logTextChunks(text).map((chunk, i) => {
        const style = chunkStyle(chunk);
        const content = render(chunk.content);
        return style ? (
          <span key={i} style={style}>
            {content}
          </span>
        ) : (
          <Fragment key={i}>{content}</Fragment>
        );
      })}
    </>
  );
}

/**
 * anser's 16 base colors (its exact "r, g, b" spelling) mapped onto the palette, matching
 * `buildTermTheme`. 256-color and truecolor values are not listed and pass through.
 */
const THEME_ANSI_COLORS: Record<string, string> = {
  "0, 0, 0": "var(--graphite)",
  "187, 0, 0": "var(--coral)",
  "0, 187, 0": "var(--green)",
  "187, 187, 0": "var(--amber)",
  "0, 0, 187": "var(--violet)",
  "187, 0, 187": "var(--lav)",
  "0, 187, 187": "var(--teal)",
  "255,255,255": "var(--mist)",
  "85, 85, 85": "var(--ash)",
  "255, 85, 85": "var(--coral)",
  "0, 255, 0": "var(--green)",
  "255, 255, 85": "var(--amber)",
  "85, 85, 255": "var(--violet)",
  "255, 85, 255": "var(--lav)",
  "85, 255, 255": "var(--teal)",
  "255, 255, 255": "var(--paper)",
};

const ansiColor = (rgb: string) => THEME_ANSI_COLORS[rgb] ?? `rgb(${rgb})`;

function chunkStyle(chunk: AnserJsonEntry): CSSProperties | undefined {
  const style: CSSProperties = {};
  if (chunk.fg) style.color = ansiColor(chunk.fg);
  if (chunk.bg) style.backgroundColor = ansiColor(chunk.bg);
  for (const d of chunk.decorations) {
    if (d === "bold") style.fontWeight = "bold";
    else if (d === "dim") style.opacity = 0.5;
    else if (d === "italic") style.fontStyle = "italic";
    else if (d === "underline") style.textDecoration = "underline";
    else if (d === "strikethrough") style.textDecoration = "line-through";
    else if (d === "hidden") style.visibility = "hidden";
    // "blink" is skipped deliberately; "reverse" is already resolved by anser.
  }
  return Object.keys(style).length > 0 ? style : undefined;
}
