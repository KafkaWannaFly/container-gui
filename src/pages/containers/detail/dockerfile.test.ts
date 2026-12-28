import { describe, expect, it } from "vitest";
import type { LayerHistoryItem } from "../../../types/docker";
import { baseBoundary, historyText, oldestFirst, reconstructDockerfile, toInstruction } from "./dockerfile";

function layer(createdBy: string, size = 0, created = 1_700_000_000): LayerHistoryItem {
  return { id: "", created, createdBy, size, tags: [], comment: "" };
}

describe("toInstruction", () => {
  it("cleans BuildKit comments, nop prefixes, and shell RUN wrappers", () => {
    expect(toInstruction("WORKDIR /app # buildkit")).toEqual({ text: "WORKDIR /app", args: [] });
    expect(toInstruction("/bin/sh -c #(nop) ENV NODE_ENV=production")).toEqual({
      text: "ENV NODE_ENV=production",
      args: [],
    });
    expect(toInstruction("/bin/sh -c apk add curl")).toEqual({
      text: "RUN apk add curl",
      args: [],
    });
  });

  it("extracts BuildKit build args and strips /bin/sh or /bin/bash wrappers", () => {
    expect(toInstruction("RUN |2 FOO=1 BAR=two /bin/sh -c echo $FOO # buildkit")).toEqual({
      text: "RUN echo $FOO",
      args: ["FOO=1", "BAR=two"],
    });
    expect(toInstruction("RUN |1 VER=3 /bin/bash -c make build")).toEqual({
      text: "RUN make build",
      args: ["VER=3"],
    });
  });

  it("normalizes exec-form arrays, EXPOSE maps, legacy ADD/COPY, and chained RUN commands", () => {
    expect(toInstruction('CMD ["nginx" "-g" "daemon off;"]')).toEqual({
      text: 'CMD ["nginx", "-g", "daemon off;"]',
      args: [],
    });
    expect(toInstruction('ENTRYPOINT ["/bin/app" "--port=80"]')).toEqual({
      text: 'ENTRYPOINT ["/bin/app", "--port=80"]',
      args: [],
    });
    expect(toInstruction("EXPOSE map[80/tcp:{} 443/tcp:{}]")).toEqual({
      text: "EXPOSE 80/tcp 443/tcp",
      args: [],
    });
    expect(toInstruction("ADD file:0123abcd in /")).toEqual({
      text: "ADD file:0123abcd /",
      args: [],
    });
    expect(toInstruction("COPY dir:deadbeef in /app")).toEqual({
      text: "COPY dir:deadbeef /app",
      args: [],
    });
    expect(toInstruction("RUN apt-get update && apt-get install -y curl && rm -rf /var/lib/apt")).toEqual({
      text: "RUN apt-get update \\\n    && apt-get install -y curl \\\n    && rm -rf /var/lib/apt",
      args: [],
    });
  });
});

describe("oldestFirst", () => {
  it("reverses layer order without mutating the input array", () => {
    const items = [layer("newest"), layer("middle"), layer("oldest")];
    const result = oldestFirst(items);
    expect(result.map((l) => l.createdBy)).toEqual(["oldest", "middle", "newest"]);
    expect(items.map((l) => l.createdBy)).toEqual(["newest", "middle", "oldest"]);
  });
});

describe("baseBoundary", () => {
  it("finds the index right after the last CMD/ENTRYPOINT followed by real work", () => {
    const layers = [
      layer("ADD file:abc in /", 5_000_000),
      layer('/bin/sh -c #(nop) CMD ["/bin/sh"]', 0),
      layer("COPY . /app # buildkit", 1024),
      layer('CMD ["node", "server.js"]', 0),
    ];
    expect(baseBoundary(layers)).toBe(2);
  });

  it("returns 0 when no CMD/ENTRYPOINT precedes real work", () => {
    const onlyMetadataAfter = [
      layer("ADD file:abc in /", 5_000_000),
      layer('CMD ["/bin/sh"]', 0),
      layer("LABEL version=1", 0),
    ];
    expect(baseBoundary(onlyMetadataAfter)).toBe(0);
    expect(baseBoundary([])).toBe(0);
  });
});

describe("reconstructDockerfile", () => {
  it("emits header and deduplicated ARGs without a boundary section when unknown", () => {
    const layers = [
      layer("ARG VERSION=1"),
      layer("ARG VERSION=1"),
      layer("RUN |2 VERSION=1 ENV=prod /bin/sh -c echo $VERSION $ENV # buildkit", 100),
      layer('CMD ["app"]', 0),
    ];
    const text = reconstructDockerfile("my-app:latest", layers);
    expect(text).toContain("# Reconstructed from: docker history --no-trunc my-app:latest");
    expect(text).not.toContain("base image layers");
    expect(text.match(/^ARG VERSION=1$/gm)).toHaveLength(1);
    expect(text).toContain("ARG ENV=prod\nRUN echo $VERSION $ENV");
    expect(text.endsWith("\n")).toBe(true);
  });

  it("splits base image and app layers with custom or inferred baseName when a boundary exists", () => {
    const layers = [
      layer("ADD file:abc in /", 1_000),
      layer('CMD ["/bin/sh"]', 0),
      layer("RUN echo hi # buildkit", 50),
    ];
    const withBase = reconstructDockerfile("web:1", layers, "alpine:3.20");
    expect(withBase).toContain("# ---- base image layers (alpine:3.20) ----");
    expect(withBase).toContain("# ---- web:1 ----");

    const inferred = reconstructDockerfile("web:1", layers);
    expect(inferred).toContain("# ---- base image layers (inferred) ----");
  });
});

describe("historyText", () => {
  it("renders aligned columns with full createdBy strings", () => {
    const layers = [layer("ADD rootfs.tar /", 1024, 100), layer("CMD [sh]", 0, 200)];
    const out = historyText(
      layers,
      (n) => `${n}B`,
      (t) => `t=${t}`,
    );
    const lines = out.trimEnd().split("\n");
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe("#   CREATED   SIZE    CREATED BY");
    expect(lines[1]).toBe("1   t=100     1024B   ADD rootfs.tar /");
    expect(lines[2]).toBe("2   t=200     0B      CMD [sh]");
    expect(out.endsWith("\n")).toBe(true);
  });
});
