import { describe, expect, it } from "vitest";
import type { ContainerSummary, ImageInspect } from "../../../types/docker";
import {
  compareTags,
  findImageContainers,
  findUsedTags,
  formatPlatform,
  parseEnvEntries,
  registryPath,
  resolveManifest,
  splitRef,
} from "./imageDetailUtils";

describe("compareTags", () => {
  it("sorts newer semver tags first", () => {
    expect(["1.2.0", "1.10.0", "2.0.0", "1.2.1"].toSorted(compareTags)).toEqual([
      "2.0.0",
      "1.10.0",
      "1.2.1",
      "1.2.0",
    ]);
  });

  it("orders plain aliases latest, stable, mainline before others", () => {
    expect(["alpine", "mainline", "stable", "latest"].toSorted(compareTags)).toEqual([
      "latest",
      "stable",
      "mainline",
      "alpine",
    ]);
  });
});

describe("splitRef", () => {
  it("splits repo and tag", () => {
    expect(splitRef("nginx:1.27")).toEqual({ repo: "nginx", tag: "1.27" });
  });

  it("handles registry port without tag", () => {
    expect(splitRef("localhost:5000/app")).toEqual({ repo: "localhost:5000/app", tag: "latest" });
  });
});

describe("registryPath", () => {
  it("qualifies official and user Docker Hub repos", () => {
    expect(registryPath("nginx")).toBe("docker.io/library/nginx");
    expect(registryPath("myorg/app")).toBe("docker.io/myorg/app");
  });

  it("preserves explicit registries", () => {
    expect(registryPath("ghcr.io/org/app")).toBe("ghcr.io/org/app");
    expect(registryPath("localhost:5000/app")).toBe("localhost:5000/app");
    expect(registryPath("localhost/app")).toBe("localhost/app");
  });
});

describe("parseEnvEntries", () => {
  it("splits KEY=VALUE preserving extra equals signs", () => {
    expect(parseEnvEntries(["A=1", "B=x=y", "EMPTY"])).toEqual([
      ["A", "1"],
      ["B", "x=y"],
      ["EMPTY", ""],
    ]);
  });
});

const makeContainer = (overrides: Partial<ContainerSummary>): ContainerSummary => ({
  id: "c1",
  names: ["app"],
  image: "nginx:latest",
  imageId: "sha256:aaa111222333",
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

describe("resolveManifest & formatPlatform", () => {
  const baseImage: ImageInspect = {
    Id: "sha256:abcdef1234567890",
    RepoDigests: ["other@sha256:111", "nginx@sha256:222"],
    Os: "linux",
    Architecture: "amd64",
    Variant: "v3",
  };

  it("prefers digest matching repo", () => {
    expect(resolveManifest(baseImage, "nginx")).toBe("sha256:222");
    expect(resolveManifest(baseImage, "missing")).toBe("sha256:111");
  });

  it("formats platform segments", () => {
    expect(formatPlatform(baseImage)).toBe("linux/amd64/v3");
    expect(formatPlatform({ Id: "sha256:1" })).toBe("—");
  });
});

describe("findImageContainers & findUsedTags", () => {
  it("matches by imageId, normalized tag, or short id", () => {
    const containers = [
      makeContainer({ id: "c1", imageId: "sha256:aaa111222333", image: "nginx" }),
      makeContainer({ id: "c2", imageId: "sha256:other", image: "nginx:1.27" }),
      makeContainer({ id: "c3", imageId: "sha256:other", image: "redis:7" }),
    ];
    const matched = findImageContainers(
      containers,
      ["nginx:latest", "nginx:1.27"],
      "sha256:aaa111222333",
      "sha256:aaa111222333",
    );
    expect(matched.map((c) => c.id)).toEqual(["c1", "c2"]);
    expect(findUsedTags(matched, ["latest", "1.27", "unused"], "nginx")).toEqual(new Set(["latest", "1.27"]));
  });
});
