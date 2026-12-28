export function utilizationColor(pct: number): string {
  if (pct >= 90) return "var(--coral)";
  if (pct >= 75) return "var(--amber)";
  return "var(--green)";
}
