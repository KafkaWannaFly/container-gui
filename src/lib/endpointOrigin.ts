// Plain kernel names `docker info` reports when it has no vendor string; not
// useful as an origin label ("Alpine Linux", "Docker Desktop" are).
const GENERIC_OS_NAMES = new Set(["linux", "windows"]);

/// Human-readable origin of a connection string (e.g. "Docker Desktop",
/// "Podman", "Alpine Linux"), shown instead of raw context names like
/// "default" or the synthetic "Installed". When the engine behind this host
/// has been probed, its reported OS (from `docker info`) wins.
export function endpointOrigin(host: string, engineOs?: string | null): string {
  if (engineOs && !GENERIC_OS_NAMES.has(engineOs.trim().toLowerCase())) {
    return engineOs.trim();
  }
  const h = host.trim().toLowerCase();
  if (h.includes("podman")) return "Podman";
  if (h.includes("wsl")) return "WSL engine";
  if (h.startsWith("npipe:") || h.includes("pipe/")) {
    return h.includes("docker_engine") ? "Docker Desktop" : "Named pipe";
  }
  if (h.startsWith("tcp://") || h.startsWith("http://") || h.startsWith("https://")) {
    const authority =
      h
        .replace(/^[a-z]+:\/\//, "")
        .split("@")
        .pop() ?? "";
    const hostname = authority.split(":")[0]?.split("/")[0] ?? "";
    return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "0.0.0.0"
      ? "Local TCP"
      : "Remote TCP";
  }
  if (h.startsWith("ssh://")) return "SSH tunnel";
  if (h.startsWith("unix:") || h.startsWith("/")) return "Local socket";
  return "Custom";
}
