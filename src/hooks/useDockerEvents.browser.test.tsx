import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { App } from "antd";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook } from "vitest-browser-react";
import { z } from "zod";
import { queryKeys } from "../lib/queryClient";
import type { DockerStatus } from "../types/docker";
import { useDockerEvents, useReconnectSignal, useTauriEvent } from "./useDockerEvents";

function makeStatus(overrides: Partial<DockerStatus> = {}): DockerStatus {
  return {
    endpoint: "npipe:////./pipe/docker_engine",
    kind: "npipe",
    state: "connected",
    engineVersion: "27.0.0",
    apiVersion: "1.46",
    os: "linux",
    arch: "amd64",
    pingMs: 2,
    message: null,
    ...overrides,
  };
}

function createWrapper(client: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>
        <App>{children}</App>
      </QueryClientProvider>
    );
  };
}

async function flushMicrotasks() {
  await Promise.resolve();
  await Promise.resolve();
}

async function emitImageAndAdvance(index: number) {
  await emit("docker://event", {
    resourceType: "image",
    action: "pull",
    actorId: `img-${index}`,
    time: index,
  });
  await vi.advanceTimersByTimeAsync(100);
}

describe("useDockerEvents", () => {
  let client: QueryClient;
  let notificationError: ReturnType<typeof vi.fn<(config: unknown) => void>>;

  beforeEach(() => {
    client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    notificationError = vi.fn<(config: unknown) => void>();
    vi.spyOn(App, "useApp").mockReturnValue({
      notification: { error: notificationError },
    } as unknown as ReturnType<typeof App.useApp>);
    mockIPC(() => {}, { shouldMockEvents: true });
  });

  afterEach(async () => {
    vi.useRealTimers();
    await cleanup();
    clearMocks();
    vi.restoreAllMocks();
    client.clear();
  });

  describe("docker://event invalidations and debouncing", () => {
    it("invalidates containers, volumes, system, and containerInspect for a container event with actorId", async () => {
      vi.useFakeTimers();
      const invalidateSpy = vi.spyOn(client, "invalidateQueries");
      const { unmount } = await renderHook(() => useDockerEvents(), {
        wrapper: createWrapper(client),
      });
      await flushMicrotasks();

      await emit("docker://event", {
        resourceType: "container",
        action: "start",
        actorId: "ctr-123",
        time: 1_700_000_000,
      });

      // Debounced: not flushed before 150ms
      await vi.advanceTimersByTimeAsync(100);
      expect(invalidateSpy).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(50);
      expect(invalidateSpy).toHaveBeenCalledTimes(4);
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.containersPrefix() });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.volumes() });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.system() });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.containerInspect("ctr-123") });

      await unmount();
    });

    it("omits containerInspect invalidation when a container event has an empty actorId", async () => {
      vi.useFakeTimers();
      const invalidateSpy = vi.spyOn(client, "invalidateQueries");
      const { unmount } = await renderHook(() => useDockerEvents(), {
        wrapper: createWrapper(client),
      });
      await flushMicrotasks();

      await emit("docker://event", {
        resourceType: "container",
        action: "prune",
        actorId: "",
        time: 1_700_000_000,
      });

      await vi.advanceTimersByTimeAsync(150);
      expect(invalidateSpy).toHaveBeenCalledTimes(3);
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.containersPrefix() });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.volumes() });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.system() });

      await unmount();
    });

    it("invalidates only volumes for a volume event", async () => {
      vi.useFakeTimers();
      const invalidateSpy = vi.spyOn(client, "invalidateQueries");
      const { unmount } = await renderHook(() => useDockerEvents(), {
        wrapper: createWrapper(client),
      });
      await flushMicrotasks();

      await emit("docker://event", {
        resourceType: "volume",
        action: "create",
        actorId: "vol-1",
        time: 1_700_000_000,
      });

      await vi.advanceTimersByTimeAsync(150);
      expect(invalidateSpy).toHaveBeenCalledTimes(1);
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.volumes() });

      await unmount();
    });

    it("invalidates only images for an image event", async () => {
      vi.useFakeTimers();
      const invalidateSpy = vi.spyOn(client, "invalidateQueries");
      const { unmount } = await renderHook(() => useDockerEvents(), {
        wrapper: createWrapper(client),
      });
      await flushMicrotasks();

      await emit("docker://event", {
        resourceType: "image",
        action: "pull",
        actorId: "sha256:abc",
        time: 1_700_000_000,
      });

      await vi.advanceTimersByTimeAsync(150);
      expect(invalidateSpy).toHaveBeenCalledTimes(1);
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.images() });

      await unmount();
    });

    it("ignores unknown resourceType and invalid payloads", async () => {
      vi.useFakeTimers();
      const invalidateSpy = vi.spyOn(client, "invalidateQueries");
      const { unmount } = await renderHook(() => useDockerEvents(), {
        wrapper: createWrapper(client),
      });
      await flushMicrotasks();

      await emit("docker://event", {
        resourceType: "network",
        action: "connect",
        actorId: "net-1",
        time: 1_700_000_000,
      });
      await emit("docker://event", { bogus: true });

      await vi.advanceTimersByTimeAsync(500);
      expect(invalidateSpy).not.toHaveBeenCalled();

      await unmount();
    });

    it("batches and deduplicates mixed events within the 150ms debounce window", async () => {
      vi.useFakeTimers();
      const invalidateSpy = vi.spyOn(client, "invalidateQueries");
      const { unmount } = await renderHook(() => useDockerEvents(), {
        wrapper: createWrapper(client),
      });
      await flushMicrotasks();

      await emit("docker://event", {
        resourceType: "container",
        action: "start",
        actorId: "c1",
        time: 1,
      });
      await emit("docker://event", {
        resourceType: "container",
        action: "die",
        actorId: "c1",
        time: 2,
      });
      await emit("docker://event", {
        resourceType: "container",
        action: "create",
        actorId: "c2",
        time: 3,
      });
      await emit("docker://event", {
        resourceType: "volume",
        action: "mount",
        actorId: "v1",
        time: 4,
      });
      await emit("docker://event", {
        resourceType: "image",
        action: "tag",
        actorId: "img1",
        time: 5,
      });

      await vi.advanceTimersByTimeAsync(150);

      // container (containers, volumes, system) + image (images) + c1 + c2 = 6 calls (volumes not duplicated)
      expect(invalidateSpy).toHaveBeenCalledTimes(6);
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.containersPrefix() });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.volumes() });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.system() });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.images() });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.containerInspect("c1") });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.containerInspect("c2") });

      await unmount();
    });

    it("flushes at maxWait (500ms) under continuous event bursts", async () => {
      vi.useFakeTimers();
      const invalidateSpy = vi.spyOn(client, "invalidateQueries");
      const { unmount } = await renderHook(() => useDockerEvents(), {
        wrapper: createWrapper(client),
      });
      await flushMicrotasks();

      // Emit every 100ms so the 150ms trailing debounce keeps resetting
      await emitImageAndAdvance(0);
      await emitImageAndAdvance(1);
      await emitImageAndAdvance(2);
      await emitImageAndAdvance(3);
      await emitImageAndAdvance(4);

      // At 500ms total elapsed, maxWait forces a flush
      expect(invalidateSpy).toHaveBeenCalledTimes(1);
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.images() });

      await unmount();
    });
  });

  describe("kubernetes://changed invalidations", () => {
    it("invalidates kubeSnapshot prefix and matching kubeObjectDetail queries by kind and namespace", async () => {
      const invalidateSpy = vi.spyOn(client, "invalidateQueries");

      const podDefault = queryKeys.kubeObjectDetail("c1", "pod", "default", "web-0", "v1");
      const podOtherNs = queryKeys.kubeObjectDetail("c1", "Pod", "kube-system", "coredns", "v1");
      const deployDefault = queryKeys.kubeObjectDetail("c1", "Deployment", "default", "web", "apps/v1");
      const nodeClusterScoped = queryKeys.kubeObjectDetail("c1", "Node", null, "worker-1", "v1");
      const nonStringKind = ["kube-object-detail", "c1", 123, "default", "weird", "v1"] as const;

      client.setQueryData(podDefault, { ok: 1 });
      client.setQueryData(podOtherNs, { ok: 2 });
      client.setQueryData(deployDefault, { ok: 3 });
      client.setQueryData(nodeClusterScoped, { ok: 4 });
      client.setQueryData(nonStringKind, { ok: 5 });

      const { unmount } = await renderHook(() => useDockerEvents(), {
        wrapper: createWrapper(client),
      });
      await flushMicrotasks();

      await emit("kubernetes://changed", {
        resources: [
          { kind: "Pod", namespace: "default" },
          { kind: "Node", namespace: "" },
        ],
      });

      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["kube-snapshot"] });
      expect(invalidateSpy).toHaveBeenCalledWith(
        expect.objectContaining({ queryKey: queryKeys.kubeObjectDetailPrefix() }),
      );

      expect(client.getQueryState(podDefault)?.isInvalidated).toBe(true);
      expect(client.getQueryState(nodeClusterScoped)?.isInvalidated).toBe(true);
      expect(client.getQueryState(podOtherNs)?.isInvalidated).toBe(false);
      expect(client.getQueryState(deployDefault)?.isInvalidated).toBe(false);
      expect(client.getQueryState(nonStringKind)?.isInvalidated).toBe(false);

      await unmount();
    });

    it("invalidates all kubeObjectDetail queries when changed.resources is empty", async () => {
      const podKey = queryKeys.kubeObjectDetail("c1", "Pod", "default", "web-0", "v1");
      const nodeKey = queryKeys.kubeObjectDetail("c1", "Node", null, "worker-1", "v1");
      client.setQueryData(podKey, { ok: 1 });
      client.setQueryData(nodeKey, { ok: 2 });

      const { unmount } = await renderHook(() => useDockerEvents(), {
        wrapper: createWrapper(client),
      });
      await flushMicrotasks();

      await emit("kubernetes://changed", { resources: [] });

      expect(client.getQueryState(podKey)?.isInvalidated).toBe(true);
      expect(client.getQueryState(nodeKey)?.isInvalidated).toBe(true);

      await unmount();
    });

    it("drops invalid kubernetes://changed payloads", async () => {
      const invalidateSpy = vi.spyOn(client, "invalidateQueries");
      const { unmount } = await renderHook(() => useDockerEvents(), {
        wrapper: createWrapper(client),
      });
      await flushMicrotasks();

      await emit("kubernetes://changed", { resources: "not-an-array" });
      expect(invalidateSpy).not.toHaveBeenCalled();

      await unmount();
    });
  });

  describe("docker://status cache updates and notifications", () => {
    it("updates status cache, deduplicates identical standby/error notices, and resets after reconnect", async () => {
      const { unmount } = await renderHook(() => useDockerEvents(false), {
        wrapper: createWrapper(client),
      });
      await flushMicrotasks();

      const standby1 = makeStatus({ state: "standby", message: "daemon stopped" });
      await emit("docker://status", standby1);
      expect(client.getQueryData(queryKeys.status())).toEqual(standby1);
      expect(notificationError).toHaveBeenCalledTimes(1);
      expect(notificationError).toHaveBeenCalledWith({
        title: "Docker engine unreachable",
        description: "daemon stopped",
        placement: "bottomRight",
      });

      // Duplicate message is suppressed
      await emit("docker://status", makeStatus({ state: "error", message: "daemon stopped" }));
      expect(notificationError).toHaveBeenCalledTimes(1);

      // Different message notifies again
      await emit("docker://status", makeStatus({ state: "error", message: "permission denied" }));
      expect(notificationError).toHaveBeenCalledTimes(2);
      expect(notificationError).toHaveBeenLastCalledWith({
        title: "Docker engine unreachable",
        description: "permission denied",
        placement: "bottomRight",
      });

      // Transition from non-null message to null message uses fallback description
      await emit("docker://status", makeStatus({ state: "standby", message: null }));
      expect(notificationError).toHaveBeenCalledTimes(3);
      expect(notificationError).toHaveBeenLastCalledWith({
        title: "Docker engine unreachable",
        description: "Retrying in the background…",
        placement: "bottomRight",
      });

      // Connecting updates cache without notifying
      const connecting = makeStatus({ state: "connecting", message: "trying" });
      await emit("docker://status", connecting);
      expect(client.getQueryData(queryKeys.status())).toEqual(connecting);
      expect(notificationError).toHaveBeenCalledTimes(3);

      // Connected resets dedup state so the earlier message notifies again on next failure
      await emit("docker://status", makeStatus({ state: "connected", message: null }));
      await emit("docker://status", makeStatus({ state: "standby", message: "daemon stopped" }));
      expect(notificationError).toHaveBeenCalledTimes(4);

      await unmount();
    });

    it("notifies on initial standby status when message is null", async () => {
      const { unmount } = await renderHook(() => useDockerEvents(false), {
        wrapper: createWrapper(client),
      });
      await flushMicrotasks();

      await emit("docker://status", makeStatus({ state: "standby", message: null }));

      expect(notificationError).toHaveBeenCalledTimes(1);
      expect(notificationError).toHaveBeenCalledWith({
        title: "Docker engine unreachable",
        description: "Retrying in the background…",
        placement: "bottomRight",
      });

      await unmount();
    });

    it("suppresses notifications while quiet (preferences route) and resumes when quiet becomes false", async () => {
      const { rerender, unmount } = await renderHook(
        (props?: { quiet: boolean }) => useDockerEvents(props?.quiet ?? false),
        {
          initialProps: { quiet: true },
          wrapper: createWrapper(client),
        },
      );
      await flushMicrotasks();

      const standby = makeStatus({ state: "standby", message: "engine down" });
      await emit("docker://status", standby);
      expect(client.getQueryData(queryKeys.status())).toEqual(standby);
      expect(notificationError).not.toHaveBeenCalled();

      // Leaving /settings (preferences = false) re-enables notifications without re-subscribing
      await rerender({ quiet: false });
      await emit("docker://status", standby);
      expect(notificationError).toHaveBeenCalledTimes(1);
      expect(notificationError).toHaveBeenCalledWith({
        title: "Docker engine unreachable",
        description: "engine down",
        placement: "bottomRight",
      });

      await unmount();
    });

    it("drops invalid docker://status payloads", async () => {
      const setDataSpy = vi.spyOn(client, "setQueryData");
      const { unmount } = await renderHook(() => useDockerEvents(), {
        wrapper: createWrapper(client),
      });
      await flushMicrotasks();

      await emit("docker://status", { state: "unknown-state" });
      expect(setDataSpy).not.toHaveBeenCalled();
      expect(notificationError).not.toHaveBeenCalled();

      await unmount();
    });
  });

  describe("cleanup on unmount", () => {
    it("unlistens all three Tauri events when unmounted", async () => {
      vi.useFakeTimers();
      const invalidateSpy = vi.spyOn(client, "invalidateQueries");
      const setDataSpy = vi.spyOn(client, "setQueryData");

      const { unmount } = await renderHook(() => useDockerEvents(false), {
        wrapper: createWrapper(client),
      });
      await flushMicrotasks();

      await unmount();

      await emit("docker://event", {
        resourceType: "container",
        action: "start",
        actorId: "c1",
        time: 1,
      });
      await emit("kubernetes://changed", { resources: [] });
      await emit("docker://status", makeStatus({ state: "standby", message: "offline" }));
      await vi.advanceTimersByTimeAsync(500);

      expect(invalidateSpy).not.toHaveBeenCalled();
      expect(setDataSpy).not.toHaveBeenCalled();
      expect(notificationError).not.toHaveBeenCalled();
    });
  });
});

