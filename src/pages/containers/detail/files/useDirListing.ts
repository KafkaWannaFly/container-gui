import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSize } from "ahooks";
import { App } from "antd";
import { useMemo, useRef, useState } from "react";
import { detectLanguage } from "../../../../components/CodeView";
import { queryKeys } from "../../../../lib/queryClient";
import {
  containerChanges,
  listContainerDir,
  readContainerFile,
  toError,
} from "../../../../services/tauriApi";
import type { FsEntry } from "../../../../types/docker";
import { ancestors, classify, isSensitive, parentOf, resolveLink } from "../fsPath";
import { changedDirsFrom, type DirState, MAX_PAGE, type Opened, PAGE } from "./model";

const MAX_SYMLINK_HOPS = 8;

/** Read a path, following up to 8 symlinks; stops early at kernel paths. */
export function readResolved(id: string, start: string): Promise<Opened> {
  // Each hop depends on the previous link's target, so resolve sequentially.
  async function hop(path: string, chain: string[], remaining: number): Promise<Opened> {
    if (remaining === 0) throw new Error(`Too many symlinks starting at ${start}`);
    const special = classify(path);
    if (special) return { kind: "special", special, path, chain };
    const file = await readContainerFile(id, path);
    if (file.kind === "link" && file.linkTarget) {
      return hop(resolveLink(path, file.linkTarget), [...chain, path], remaining - 1);
    }
    if (file.kind === "dir") return { kind: "dir", path, chain };
    return { kind: "content", file, path, chain };
  }

  return hop(start, [], MAX_SYMLINK_HOPS);
}

/** Track an element's height for antd's virtual Tree/Table, which need a number. */
export function useHeight<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const size = useSize(ref);
  return [ref, size ? Math.max(120, Math.floor(size.height)) : 400] as const;
}

export function useDirListing({
  id,
  startedAt,
  running,
  cwd,
}: {
  id: string;
  startedAt: string | undefined;
  running: boolean;
  cwd: string;
}) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [limits, setLimits] = useState<Record<string, number>>({});
  const [growing, setGrowing] = useState<string | null>(null);

  // Directories requested so far (tree expansion, cwd) and their entry limits.
  // `startedAt` is in the query key so a restarted container starts fresh.
  const paths = useMemo(() => [...new Set(["/", cwd, ...Object.keys(limits)])], [cwd, limits]);
  const dirQueries = useQueries({
    queries: paths.map((path) => {
      const limit = limits[path] ?? PAGE;
      return {
        queryKey: queryKeys.containerDir(id, startedAt, path, limit),
        queryFn: () => listContainerDir(id, path, limit),
        enabled: running,
        staleTime: Number.POSITIVE_INFINITY,
        retry: false,
      };
    }),
  });
  const dirs = useMemo(() => {
    const result: Record<string, DirState> = {};
    paths.forEach((path, i) => {
      const query = dirQueries[i];
      if (!running || !query) return;
      result[path] = {
        listing: query.data,
        error: query.error ? toError(query.error).message : undefined,
        loading: query.isFetching,
        limit: limits[path] ?? PAGE,
      };
    });
    return result;
  }, [paths, dirQueries, limits, running]);

  const requestDir = (path: string) => setLimits((l) => (path in l ? l : { ...l, [path]: PAGE }));
  const reloadDirs = () => queryClient.invalidateQueries({ queryKey: queryKeys.containerDirs(id) });
  // Prefetch the bigger listing first so the current one stays on screen meanwhile.
  const loadMore = async (path: string) => {
    setGrowing(path);
    try {
      await queryClient.fetchQuery({
        queryKey: queryKeys.containerDir(id, startedAt, path, MAX_PAGE),
        queryFn: () => listContainerDir(id, path, MAX_PAGE),
        staleTime: Number.POSITIVE_INFINITY,
      });
      setLimits((l) => ({ ...l, [path]: MAX_PAGE }));
    } catch (err) {
      message.error(toError(err).message);
    } finally {
      setGrowing(null);
    }
  };

  const loadedKeys = Object.keys(dirs).filter((k) => dirs[k]?.listing || dirs[k]?.error);

  return { dirs, loadedKeys, growing, requestDir, reloadDirs, loadMore };
}

export function useFilesNavigation(id: string, clearSearch: () => void) {
  const [cwd, setCwd] = useState("/");
  const [open, setOpen] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string[]>(["/"]);
  const [revealed, setRevealed] = useState(false);

  const changes = useQuery({
    queryKey: queryKeys.containerChanges(id),
    queryFn: () => containerChanges(id),
    staleTime: 30_000,
  });
  const changeMap = useMemo(() => new Map((changes.data ?? []).map((c) => [c.path, c.kind])), [changes.data]);
  const changedDirs = useMemo(() => changedDirsFrom(changeMap), [changeMap]);

  const expandTo = (path: string) => setExpanded((e) => [...new Set([...e, ...ancestors(path)])]);
  const go = (path: string) => {
    setCwd(path);
    setOpen(null);
    clearSearch();
    expandTo(path);
  };

  const opened = useQuery({
    queryKey: queryKeys.containerFile(id, open),
    queryFn: async () => {
      const result = await readResolved(id, open as string);
      // A link that turned out to point at a directory navigates there.
      if (result.kind === "dir") go(result.path);
      return result;
    },
    enabled: open != null,
    staleTime: (query) => (query.state.data?.kind === "dir" ? 0 : 10_000),
    retry: false,
  });

  const visit = (path: string, entry?: FsEntry) => {
    if (entry?.kind === "dir" || path === "/") {
      go(path);
      return;
    }
    setCwd(parentOf(path));
    expandTo(parentOf(path));
    setOpen(path);
    setRevealed(false);
  };

  const data = opened.data;
  const file = data?.kind === "content" ? data.file : null;
  const linked = data && data.chain.length > 0 ? data : null;
  const lines = useMemo(() => (file?.content ? file.content.replace(/\n$/, "").split("\n") : []), [file]);
  const lang = useMemo(
    () => (file?.content ? detectLanguage(data?.path ?? "", file.content) : null),
    [file, data?.path],
  );
  const masked = !!file?.content && isSensitive(data?.path ?? "") && !revealed;

  return {
    cwd,
    open,
    expanded,
    setExpanded,
    setRevealed,
    changes,
    changeMap,
    changedDirs,
    opened,
    data,
    file,
    linked,
    lines,
    lang,
    masked,
    go,
    visit,
  };
}
