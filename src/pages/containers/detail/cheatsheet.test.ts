import { describe, expect, it } from "vitest";
import { cheatSheet } from "./cheatsheet";

describe("cheatSheet", () => {
  it("includes alpine package commands for alpine", () => {
    const groups = cheatSheet("alpine");
    const packages = groups.find((g) => g.title === "Packages");
    expect(packages).toBeDefined();
    expect(packages?.items.some((i) => i.cmd.startsWith("apk "))).toBe(true);
  });

  it("includes debian/apt commands for debian and ubuntu", () => {
    for (const distro of ["debian", "ubuntu"]) {
      const packages = cheatSheet(distro).find((g) => g.title === "Packages");
      expect(packages).toBeDefined();
      expect(packages?.items.some((i) => i.cmd.includes("apt-get"))).toBe(true);
    }
  });

  it("includes rpm/dnf commands for RHEL-family distros", () => {
    for (const distro of ["rhel", "centos", "fedora", "rocky", "almalinux", "amzn", "ol"]) {
      const packages = cheatSheet(distro).find((g) => g.title === "Packages");
      expect(packages).toBeDefined();
      expect(packages?.items.some((i) => i.cmd.includes("rpm"))).toBe(true);
    }
  });

  it("omits the Packages group for unknown or empty osId while keeping core groups", () => {
    const groups = cheatSheet("scratch");
    expect(groups.map((g) => g.title)).toEqual(["Navigate", "Files", "Processes", "Network", "Shortcuts"]);
    expect(cheatSheet("").find((g) => g.title === "Packages")).toBeUndefined();
  });
});
