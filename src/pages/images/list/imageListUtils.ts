import type { ContainerSummary, ImageItem } from "../../../types/docker";

export interface ImageUsage {
  total: number;
  running: number;
}

export interface Row {
  key: string;
  isGroup: boolean;
  inGroup?: boolean;
  id: string;
  repo: string;
  tag: string;
  // Reference passed to Docker when deleting: `repo:tag` for tagged versions, image ID otherwise.
  ref: string;
  size: number;
  created: number;
  dangling: boolean;
  sharedWith: number;
  count: number;
  children?: Row[];
}

export function splitRef(ref: string): { repo: string; tag: string } {
  const idx = ref.lastIndexOf(":");
  const slash = ref.lastIndexOf("/");
  if (idx > slash) return { repo: ref.slice(0, idx), tag: ref.slice(idx + 1) };
  return { repo: ref, tag: "latest" };
}

export function buildGroups(images: ImageItem[]): Row[] {
  const groups = new Map<string, Row[]>();
  for (const image of images) {
    const valid = image.repoTags.filter((t) => t && !t.startsWith("<none>"));
    if (valid.length === 0) {
      const list = groups.get("<none>") ?? [];
      list.push({
        key: image.id,
        isGroup: false,
        id: image.id,
        repo: "<none>",
        tag: "<none>",
        ref: image.id,
        size: image.size,
        created: image.created,
        dangling: true,
        sharedWith: 0,
        count: 1,
      });
      groups.set("<none>", list);
      continue;
    }
    for (const ref of valid) {
      const { repo, tag } = splitRef(ref);
      const list = groups.get(repo) ?? [];
      list.push({
        key: `${image.id}::${ref}`,
        isGroup: false,
        id: image.id,
        repo,
        tag,
        ref,
        size: image.size,
        created: image.created,
        dangling: false,
        sharedWith: valid.length - 1,
        count: 1,
      });
      groups.set(repo, list);
    }
  }
  return [...groups.entries()]
    .flatMap(([repo, children]): Row[] => {
      children.sort((a, b) => b.created - a.created);
      const newest = children[0];
      if (!newest) return [];
      // A repository with a single version stays a plain row, like a standalone container.
      if (children.length === 1) return [newest];
      return [
        {
          key: `group::${repo}`,
          isGroup: true,
          id: newest.id,
          repo,
          tag: "",
          ref: "",
          size: 0,
          created: newest.created,
          dangling: repo === "<none>",
          sharedWith: 0,
          count: children.length,
          children: children.map((child) => ({ ...child, inGroup: true })),
        },
      ];
    })
    .toSorted((a, b) => Number(a.dangling) - Number(b.dangling) || a.repo.localeCompare(b.repo));
}

export function flattenRows(rows: Row[]): Row[] {
  return rows.flatMap((r) => (r.isGroup ? (r.children ?? []) : [r]));
}

export function computeUsageByImage(
  containers: ContainerSummary[],
  images: ImageItem[],
): Map<string, ImageUsage> {
  const map = new Map<string, ImageUsage>();
  const bump = (id: string, running: boolean) => {
    const entry = map.get(id) ?? { total: 0, running: 0 };
    entry.total += 1;
    if (running) entry.running += 1;
    map.set(id, entry);
  };
  for (const c of containers) {
    bump(c.imageId, c.state === "running" || c.state === "paused");
  }
  // Mirror the backend prune keep-rules: under the containerd image store
  // a container's imageId can differ from the listed id, so a digest or
  // plain-tag reference also marks the image in use.
  for (const image of images) {
    if (map.has(image.id)) continue;
    for (const c of containers) {
      const running = c.state === "running" || c.state === "paused";
      const at = c.image.lastIndexOf("@");
      if (at >= 0) {
        const digest = c.image.slice(at + 1);
        if (digest === image.id || image.repoDigests.some((d) => d.endsWith(`@${digest}`))) {
          bump(image.id, running);
        }
      } else if (!c.image.startsWith("sha256:") && image.repoTags.includes(c.image)) {
        bump(image.id, running);
      }
    }
  }
  return map;
}

export function filterImageGroups(
  groups: Row[],
  usage: string,
  usageByImage: Map<string, ImageUsage>,
  searchActive: boolean,
  searchMatch: (text: string) => boolean,
): Row[] {
  // Usage is per image id, so groups keep only the children that match.
  const matchesUsage = (row: Row) => usage === "all" || usageByImage.has(row.id) === (usage === "in-use");
  const byUsage =
    usage === "all"
      ? groups
      : groups.flatMap((row): Row[] => {
          if (!row.isGroup) return matchesUsage(row) ? [row] : [];
          const children = (row.children ?? []).filter(matchesUsage);
          return children.length ? [{ ...row, children, count: children.length }] : [];
        });
  if (!searchActive) return byUsage;
  return byUsage.flatMap((row): Row[] => {
    if (searchMatch(row.repo)) return [row];
    if (!row.isGroup) return searchMatch(row.tag) ? [row] : [];
    const children = (row.children ?? []).filter((c) => searchMatch(c.tag));
    return children.length ? [{ ...row, children, count: children.length }] : [];
  });
}