describe("useTauriEvent", () => {
  beforeEach(() => {
    mockIPC(() => {}, { shouldMockEvents: true });
  });

  afterEach(async () => {
    await cleanup();
    clearMocks();
  });

  it("uses the latest handler without losing events and drops schema-invalid payloads", async () => {
    const schema = z.object({ count: z.number() });
    const first = vi.fn<(payload: { count: number }) => void>();
    const second = vi.fn<(payload: { count: number }) => void>();

    const { rerender, unmount } = await renderHook(
      (props?: { handler: (p: { count: number }) => void }) =>
        useTauriEvent("test://ping", schema, props?.handler ?? first),
      { initialProps: { handler: first } },
    );
    await flushMicrotasks();

    await emit("test://ping", { count: 1 });
    await emit("test://ping", { count: "nope" });
    expect(first).toHaveBeenCalledTimes(1);
    expect(first).toHaveBeenCalledWith({ count: 1 });

    await rerender({ handler: second });
    await emit("test://ping", { count: 2 });
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledWith({ count: 2 });

    await unmount();
    await emit("test://ping", { count: 3 });
    expect(second).toHaveBeenCalledTimes(1);
  });
});

describe("useReconnectSignal", () => {
  beforeEach(() => {
    mockIPC(() => {}, { shouldMockEvents: true });
  });

  afterEach(async () => {
    await cleanup();
    clearMocks();
  });

  it("increments only on connected status events and stops after unmount", async () => {
    const { result, act, unmount } = await renderHook(() => useReconnectSignal());
    await flushMicrotasks();

    expect(result.current).toBe(0);

    await act(async () => {
      await emit("docker://status", makeStatus({ state: "standby", message: "down" }));
      await emit("docker://status", makeStatus({ state: "connecting" }));
      await emit("docker://status", makeStatus({ state: "error", message: "err" }));
      await emit("docker://status", { invalid: true });
    });
    expect(result.current).toBe(0);

    await act(async () => {
      await emit("docker://status", makeStatus({ state: "connected" }));
    });
    expect(result.current).toBe(1);

    await act(async () => {
      await emit("docker://status", makeStatus({ state: "connected" }));
    });
    expect(result.current).toBe(2);

    await unmount();
    await emit("docker://status", makeStatus({ state: "connected" }));
    expect(result.current).toBe(2);
  });
});
