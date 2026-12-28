import { describe, expect, it } from "vitest";
import { endpointOrigin } from "./endpointOrigin";

describe("endpointOrigin", () => {
  it("prefers a non-generic engineOs and trims whitespace", () => {
    expect(endpointOrigin("npipe:////./pipe/docker_engine", "  Alpine Linux  ")).toBe("Alpine Linux");
    expect(endpointOrigin("unix:///var/run/docker.sock", "Docker Desktop")).toBe("Docker Desktop");
  });

  it("falls back to host heuristics when engineOs is absent or generic", () => {
    expect(endpointOrigin("npipe:////./pipe/docker_engine", "linux")).toBe("Docker Desktop");
    expect(endpointOrigin("npipe:////./pipe/docker_engine", "  WINDOWS ")).toBe("Docker Desktop");
    expect(endpointOrigin("npipe:////./pipe/docker_engine", "")).toBe("Docker Desktop");
    expect(endpointOrigin("npipe:////./pipe/docker_engine", null)).toBe("Docker Desktop");
  });

  it("identifies Podman and WSL hosts ahead of transport schemes", () => {
    expect(endpointOrigin("npipe:////./pipe/podman-machine-default")).toBe("Podman");
    expect(endpointOrigin("unix:///run/podman/podman.sock")).toBe("Podman");
    expect(endpointOrigin("npipe:////./pipe/wsl-docker")).toBe("WSL engine");
    expect(endpointOrigin("tcp://wsl.local:2375")).toBe("WSL engine");
  });

  it("distinguishes Docker Desktop named pipe from other named pipes", () => {
    expect(endpointOrigin("npipe:////./pipe/docker_engine")).toBe("Docker Desktop");
    expect(endpointOrigin("npipe:////./pipe/custom_engine")).toBe("Named pipe");
    expect(endpointOrigin("//./pipe/other")).toBe("Named pipe");
  });

  it("classifies local vs remote TCP/HTTP/HTTPS endpoints including credentials and paths", () => {
    expect(endpointOrigin("tcp://localhost:2375")).toBe("Local TCP");
    expect(endpointOrigin("http://127.0.0.1:2375")).toBe("Local TCP");
    expect(endpointOrigin("https://0.0.0.0:2376/v1.45")).toBe("Local TCP");
    expect(endpointOrigin("tcp://admin:secret@localhost:2375")).toBe("Local TCP");
    expect(endpointOrigin("tcp://10.0.0.42:2375")).toBe("Remote TCP");
    expect(endpointOrigin("https://docker.example.com:2376")).toBe("Remote TCP");
  });

  it("classifies SSH, Unix sockets, and unknown custom endpoints", () => {
    expect(endpointOrigin("ssh://root@192.168.1.10")).toBe("SSH tunnel");
    expect(endpointOrigin("unix:///var/run/docker.sock")).toBe("Local socket");
    expect(endpointOrigin("/var/run/docker.sock")).toBe("Local socket");
    expect(endpointOrigin("fd://")).toBe("Custom");
    expect(endpointOrigin("   ")).toBe("Custom");
  });
});
