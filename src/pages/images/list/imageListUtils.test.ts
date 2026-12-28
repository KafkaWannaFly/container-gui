import { describe, expect, it } from "vitest";
import type { ContainerSummary, ImageItem } from "../../../types/docker";
import { buildGroups, computeUsageByImage, filterImageGroups, flattenRows, splitRef } from "./imageListUtils";

const makeImage = (overrides: Partial<ImageItem>): ImageItem => ({
  id: "sha256:111",
  repoTags: ["nginx:latest"],
  repoDigests: [],
  size: 100,
  created: 1000,
  ...overrides,
});

const makeContainer = (overrides: Partial<ContainerSummary>): ContainerSummary => ({
  id: "c1",
  names: ["web"],
  image: "nginx:latest",
  imageId: "sha256:111",
  state: "running",
  status: "Up 1m",
  created: 0,
  ports: [],
  composeProject: null,
  composeService: null,
  composeWorkingDir: null,
  composeConfigFiles: null,
  ...overrides,
});

describe("splitRef", () => {
  it("splits repo and tag and defaults missing tag to latest", () => {
    expect(splitRef("nginx:1.27")).toEqual({ repo: "nginx", tag: "1.27" });
    expect(splitRef("localhost:5000/app")).toEqual({ repo: "localhost:5000/app", tag: "latest" });
  });
});

describe("buildGroups & flattenRows", () => {
  it("groups multi-version repos, leaves single versions flat, and sorts dangling last", () => {
    const groups = buildGroups([
      makeImage({ id: "sha256:dangling", repoTags: [], created: 500 }),
      makeImage({ id: "sha256:a", repoTags: ["nginx:1.26"], created: 100 }),
      makeImage({ id: "sha256:b", repoTags: ["nginx:1.27"], created: 200 }),
      makeImage({ id: "sha256:c", repoTags: ["alpine:3.20"], created: 150 }),
    ]);

    expect(groups.map((g) => ({ repo: g.repo, isGroup: g.isGroup, count: g.count }))).toEqual([
      { repo: "alpine", isGroup: false, count: 1 },
      { repo: "nginx", isGroup: true, count: 2 },
      { repo: "<none>", isGroup: false, count: 1 },
    ]);
    expect(groups[1]?.children?.map((c) => c.tag)).toEqual(["1.27", "1.26"]);
    expect(flattenRows(groups)).toHaveLength(4);
  });
});

describe("computeUsageByImage", () => {
  it("counts running/paused and stopped containers by imageId, digest, or tag", () => {
    const images = [
      makeImage({ id: "sha256:111", repoTags: ["nginx:latest"] }),
      makeImage({
        id: "sha256:222",
        repoTags: ["redis:7"],
        repoDigests: ["redis@sha256:digest222"],
      }),
      makeImage({ id: "sha256:333", repoTags: ["alpine:3.20"] }),
    ];
    const containers = [
      makeContainer({ id: "c1", imageId: "sha256:111", state: "running" }),
      makeContainer({ id: "c2", imageId: "sha256:111", state: "exited" }),
      makeContainer({ id: "c3", imageId: "sha256:other", image: "redis@sha256:digest222", state: "paused" }),
      makeContainer({ id: "c4", imageId: "sha256:other", image: "alpine:3.20", state: "exited" }),
    ];

    const usage = computeUsageByImage(containers, images);
    expect(usage.get("sha256:111")).toEqual({ total: 2, running: 1 });
    expect(usage.get("sha256:222")).toEqual({ total: 1, running: 1 });
    expect(usage.get("sha256:333")).toEqual({ total: 1, running: 0 });
  });
});

describe("filterImageGroups", () => {
  it("filters by usage and search query while trimming group children", () => {
    const groups = buildGroups([
      makeImage({ id: "sha256:a", repoTags: ["nginx:1.26"], created: 100 }),
      makeImage({ id: "sha256:b", repoTags: ["nginx:1.27"], created: 200 }),
      makeImage({ id: "sha256:c", repoTags: ["redis:7"], created: 150 }),
    ]);
    const usage = new Map([["sha256:b", { total: 1, running: 1 }]]);

    const inUse = filterImageGroups(groups, "in-use", usage, false, () => true);
    expect(inUse).toHaveLength(1);
    expect(inUse[0]?.children?.map((c) => c.tag)).toEqual(["1.27"]);

    const byTag = filterImageGroups(groups, "all", usage, true, (t) => t.includes("1.26"));
    expect(byTag).toHaveLength(1);
    expect(byTag[0]?.children?.map((c) => c.tag)).toEqual(["1.26"]);
  });
});
