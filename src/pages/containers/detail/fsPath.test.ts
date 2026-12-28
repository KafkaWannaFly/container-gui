import { describe, expect, it } from "vitest";
import type { FsEntry } from "../../../types/docker";
import {
  ancestors,
  classify,
  isSensitive,
  join,
  normalize,
  parentOf,
  resolveLink,
  sortEntries,
} from "./fsPath";

describe("join and parentOf", () => {
  it("joins root and nested directories cleanly", () => {
    expect(join("/", "etc")).toBe("/etc");
    expect(join("/etc", "hosts")).toBe("/etc/hosts");
  });

  it("returns the parent directory or root for top-level paths", () => {
    expect(parentOf("/")).toBe("/");
    expect(parentOf("/etc")).toBe("/");
    expect(parentOf("/etc/nginx/nginx.conf")).toBe("/etc/nginx");
  });
});

describe("ancestors", () => {
  it("lists every ancestor from root down to the path itself", () => {
    expect(ancestors("/")).toEqual(["/"]);
    expect(ancestors("/var/log/nginx")).toEqual(["/", "/var", "/var/log", "/var/log/nginx"]);
    expect(ancestors("/var//log/")).toEqual(["/", "/var", "/var/log"]);
  });
});

describe("normalize and resolveLink", () => {
  it("collapses dot segments, parent traversals, and duplicate slashes", () => {
    expect(normalize("/")).toBe("/");
    expect(normalize("//etc/./nginx/../hosts")).toBe("/etc/hosts");
    expect(normalize("/a/b/../../../../etc")).toBe("/etc");
    expect(normalize("/a/..")).toBe("/");
  });

  it("resolves absolute and relative symlink targets", () => {
    expect(resolveLink("/usr/bin/python", "/usr/bin/python3.12")).toBe("/usr/bin/python3.12");
    expect(resolveLink("/etc/nginx/sites-enabled/app", "../sites-available/app")).toBe(
      "/etc/nginx/sites-available/app",
    );
    expect(resolveLink("/bin/sh", "busybox")).toBe("/bin/busybox");
  });
});

describe("classify", () => {
  it("identifies stdout, stderr, and virtual kernel filesystems", () => {
    expect(classify("/dev/stdout")).toBe("stdout");
    expect(classify("/proc/self/fd/1")).toBe("stdout");
    expect(classify("/dev/stderr")).toBe("stderr");
    expect(classify("/proc/self/fd/2")).toBe("stderr");
    expect(classify("/proc")).toBe("virtual");
    expect(classify("/proc/1/status")).toBe("virtual");
    expect(classify("/sys")).toBe("virtual");
    expect(classify("/sys/fs/cgroup")).toBe("virtual");
  });

  it("returns null for regular paths and similarly named prefixes", () => {
    expect(classify("/etc/hosts")).toBeNull();
    expect(classify("/process/info")).toBeNull();
    expect(classify("/system/app")).toBeNull();
  });
});

const makeEntry = (name: string, kind: FsEntry["kind"]): FsEntry => ({
  name,
  kind,
  size: 0,
  mode: "0644",
  owner: "root",
  mtime: 0,
  target: null,
});

describe("sortEntries", () => {
  it("sorts directories before non-directories and alphabetically within each group without mutating input", () => {
    const input = [
      makeEntry("zebra.txt", "file"),
      makeEntry("bin", "dir"),
      makeEntry("alpha.txt", "file"),
      makeEntry("etc", "dir"),
      makeEntry("link", "link"),
    ];
    const snapshot = [...input];
    const sorted = sortEntries(input);

    expect(sorted.map((e) => e.name)).toEqual(["bin", "etc", "alpha.txt", "link", "zebra.txt"]);
    expect(input).toEqual(snapshot);
  });
});

describe("isSensitive", () => {
  it("flags key files, credential filenames, and secret/ssh directories", () => {
    expect(isSensitive("/etc/ssl/server.key")).toBe(true);
    expect(isSensitive("/etc/ssl/cert.PEM")).toBe(true);
    expect(isSensitive("/app/store.p12")).toBe(true);
    expect(isSensitive("/root/.ssh/id_ed25519")).toBe(true);
    expect(isSensitive("/app/.env")).toBe(true);
    expect(isSensitive("/app/.env.production")).toBe(true);
    expect(isSensitive("/etc/shadow")).toBe(true);
    expect(isSensitive("/app/secrets.yaml")).toBe(true);
    expect(isSensitive("/run/secrets/db_password")).toBe(true);
    expect(isSensitive("/home/user/.ssh/config")).toBe(true);
  });

  it("does not flag ordinary application or config files", () => {
    expect(isSensitive("/etc/nginx/nginx.conf")).toBe(false);
    expect(isSensitive("/app/index.ts")).toBe(false);
    expect(isSensitive("/var/log/app.log")).toBe(false);
  });
});
