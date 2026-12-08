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

/** anser emits "r, g, b" triples tuned for dark backgrounds; the log view is always dark. */
function chunkStyle(chunk: AnserJsonEntry): CSSProperties | undefined {
  const style: CSSProperties = {};
  if (chunk.fg) style.color = `rgb(${chunk.fg})`;
  if (chunk.bg) style.backgroundColor = `rgb(${chunk.bg})`;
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
