import { describe, expect, it } from "vitest";
import type { FsChange } from "../../../../types/docker";
import {
  baseName,
  changedDirsFrom,
  type ContainerMount,
  isNoShellError,
  mountAtPath,
  mountForPath,
  pathSegments,
} from "./model";

describe("files/model", () => {
  it("computes ancestor directories of changed paths", () => {
    const map = new Map<string, FsChange["kind"]>([
      ["/etc/nginx/nginx.conf", "C"],
      ["/var/log/app.log", "A"],
    ]);
    expect([...changedDirsFrom(map)].toSorted()).toEqual(["/", "/etc", "/etc/nginx", "/var", "/var/log"]);
  });

  it("finds exact and deepest matching mount for a path", () => {
    const mounts: ContainerMount[] = [
      { Type: "volume", Destination: "/data", Name: "vol1" },
      { Type: "bind", Destination: "/data/sub", Source: "/host/sub" },
    ];
    expect(mountAtPath(mounts, "/data")?.Name).toBe("vol1");
    expect(mountAtPath(mounts, "/data/sub/file")).toBeUndefined();
    expect(mountForPath(mounts, "/data/sub/file")?.Destination).toBe("/data/sub");
    expect(mountForPath(mounts, "/data/other")?.Destination).toBe("/data");
    expect(mountForPath(mounts, "/etc")).toBeUndefined();
  });

  it("detects no-shell exec errors", () => {
    expect(isNoShellError("OCI runtime exec failed: exec failed")).toBe(true);
    expect(isNoShellError("executable file not found in $PATH")).toBe(true);
    expect(isNoShellError("no such file or directory: /bin/sh")).toBe(true);
    expect(isNoShellError("permission denied")).toBe(false);
  });

  it("extracts base names and path segments", () => {
    expect(baseName("/etc/nginx/nginx.conf")).toBe("nginx.conf");
    expect(baseName("/var/log///")).toBe("log");
    expect(baseName("/")).toBe("download");
    expect(pathSegments("/")).toEqual([]);
    expect(pathSegments("/etc/nginx/nginx.conf")).toEqual(["etc", "nginx", "nginx.conf"]);
  });
});
