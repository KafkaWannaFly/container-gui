import type { KubeTabDef } from "../model";

export function resolveActiveTab(allTabs: readonly KubeTabDef[], tabParam: string | null): string {
  return allTabs.some((t) => t.key === tabParam) ? (tabParam as string) : "overview";
}

export function nextTabKey(allTabs: readonly KubeTabDef[], currentKey: string, key: string): string | null {
  if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(key)) return null;
  const index = allTabs.findIndex((item) => item.key === currentKey);
  if (index < 0 || allTabs.length === 0) return null;
  let next = index;
  if (key === "ArrowRight") next = (index + 1) % allTabs.length;
  else if (key === "ArrowLeft") next = (index - 1 + allTabs.length) % allTabs.length;
  else if (key === "Home") next = 0;
  else if (key === "End") next = allTabs.length - 1;
  return allTabs[next]?.key ?? null;
}
