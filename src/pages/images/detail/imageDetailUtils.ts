import { type ContainerSummary, type ImageInspect, shortId } from "../../../types/docker";

const NAMED_ORDER = ["latest", "stable", "mainline"];
const nums = (t: string) => t.match(/\d+(?:\.\d+)*/g)?.flatMap((s) => s.split(".").map(Number)) ?? [];

/** Newer versions first; plain aliases (latest, stable…) in a fixed order. */
export function compareTags(a: string, b: string): number {
  const na = nums(a);
  const nb = nums(b);
  if (!na.length && !nb.length) {
    const ia = NAMED_ORDER.findIndex((x) => a.startsWith(x));
    const ib = NAMED_ORDER.findIndex((x) => b.startsWith(x));
    if (ia !== ib) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    return a.localeCompare(b);
  }
  for (let i = 0; i < Math.max(na.length, nb.length); i += 1) {
    const d = (nb[i] ?? -1) - (na[i] ?? -1);
    if (d !== 0) return d;
  }
  return a.localeCompare(b);
}

export function splitRef(ref: string): { repo: string; tag: string } {
  const at = ref.lastIndexOf(":");
  return at > ref.lastIndexOf("/")
    ? { repo: ref.slice(0, at), tag: ref.slice(at + 1) }
    : { repo: ref, tag: "latest" };
}

/** `nginx` → `docker.io/library/nginx`; registry-qualified names are kept. */
export function registryPath(repo: string): string {
  const parts = repo.split("/");
  if (parts.length === 1) return `docker.io/library/${repo}`;
  const [first] = parts;
  if (parts.length === 2 && first && !first.includes(".") && !first.includes(":") && first !== "localhost") {
    return `docker.io/${repo}`;
  }
  return repo;
}

export function parseEnvEntries(env: string[] | null | undefined): [string, string][] {
  return (env ?? []).map((e): [string, string] => {
    const at = e.indexOf("=");
    return at < 0 ? [e, ""] : [e.slice(0, at), e.slice(at + 1)];
  });
}

export function resolveManifest(image: ImageInspect, repo: string): string | undefined {
  const digests = image.RepoDigests ?? [];
  return (digests.find((d) => d.startsWith(`${repo}@`)) ?? digests[0])?.split("@")[1];
}

export function formatPlatform(image: ImageInspect): string {
  return [image.Os, image.Architecture, image.Variant].filter(Boolean).join("/") || "—";
}

export function findImageContainers(
  allContainers: ContainerSummary[],
  refs: string[],
  id: string,
  imageId: string | undefined,
): ContainerSummary[] {
  const names = new Set(refs.flatMap((r) => (r.includes(":") ? [r] : [`${r}:latest`])));
  const bare = shortId(id);
  return allContainers.filter(
    (c) =>
      (imageId ? c.imageId === imageId : false) ||
      names.has(c.image.includes(":") ? c.image : `${c.image}:latest`) ||
      shortId(c.image) === bare,
  );
}

export function findUsedTags(containers: ContainerSummary[], tags: string[], repo: string): Set<string> {
  const names = new Set(containers.map((c) => c.image));
  return new Set(tags.filter((t) => names.has(`${repo}:${t}`) || (t === "latest" && names.has(repo))));
}
