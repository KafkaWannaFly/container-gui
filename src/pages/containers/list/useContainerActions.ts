import { useMutation, useQueryClient } from "@tanstack/react-query";
import { App } from "antd";
import type React from "react";
import { useMemo, useState } from "react";
import { queryKeys } from "../../../lib/queryClient";
import { containerAction } from "../../../services/tauriApi";
import type { ContainerSummary } from "../../../types/docker";
import { actionApplies, type ActionKind, type ContainerRow, groupEligibleIds } from "./model";

export function useContainerActions(data: ContainerSummary[] | undefined) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<React.Key[]>([]);
  const [pending, setPending] = useState<Record<string, ActionKind>>({});

  const actionMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: ActionKind }) => containerAction(id, action),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.containersPrefix() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.system() });
    },
    onError: (err: Error) => message.error(err.message),
  });

  const clearPending = (id: string) =>
    setPending((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });

  const runAction = (id: string, action: ActionKind) => {
    setPending((prev) => ({ ...prev, [id]: action }));
    void actionMutation
      .mutateAsync({ id, action })
      .catch(() => undefined)
      .finally(() => clearPending(id));
  };

  // antd tree selection (checkStrictly: false) keeps the group key selected
  // alongside its children; only real container ids may reach the API.
  const containerIds = useMemo(() => new Set((data ?? []).map((c) => c.id)), [data]);
  const selectedIds = useMemo(
    () => selected.map(String).filter((id) => containerIds.has(id)),
    [selected, containerIds],
  );
  const stateById = useMemo(() => new Map((data ?? []).map((c) => [c.id, c.state])), [data]);
  // Batch skips containers the action can't apply to rather than erroring.
  const eligibleIds = (action: ActionKind) =>
    selectedIds.filter((id) => {
      const containerState = stateById.get(id);
      return containerState != null && actionApplies(action, containerState);
    });

  const runBatch = (action: ActionKind) => {
    const ids = eligibleIds(action);
    for (const id of ids) runAction(id, action);
    // Remove drops the rows; other actions keep the selection for follow-ups.
    if (action === "remove") setSelected([]);
  };

  // Same idea as eligibleIds/runBatch, scoped to one compose group's children
  // so the group row can offer bulk actions without a page-wide selection.
  const runGroupBatch = (children: ContainerRow[], action: ActionKind) => {
    const ids = groupEligibleIds(children, action);
    for (const id of ids) runAction(id, action);
    if (action === "remove") setSelected((prev) => prev.filter((key) => !ids.includes(String(key))));
  };

  return {
    selected,
    setSelected,
    selectedIds,
    pending,
    eligibleIds,
    runAction,
    runBatch,
    runGroupBatch,
  };
}
