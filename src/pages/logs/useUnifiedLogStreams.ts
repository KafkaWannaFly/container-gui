import { useCallback, useEffect, useRef, useState } from "react";
import { type LogLine, trimLogBuffer } from "../../components/logs";
import { parseLine } from "../../components/logs/logParse";
import { streamContainerLogs, streamKubeLogs } from "../../services/tauriApi";
import { compareLogLines, DROP_CHUNK, MAX_LINES, type StreamSubscription } from "./model";

interface KubeStreamConn {
  endpoint: string;
  context: string | null;
  distro: string | null;
}

interface StreamStore {
  lines: LogLine[];
  frame: number;
  dirty: boolean;
  sortDirty: boolean;
}

/**
 * Streams every subscribed target concurrently without tearing down unrelated
 * streams when one target is toggled. Docker targets each get a channel; K8s
 * targets are grouped into one `streamKubeLogs` call per namespace. The merged
 * buffer is ordered by event timestamp, not arrival sequence.
 */
export function useUnifiedLogStreams({
  subscriptions,
  kube,
}: {
  subscriptions: StreamSubscription[];
  kube: KubeStreamConn | null;
}) {
  const [snapshot, setSnapshot] = useState<{ lines: LogLine[]; warnings: string[] }>({
    lines: [],
    warnings: [],
  });

  const activeRef = useRef(new Map<string, () => void>());
  const warningsRef = useRef(new Map<string, string[]>());
  const storeRef = useRef<StreamStore>({ lines: [], frame: 0, dirty: false, sortDirty: false });
  const seqRef = useRef(0);

  const flush = useCallback(() => {
    const store = storeRef.current;
    store.frame = 0;
    if (!store.dirty) return;
    store.dirty = false;
    if (store.sortDirty) {
      store.sortDirty = false;
      store.lines.sort(compareLogLines);
      trimLogBuffer(store.lines, MAX_LINES, DROP_CHUNK);
    }
    setSnapshot({
      lines: store.lines.slice(),
      warnings: [...warningsRef.current.values()].flat().slice(0, 20),
    });
  }, []);

  const scheduleFlush = useCallback(() => {
    const store = storeRef.current;
    if (!store.frame && !document.hidden) store.frame = requestAnimationFrame(flush);
  }, [flush]);

  const addWarning = useCallback(
    (subKey: string, message: string) => {
      if (!activeRef.current.has(subKey)) return;
      const list = warningsRef.current.get(subKey) ?? [];
      if (list.includes(message) || list.length >= 20) return;
      warningsRef.current.set(subKey, [...list, message]);
      storeRef.current.dirty = true;
      scheduleFlush();
    },
    [scheduleFlush],
  );

  // Lifecycle cleanup runs on unmount (and StrictMode remount), disposing every open channel.
  useEffect(() => {
    const store = storeRef.current;
    const active = activeRef.current;
    const warnings = warningsRef.current;
    const onVisibility = () => {
      if (document.hidden || !store.dirty) return;
      if (store.frame) cancelAnimationFrame(store.frame);
      flush();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      if (store.frame) cancelAnimationFrame(store.frame);
      store.frame = 0;
      for (const dispose of active.values()) dispose();
      active.clear();
      store.lines = [];
      warnings.clear();
    };
  }, [flush]);

  useEffect(() => {
    const desired = subscriptions;
    const store = storeRef.current;
    const desiredKeys = new Set(desired.map((s) => s.key));

    // Close streams no longer wanted; keep all others untouched.
    const staleKeys = [...activeRef.current.keys()].filter((key) => !desiredKeys.has(key));
    for (const key of staleKeys) {
      activeRef.current.get(key)?.();
      activeRef.current.delete(key);
      warningsRef.current.delete(key);
      store.dirty = true;
    }

    // Prune buffered lines belonging to sources that are no longer subscribed.
    const validSourceIds = new Set<string>();
    for (const sub of desired) for (const id of sub.sourceIds) validSourceIds.add(id);
    if (store.lines.some((line) => !validSourceIds.has(line.sourceId))) {
      store.lines = store.lines.filter((line) => validSourceIds.has(line.sourceId));
      store.dirty = true;
    }

    // Open newly wanted subscriptions.
    for (const sub of desired) {
      if (activeRef.current.has(sub.key)) continue;
      const key = sub.key;
      activeRef.current.set(key, () => {});

      if (sub.kind === "docker") {
        const dispose = streamContainerLogs(
          sub.containerId,
          { tail: sub.tailLines, follow: true },
          {
            onLines: (batch) => {
              if (!activeRef.current.has(key)) return;
              for (const line of batch) {
                storeRef.current.lines.push({
                  ...parseLine(line, seqRef.current++, { deferJson: true }),
                  sourceId: sub.sourceIds[0] ?? "",
                });
              }
              storeRef.current.sortDirty = true;
              storeRef.current.dirty = true;
              scheduleFlush();
            },
            onEnd: (error) => {
              if (error) addWarning(key, `${sub.origin}: ${error}`);
            },
          },
        );
        if (activeRef.current.has(key)) activeRef.current.set(key, dispose);
        else dispose();
      } else if (kube) {
        const kubeConn = kube;
        const sourceByTarget = new Map<string, string>();
        sub.targets.forEach((t, index) => {
          const sid = sub.sourceIds[index];
          if (sid) sourceByTarget.set(`${t.pod}\0${t.container}`, sid);
        });
        const dispose = streamKubeLogs(
          {
            endpoint: kubeConn.endpoint,
            context: kubeConn.context,
            distro: kubeConn.distro,
            namespace: sub.namespace,
            targets: sub.targets,
            follow: true,
            previous: false,
            tailLines: sub.tailLines,
          },
          (event) => {
            if (!activeRef.current.has(key)) return;
            if (event.kind === "lines") {
              for (const line of event.lines) {
                const sourceId = sourceByTarget.get(`${line.pod}\0${line.container}`);
                if (!sourceId) continue;
                storeRef.current.lines.push({
                  ...parseLine(
                    { ts: line.timestamp ?? new Date().toISOString(), stream: "stdout", text: line.text },
                    seqRef.current++,
                    { deferJson: true },
                  ),
                  sourceId,
                });
              }
              storeRef.current.sortDirty = true;
              storeRef.current.dirty = true;
              scheduleFlush();
            } else if (event.kind === "error") {
              addWarning(key, event.error);
            } else if (event.error) {
              addWarning(key, event.error);
            }
          },
          (err) => addWarning(key, `${sub.origin}: ${err.message}`),
        );
        if (activeRef.current.has(sub.key)) activeRef.current.set(key, dispose);
        else dispose();
      } else {
        activeRef.current.delete(sub.key);
      }
    }

    if (store.dirty) scheduleFlush();
  }, [subscriptions, kube, scheduleFlush, addWarning]);

  return snapshot;
}
