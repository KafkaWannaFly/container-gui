import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { queryClient, queryKeys } from "../lib/queryClient";
import type { KubeCluster, KubeLifecycleEvent, KubeLifecycleRequest, KubeStatus } from "../types/kubernetes";

type LifecycleHandlers = {
  req: KubeLifecycleRequest;
  onEvent: (event: KubeLifecycleEvent) => void;
  onError: (err: Error) => void;
  dispose: ReturnType<typeof vi.fn<() => void>>;
};

const { kubeLifecycleMock, calls } = vi.hoisted(() => {
  const recorded: LifecycleHandlers[] = [];
  const mock = vi.fn<
    (
      req: KubeLifecycleRequest,
      onEvent: (event: KubeLifecycleEvent) => void,
      onError?: (err: Error) => void,
    ) => () => void
  >((req, onEvent, onError) => {
    const dispose = vi.fn<() => void>();
    recorded.push({
      req,
      onEvent,
      onError: onError ?? (() => {}),
      dispose,
    });
    return dispose;
  });
  return { kubeLifecycleMock: mock, calls: recorded };
});

vi.mock("../services/tauriApi", () => ({
  kubeLifecycle: kubeLifecycleMock,
}));

import { useClusterLifecycleStore } from "./clusterLifecycleStore";

const winCluster: KubeCluster = {
  id: "win:minikube",
  name: "minikube",
  endpoint: "https://127.0.0.1:8443",
  source: "windows",
  distro: null,
  provider: "minikube",
  profile: "minikube-profile",
};

const wslCluster: KubeCluster = {
  id: "wsl:Ubuntu:k8s",
  name: "k8s",
  endpoint: "https://127.0.0.1:6443",
  source: "wsl",
  distro: "Ubuntu",
  provider: "minikube",
  profile: null,
};

