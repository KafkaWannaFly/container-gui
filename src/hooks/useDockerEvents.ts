import { useQueryClient } from "@tanstack/react-query";
import { listen } from "@tauri-apps/api/event";
import { useDebounceFn, useLatest } from "ahooks";
import { App } from "antd";
import { useEffect, useRef, useState } from "react";
import type { z } from "zod";
import { queryKeys } from "../lib/queryClient";
import { DockerEventSchema, DockerStatusSchema } from "../types/docker";
import { KubeChangedSchema } from "../types/kubernetes";

/**
 * Subscribe to a Tauri event for the lifetime of the component. Payloads that
 * fail `schema` are dropped. The handler is read through a ref, so changing it
 * never re-subscribes.
 */
export function useTauriEvent<T>(name: string, schema: z.ZodType<T>, handler: (payload: T) => void) {
  const latest = useLatest(handler);
  useEffect(() => {
    // Closure state, not refs: StrictMode mounts this effect twice in dev and
    // a shared `disposed` ref would make the second run unlisten itself.
    let disposed = false;
    let unlisten: (() => void) | undefined;
    listen<unknown>(name, (event) => {
      const parsed = schema.safeParse(event.payload);
      if (parsed.success) latest.current(parsed.data);
    })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [name, schema, latest]);
}

/**
 * Bridges the backend Docker event stream into React Query cache
 * invalidation, and surfaces connection state changes as notifications.
 * `quiet` suppresses the standby notifications (e.g. on the Preferences page).
 */
export function useDockerEvents(quiet = false) {
  const queryClient = useQueryClient();
  const { notification } = App.useApp();
  // `undefined` = nothing notified yet; `null` = notified for a status without a message.
  const lastStandby = useRef<string | null | undefined>(undefined);
  const pendingResources = useRef<Set<string>>(new Set());
  const pendingInspects = useRef<Set<string>>(new Set());

  const { run: flushInvalidations } = useDebounceFn(
    () => {
      const resources = pendingResources.current;
      const inspects = pendingInspects.current;
      pendingResources.current = new Set();
      pendingInspects.current = new Set();

      if (resources.has("container")) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.containersPrefix() });
        void queryClient.invalidateQueries({ queryKey: queryKeys.volumes() });
        void queryClient.invalidateQueries({ queryKey: queryKeys.system() });
      } else if (resources.has("volume")) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.volumes() });
      }
      if (resources.has("image")) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.images() });
      }
      for (const actorId of inspects) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.containerInspect(actorId) });
      }
    },
    { wait: 150, maxWait: 500 },
  );

  useTauriEvent("docker://event", DockerEventSchema, (event) => {
    switch (event.resourceType) {
      case "container":
        pendingResources.current.add("container");
        if (event.actorId) pendingInspects.current.add(event.actorId);
        flushInvalidations();
        break;
      case "volume":
        pendingResources.current.add("volume");
        flushInvalidations();
        break;
      case "image":
        pendingResources.current.add("image");
        flushInvalidations();
        break;
    }
  });

  // The backend mirrors the picked cluster with watches and signals changes
  // (already debounced); the snapshot itself is served from that mirror.
  useTauriEvent("kubernetes://changed", KubeChangedSchema, (changed) => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.kubeSnapshot().slice(0, 1) });
    const resources = changed.resources;
    void queryClient.invalidateQueries({
      queryKey: queryKeys.kubeObjectDetailPrefix(),
      predicate: (query) => {
        if (resources.length === 0) return true;
        const [, , kind, namespace] = query.queryKey;
        return resources.some(
          (resource) =>
            resource.kind.toLowerCase() === (typeof kind === "string" ? kind.toLowerCase() : "") &&
            (resource.namespace || null) === (namespace ?? null),
        );
      },
    });
  });

  useTauriEvent("docker://status", DockerStatusSchema, (status) => {
    queryClient.setQueryData(queryKeys.status(), status);
    if (status.state === "standby" || status.state === "error") {
      const message = status.message ?? null;
      if (!quiet && lastStandby.current !== message) {
        lastStandby.current = message;
        notification.error({
          title: "Docker engine unreachable",
          description: status.message ?? "Retrying in the background…",
          placement: "bottomRight",
        });
      }
    } else if (status.state === "connected") {
      lastStandby.current = undefined;
    }
  });
}

/** Increments each time the backend reports a (re)connection to the engine. */
export function useReconnectSignal(): number {
  const [signal, setSignal] = useState(0);
  useTauriEvent("docker://status", DockerStatusSchema, (status) => {
    if (status.state === "connected") setSignal((n) => n + 1);
  });
  return signal;
}
