/** Trim an append-only log buffer in place once it exceeds `maxLines`, dropping `dropChunk` extra oldest items. */
export function trimLogBuffer(buf: unknown[], maxLines: number, dropChunk: number): void {
  if (buf.length > maxLines) {
    buf.splice(0, buf.length - maxLines + dropChunk);
  }
}

export function tailToNumber(value: string): number | null {
  if (value === "all" || value === "since") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function isNearTimestamp(anchorMs: number | null, tsMs: number | null, windowMs = 2_000): boolean {
  return anchorMs != null && tsMs != null && Math.abs(tsMs - anchorMs) <= windowMs;
}

export function scrollPanesToBottom(container: HTMLElement | null): void {
  if (!container) return;
  for (const pane of container.querySelectorAll("[data-pane]")) {
    pane.scrollTop = pane.scrollHeight;
  }
}

export function isPaneAtBottom(el: HTMLElement, threshold = 8): boolean {
  return el.scrollHeight - el.scrollTop - el.clientHeight <= threshold;
}