describe("clusterLifecycleStore", () => {
  beforeEach(() => {
    // Clean up any in-flight module-level disposer before resetting state.
    if (useClusterLifecycleStore.getState().pending) {
      useClusterLifecycleStore.getState().cancel();
    }
    useClusterLifecycleStore.setState({ pending: null, notice: null });
    calls.length = 0;
    kubeLifecycleMock.mockClear();
    queryClient.clear();
  });

  afterEach(() => {
    if (useClusterLifecycleStore.getState().pending) {
      useClusterLifecycleStore.getState().cancel();
    }
    vi.restoreAllMocks();
  });

  it("starts a cluster, ignores line events, and completes with success notice and invalidations", () => {
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
    const setDataSpy = vi.spyOn(queryClient, "setQueryData");

    useClusterLifecycleStore.getState().run(winCluster, "start");

    expect(useClusterLifecycleStore.getState().pending).toEqual({
      id: winCluster.id,
      name: winCluster.name,
      action: "start",
      distro: null,
    });
    expect(kubeLifecycleMock).toHaveBeenCalledTimes(1);
    const active = calls[0];
    expect(active?.req).toEqual({ action: "start", profile: "minikube-profile", distro: null });

    // Line events keep pending active
    active?.onEvent({ kind: "line", stream: "stdout", text: "Starting..." });
    expect(useClusterLifecycleStore.getState().pending).not.toBeNull();
    expect(invalidateSpy).not.toHaveBeenCalled();

    active?.onEvent({ kind: "end", error: null });

    expect(useClusterLifecycleStore.getState().pending).toBeNull();
    expect(useClusterLifecycleStore.getState().notice).toMatchObject({
      kind: "success",
      text: 'Cluster "minikube" started',
    });
    expect(setDataSpy).not.toHaveBeenCalled();
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: [queryKeys.kubeClusters()[0]] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: [queryKeys.kubeProbe("")[0]] });
  });

  it("falls back to cluster.name when profile is null and updates kubeProbe cache on stop", () => {
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
    queryClient.setQueryData<KubeStatus>(queryKeys.kubeProbe(wslCluster.id), {
      endpoint: "https://10.0.0.9:6443",
      state: "connected",
      version: "v1.31.0",
      message: null,
    });

    useClusterLifecycleStore.getState().run(wslCluster, "stop");
    const active = calls[0];
    expect(active?.req).toEqual({ action: "stop", profile: "k8s", distro: "Ubuntu" });

    active?.onEvent({ kind: "end", error: null });

    expect(useClusterLifecycleStore.getState().pending).toBeNull();
    expect(useClusterLifecycleStore.getState().notice).toMatchObject({
      kind: "success",
      text: 'Cluster "k8s" stopped',
    });
    expect(queryClient.getQueryData<KubeStatus>(queryKeys.kubeProbe(wslCluster.id))).toEqual({
      endpoint: "https://10.0.0.9:6443",
      state: "unreachable",
      version: null,
      message: "Stopped",
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: [queryKeys.kubeClusters()[0]] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: [queryKeys.kubeProbe("")[0]] });
  });

  it("handles end errors and stream errors without marking probe as stopped", () => {
    const setDataSpy = vi.spyOn(queryClient, "setQueryData");

    useClusterLifecycleStore.getState().run(winCluster, "stop");
    calls[0]?.onEvent({ kind: "end", error: "minikube exited 1" });

    expect(useClusterLifecycleStore.getState().pending).toBeNull();
    expect(useClusterLifecycleStore.getState().notice).toMatchObject({
      kind: "error",
      text: "minikube exited 1",
    });
    expect(setDataSpy).not.toHaveBeenCalled();

    useClusterLifecycleStore.getState().run(winCluster, "start");
    calls[1]?.onError(new Error("IPC channel closed"));

    expect(useClusterLifecycleStore.getState().pending).toBeNull();
    expect(useClusterLifecycleStore.getState().notice).toMatchObject({
      kind: "error",
      text: "IPC channel closed",
    });
  });

  it("rejects concurrent runs with a warning notice and monotonic seq", () => {
    useClusterLifecycleStore.getState().run(winCluster, "start");
    useClusterLifecycleStore.getState().run(wslCluster, "stop");

    expect(kubeLifecycleMock).toHaveBeenCalledTimes(1);
    const firstWarning = useClusterLifecycleStore.getState().notice;
    expect(firstWarning).toMatchObject({
      kind: "warning",
      text: "A cluster start/stop is already in progress",
    });

    useClusterLifecycleStore.getState().run(wslCluster, "start");
    const secondWarning = useClusterLifecycleStore.getState().notice;
    expect(secondWarning?.seq).toBeGreaterThan(firstWarning?.seq ?? 0);
  });

  it("cancels in-flight actions with platform-specific notices and ignores cancel when idle", () => {
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    // Idle cancel is a no-op
    useClusterLifecycleStore.getState().cancel();
    expect(useClusterLifecycleStore.getState().notice).toBeNull();
    expect(invalidateSpy).not.toHaveBeenCalled();

    // Windows cancel
    useClusterLifecycleStore.getState().run(winCluster, "start");
    useClusterLifecycleStore.getState().cancel();
    expect(calls[0]?.dispose).toHaveBeenCalledTimes(1);
    expect(useClusterLifecycleStore.getState().pending).toBeNull();
    expect(useClusterLifecycleStore.getState().notice).toMatchObject({
      kind: "warning",
      text: "Cluster action cancelled",
    });

    // WSL cancel
    useClusterLifecycleStore.getState().run(wslCluster, "start");
    useClusterLifecycleStore.getState().cancel();
    expect(calls[1]?.dispose).toHaveBeenCalledTimes(1);
    expect(useClusterLifecycleStore.getState().notice).toMatchObject({
      kind: "warning",
      text: "Cluster action cancelled — minikube may keep running inside the distro",
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: [queryKeys.kubeClusters()[0]] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: [queryKeys.kubeProbe("")[0]] });
  });

  it("completes a pending start early via markStarted only when id and action match", () => {
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    // No pending action -> no-op
    useClusterLifecycleStore.getState().markStarted(winCluster.id);
    expect(useClusterLifecycleStore.getState().notice).toBeNull();

    // Pending stop -> no-op
    useClusterLifecycleStore.getState().run(winCluster, "stop");
    useClusterLifecycleStore.getState().markStarted(winCluster.id);
    expect(useClusterLifecycleStore.getState().pending?.action).toBe("stop");
    calls[0]?.onEvent({ kind: "end", error: null });
    invalidateSpy.mockClear();

    // Pending start with mismatched id -> no-op
    useClusterLifecycleStore.getState().run(winCluster, "start");
    useClusterLifecycleStore.getState().markStarted("other-cluster");
    expect(useClusterLifecycleStore.getState().pending?.id).toBe(winCluster.id);

    // Matching id -> disposes stream, clears pending, sets success notice, invalidates kubeClusters only
    useClusterLifecycleStore.getState().markStarted(winCluster.id);
    expect(calls[1]?.dispose).toHaveBeenCalledTimes(1);
    expect(useClusterLifecycleStore.getState().pending).toBeNull();
    expect(useClusterLifecycleStore.getState().notice).toMatchObject({
      kind: "success",
      text: 'Cluster "minikube" started',
    });
    expect(invalidateSpy).toHaveBeenCalledTimes(1);
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: [queryKeys.kubeClusters()[0]] });
  });
});
