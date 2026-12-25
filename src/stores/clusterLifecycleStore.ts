import { create } from "zustand";
import { queryClient, queryKeys } from "../lib/queryClient";
import { kubeLifecycle } from "../services/tauriApi";
import type { KubeCluster, KubeLifecycleAction, KubeStatus } from "../types/kubernetes";

export interface ClusterLifecyclePending {
  id: string;
  name: string;
  action: KubeLifecycleAction;
  /** WSL distro the action runs in; null on the Windows side. */
  distro: string | null;
}

export interface ClusterLifecycleNotice {
  kind: "success" | "error" | "warning";
  text: string;
  seq: number;
}

interface ClusterLifecycleState {
  /** The cluster whose start/stop is in flight; dots show a spinner for it. */
  pending: ClusterLifecyclePending | null;
  /** One-shot toast payload, consumed by ClusterLifecycleNotifier. */
  notice: ClusterLifecycleNotice | null;
  run: (cluster: KubeCluster, action: KubeLifecycleAction) => void;
  cancel: () => void;
  /** A probe saw the cluster serving while its start is still in flight. */
  markStarted: (id: string) => void;
}

// The stream outlives the component that started it — navigating away must
// not cancel a start — so its disposer lives at module scope, not in a hook.
let dispose: (() => void) | null = null;
let seq = 0;

export const useClusterLifecycleStore = create<ClusterLifecycleState>()((set, get) => ({
  pending: null,
  notice: null,
  run: (cluster, action) => {
    if (get().pending) {
      set({
        notice: { kind: "warning", text: "A cluster start/stop is already in progress", seq: ++seq },
      });
      return;
    }
    set({ pending: { id: cluster.id, name: cluster.name, action, distro: cluster.distro } });
    const finish = (error: string | null) => {
      dispose = null;
      set({
        pending: null,
        notice: error
          ? { kind: "error", text: error, seq: ++seq }
          : {
              kind: "success",
              text: `Cluster "${cluster.name}" ${action === "start" ? "started" : "stopped"}`,
              seq: ++seq,
            },
      });
      if (!error && action === "stop") {
        // minikube stop wipes the kubeconfig endpoint, which disables the
        // probe; without this its last "connected" result would linger.
        queryClient.setQueryData<KubeStatus>(queryKeys.kubeProbe(cluster.id), (prev) => ({
          endpoint: prev?.endpoint ?? cluster.endpoint,
          state: "unreachable",
          version: null,
          message: "Stopped",
        }));
      }
      void queryClient.invalidateQueries({ queryKey: [queryKeys.kubeClusters()[0]] });
      void queryClient.invalidateQueries({ queryKey: [queryKeys.kubeProbe("")[0]] });
    };
    dispose = kubeLifecycle(
      { action, profile: cluster.profile ?? cluster.name, distro: cluster.distro },
      (event) => {
        if (event.kind === "end") finish(event.error);
      },
      (err) => finish(err.message),
    );
  },
  cancel: () => {
    const pending = get().pending;
    if (!pending) return;
    dispose?.();
    dispose = null;
    set({
      pending: null,
      notice: {
        kind: "warning",
        // Cancelling kills the wsl.exe wrapper; a minikube already running
        // inside the distro keeps going (same caveat as the engine installer).
        text: pending.distro
          ? "Cluster action cancelled — minikube may keep running inside the distro"
          : "Cluster action cancelled",
        seq: ++seq,
      },
    });
    void queryClient.invalidateQueries({ queryKey: [queryKeys.kubeClusters()[0]] });
    void queryClient.invalidateQueries({ queryKey: [queryKeys.kubeProbe("")[0]] });
  },
  markStarted: (id) => {
    const pending = get().pending;
    if (!pending || pending.action !== "start" || pending.id !== id) return;
    // `minikube start` can keep retrying its own readiness checks long after
    // the API server answers (and only exits on its multi-minute timeout), so
    // a live probe is the authoritative "started" signal.
    dispose?.();
    dispose = null;
    set({
      pending: null,
      notice: { kind: "success", text: `Cluster "${pending.name}" started`, seq: ++seq },
    });
    void queryClient.invalidateQueries({ queryKey: [queryKeys.kubeClusters()[0]] });
  },
}));
