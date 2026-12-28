import type { ContainerInspect, FileContent, FsChange, FsEntry } from "../../../../types/docker";
import { ancestors, type Special } from "../fsPath";

export const PAGE = 1_000;
export const MAX_PAGE = 20_000;
export const MOUNT_TONE: Record<string, string> = { bind: "lav", tmpfs: "amber", volume: "teal" };

export type ContainerMount = NonNullable<ContainerInspect["Mounts"]>[number];

export type DirState = {
  listing?: { entries: FsEntry[]; truncated: boolean } | undefined;
  error?: string | undefined;
  loading: boolean;
  limit: number;
};

/** What the viewer shows for an opened path after following symlinks. */
export type Opened =
  | { kind: "content"; file: FileContent; path: string; chain: string[] }
  | { kind: "special"; special: Exclude<Special, null>; path: string; chain: string[] }
  | { kind: "dir"; path: string; chain: string[] };

export type FileRow = { key: string; path: string; entry: FsEntry };

export function changedDirsFrom(changeMap: Map<string, FsChange["kind"]>): Set<string> {
  const set = new Set<string>();
  for (const path of changeMap.keys()) for (const a of ancestors(path).slice(0, -1)) set.add(a);
  return set;
}

export function mountAtPath(mounts: ContainerMount[], path: string): ContainerMount | undefined {
  return mounts.find((m) => m.Destination === path);
}

export function mountForPath(mounts: ContainerMount[], path: string): ContainerMount | undefined {
  return mounts
    .filter((m) => m.Destination && (path === m.Destination || path.startsWith(`${m.Destination}/`)))
    .toSorted((a, b) => (b.Destination?.length ?? 0) - (a.Destination?.length ?? 0))[0];
}

export function isNoShellError(error: string): boolean {
  return /executable file not found|no such file or directory.*sh|OCI runtime exec failed/i.test(error);
}

export function baseName(path: string): string {
  return path.replace(/\/+$/, "").split("/").pop() || "download";
}

export function pathSegments(path: string): string[] {
  return path === "/" ? [] : path.slice(1).split("/");
}
