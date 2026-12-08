import Anser from "anser";
import { escapeCarriageReturn } from "escape-carriage";
import stripAnsi from "strip-ansi";

/**
 * Log text pipeline shared by the log views and search/level parsing.
 *
 * Docker captures terminal control sequences verbatim: systemd spinner
 * frames arrive as ESC M (cursor up) + \r + text, and progress bars
 * overwrite themselves with \r. escape-carriage resolves the overwrites
 * like a terminal would, anser styles the SGR color codes, and strip-ansi
 * removes whatever anser passes through (ESC M, OSC titles, …).
 */

/** True when text carries escapes or carriage returns worth processing. */
export function hasControlChars(text: string): boolean {
  return text.includes("\x1b") || text.includes("\r");
}

/** Resolve \r overwrites like a terminal; drop leftovers (e.g. CRLF tails). */
function resolveCarriage(text: string): string {
  return escapeCarriageReturn(text).replace(/\r/g, "");
}

/** Plain text for search matching and level inference: escapes gone, \r resolved. */
export function plainLogText(text: string): string {
  if (!hasControlChars(text)) return text;
  return stripAnsi(resolveCarriage(text));
}

/** Styled chunks for rendering; content is free of non-color escapes. */
export function logTextChunks(text: string): Anser.AnserJsonEntry[] {
  const chunks = Anser.ansiToJson(resolveCarriage(text), { json: true, remove_empty: true });
  for (const chunk of chunks) chunk.content = stripAnsi(chunk.content);
  return chunks.filter((chunk) => chunk.content.length > 0);
}
