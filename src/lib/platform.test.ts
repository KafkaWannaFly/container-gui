import { afterEach, describe, expect, it, vi } from "vitest";
import { hostPlatform, hostPlatformName, modKey } from "./platform";

function stubPlatform(platform: string) {
  vi.stubGlobal("window", { __TAURI_OS_PLUGIN_INTERNALS__: { platform } });
}

describe("platform", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("falls back to Windows outside Tauri", () => {
    expect(hostPlatform()).toBe("windows");
  });

  it("names the host and its shortcut modifier", () => {
    stubPlatform("macos");
    expect([hostPlatform(), hostPlatformName(), modKey()]).toEqual(["macos", "macOS", "⌘"]);
    stubPlatform("linux");
    expect([hostPlatform(), hostPlatformName(), modKey()]).toEqual(["linux", "Linux", "Ctrl"]);
  });
});
