import { platform } from "@tauri-apps/plugin-os";

export type HostPlatform = "windows" | "macos" | "linux";

const PLATFORM_NAMES: Record<HostPlatform, string> = { windows: "Windows", macos: "macOS", linux: "Linux" };

/** The desktop OS. Falls back to Windows outside Tauri (Vite alone, tests). */
export function hostPlatform(): HostPlatform {
  try {
    const value = platform();
    return value === "macos" || value === "linux" ? value : "windows";
  } catch {
    return "windows";
  }
}

export function hostPlatformName(): string {
  return PLATFORM_NAMES[hostPlatform()];
}

/** Label of the primary shortcut modifier. */
export function modKey(): string {
  return hostPlatform() === "macos" ? "⌘" : "Ctrl";
}
