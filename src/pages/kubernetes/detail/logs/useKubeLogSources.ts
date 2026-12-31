import { useMemo, useState } from "react";
import type { KubeObjectDetail } from "../../../../types/kubernetes";
import { stateColor } from "../../model";
import { buildLogSources, extractRawTargets, isUnscheduledPendingPod, sourceKeyOf } from "./kubeLogModel";

export function useKubeLogSources(detail: KubeObjectDetail, initialContainer: string | null | undefined) {
  const isPod = detail.kind === "Pod";

  const unscheduledPending = useMemo(() => isUnscheduledPendingPod(detail), [detail]);

  // Build deterministic target list so periodic detail refetches do not restart the stream.
  const rawTargets = useMemo(
    () => extractRawTargets(detail, unscheduledPending),
    [detail, unscheduledPending],
  );

  const targetsKey = useMemo(
    () => rawTargets.map((t) => sourceKeyOf(t.pod, t.container)).join("\n"),
    [rawTargets],
  );

  const stateByTarget = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of rawTargets) map.set(sourceKeyOf(t.pod, t.container), t.state);
    return map;
  }, [rawTargets]);

  const sources = useMemo(
    () =>
      buildLogSources(targetsKey, isPod, stateByTarget).map((source) => ({
        ...source,
        stateColor: stateColor(source.state),
      })),
    [targetsKey, isPod, stateByTarget],
  );

  const sourceMap = useMemo(() => new Map(sources.map((s) => [s.id, s])), [sources]);

  const currentScope = `${detail.id}:${initialContainer ?? ""}`;
  const [hiddenState, setHiddenState] = useState<{ scope: string; hidden: string[] }>(() => {
    if (isPod && initialContainer && sources.some((s) => s.container === initialContainer)) {
      return {
        scope: currentScope,
        hidden: sources.filter((s) => s.container !== initialContainer).map((s) => s.id),
      };
    }
    return { scope: currentScope, hidden: [] };
  });

  const hiddenSources = useMemo(() => {
    if (hiddenState.scope === currentScope) return hiddenState.hidden;
    if (isPod && initialContainer && sources.some((s) => s.container === initialContainer)) {
      return sources.filter((s) => s.container !== initialContainer).map((s) => s.id);
    }
    return [];
  }, [currentScope, hiddenState, initialContainer, isPod, sources]);

  const setHiddenSources = (next: string[]) => setHiddenState({ scope: currentScope, hidden: next });
  const hiddenSet = useMemo(() => new Set(hiddenSources), [hiddenSources]);
  const shownSources = useMemo(() => sources.filter((src) => !hiddenSet.has(src.id)), [sources, hiddenSet]);

  const soloSource = (id: string) => {
    const others = sources.filter((s) => s.id !== id).map((s) => s.id);
    const alreadySolo = hiddenSources.length === others.length && !hiddenSet.has(id);
    setHiddenSources(alreadySolo ? [] : others);
  };

  return {
    isPod,
    unscheduledPending,
    targetsKey,
    sources,
    sourceMap,
    hiddenSources,
    setHiddenSources,
    hiddenSet,
    shownSources,
    soloSource,
  };
}
