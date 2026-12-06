import { create } from "zustand";
import { queryClient, queryKeys } from "../lib/queryClient";
import { kubeLifecycle } from "../services/tauriApi";
import type { KubeCluster, KubeLifecycleAction } from "../types/kubernetes";

export interface ClusterLifecyclePending {
  id: string;
  name: string;
  action: KubeLifecycleAction;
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
    set({ pending: { id: cluster.id, name: cluster.name, action } });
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
      void queryClient.invalidateQueries({ queryKey: queryKeys.kubeClusters() });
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
    if (!get().pending) return;
    dispose?.();
    dispose = null;
    set({
      pending: null,
      notice: { kind: "warning", text: "Cluster action cancelled", seq: ++seq },
    });
    void queryClient.invalidateQueries({ queryKey: queryKeys.kubeClusters() });
    void queryClient.invalidateQueries({ queryKey: [queryKeys.kubeProbe("")[0]] });
  },
}));
