import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FileContent } from "../../../../types/docker";

const { readContainerFileMock } = vi.hoisted(() => ({
  readContainerFileMock: vi.fn<(id: string, path: string) => Promise<FileContent>>(),
}));

vi.mock("../../../../services/tauriApi", () => ({
  readContainerFile: readContainerFileMock,
  listContainerDir: vi.fn<(id: string, path: string) => Promise<unknown>>(),
  containerChanges: vi.fn<(id: string) => Promise<unknown>>(),
  toError: (err: unknown) => (err instanceof Error ? err : new Error(String(err))),
}));

vi.mock("../../../../components/CodeView", () => ({
  detectLanguage: () => null,
}));

import { readResolved } from "./useDirListing";

function makeFile(path: string, kind: string, linkTarget: string | null = null): FileContent {
  return {
    path,
    kind,
    size: 5,
    mode: "0644",
    mtime: 0,
    linkTarget,
    content: kind === "file" ? "hello" : null,
    binary: false,
    truncated: false,
  };
}

function mockTree(files: Record<string, FileContent>, visited: string[] = []) {
  readContainerFileMock.mockImplementation(async (_id, path) => {
    visited.push(path);
    const file = files[path];
    if (!file) throw new Error(`ENOENT: ${path}`);
    return file;
  });
  return visited;
}

describe("readResolved", () => {
  beforeEach(() => {
    readContainerFileMock.mockReset();
  });

  it("returns regular file content without following links", async () => {
    const file = makeFile("/etc/hosts", "file");
    const visited = mockTree({ "/etc/hosts": file });

    const result = await readResolved("c1", "/etc/hosts");

    expect(result).toEqual({ kind: "content", file, path: "/etc/hosts", chain: [] });
    expect(visited).toEqual(["/etc/hosts"]);
    expect(readContainerFileMock).toHaveBeenCalledWith("c1", "/etc/hosts");
  });

  it("follows relative and absolute symlink hops sequentially and records the chain", async () => {
    const visited = mockTree({
      "/usr/bin/python": makeFile("/usr/bin/python", "link", "python3.12"),
      "/usr/bin/python3.12": makeFile("/usr/bin/python3.12", "link", "/opt/python3"),
      "/opt/python3": makeFile("/opt/python3", "file"),
    });

    const result = await readResolved("c1", "/usr/bin/python");

    expect(result.kind).toBe("content");
    expect(result.path).toBe("/opt/python3");
    expect(result.chain).toEqual(["/usr/bin/python", "/usr/bin/python3.12"]);
    expect(visited).toEqual(["/usr/bin/python", "/usr/bin/python3.12", "/opt/python3"]);
  });

  it("resolves a symlink that points to a directory", async () => {
    mockTree({
      "/var/home-link": makeFile("/var/home-link", "link", "/var/log"),
      "/var/log": makeFile("/var/log", "dir"),
    });

    const result = await readResolved("c1", "/var/home-link");

    expect(result).toEqual({ kind: "dir", path: "/var/log", chain: ["/var/home-link"] });
  });

  it("stops at kernel paths without reading them, including symlink targets", async () => {
    expect(await readResolved("c1", "/proc/self/fd/1")).toEqual({
      kind: "special",
      special: "stdout",
      path: "/proc/self/fd/1",
      chain: [],
    });
    expect(readContainerFileMock).not.toHaveBeenCalled();

    mockTree({
      "/dev/fd-link": makeFile("/dev/fd-link", "link", "/proc/version"),
    });
    expect(await readResolved("c1", "/dev/fd-link")).toEqual({
      kind: "special",
      special: "virtual",
      path: "/proc/version",
      chain: ["/dev/fd-link"],
    });
    expect(readContainerFileMock).toHaveBeenCalledTimes(1);
  });

  it("allows 7 hops landing on a target on the 8th read, but rejects an 8th link hop", async () => {
    const files: Record<string, FileContent> = {};
    for (let i = 0; i < 7; i += 1) files[`/l${i}`] = makeFile(`/l${i}`, "link", `/l${i + 1}`);
    files["/l7"] = makeFile("/l7", "file");
    mockTree(files);

    const ok = await readResolved("c1", "/l0");
    expect(ok.kind).toBe("content");
    expect(ok.path).toBe("/l7");
    expect(ok.chain).toHaveLength(7);

    readContainerFileMock.mockClear();
    files["/l7"] = makeFile("/l7", "link", "/l8");
    mockTree(files);

    await expect(readResolved("c1", "/l0")).rejects.toThrow("Too many symlinks starting at /l0");
    expect(readContainerFileMock).toHaveBeenCalledTimes(8);
  });

  it("propagates read failures", async () => {
    readContainerFileMock.mockRejectedValue(new Error("permission denied"));
    await expect(readResolved("c1", "/root/secret")).rejects.toThrow("permission denied");
  });
});
