import { useMutation, useQueryClient } from "@tanstack/react-query";
import { App } from "antd";
import { type Dispatch, type Key, type SetStateAction, useState } from "react";
import {
  ClearOutlined,
  CloudDownloadOutlined,
  DeleteOutlined,
  ExpandAltOutlined,
  ShrinkOutlined,
} from "../../../components/icons";
import { usePageCommands } from "../../../hooks/usePageCommands";
import { queryKeys } from "../../../lib/queryClient";
import { pruneImages, removeImage } from "../../../services/tauriApi";
import type { ImageItem, PruneImagesResult } from "../../../types/docker";
import type { ImageUsage, Row } from "./imageListUtils";

interface UseImageListActionsParams {
  leaves: Row[];
  unused: ImageItem[];
  selectedRows: Row[];
  usageByImage: Map<string, ImageUsage>;
  setSelected: Dispatch<SetStateAction<Key[]>>;
  onPullOpen: () => void;
  allExpanded: boolean;
  hasGroups: boolean;
  onToggleAll: () => void;
}

export function useImageListActions({
  leaves,
  unused,
  selectedRows,
  usageByImage,
  setSelected,
  onPullOpen,
  allExpanded,
  hasGroups,
  onToggleAll,
}: UseImageListActionsParams) {
  const { modal, message } = App.useApp();
  const queryClient = useQueryClient();
  const [pending, setPending] = useState<Set<string>>(new Set());

  const removeMutation = useMutation({
    mutationFn: ({ id, force }: { id: string; force: boolean }) => removeImage(id, force),
    onSuccess: async (_, { id }) => {
      // Drop the deleted ref right away so the row doesn't linger until the refetch lands.
      queryClient.setQueryData<ImageItem[]>(queryKeys.images(), (old) =>
        old?.flatMap((image) => {
          if (image.id === id) return [];
          if (!image.repoTags.includes(id)) return [image];
          const repoTags = image.repoTags.filter((t) => t !== id);
          return repoTags.some((t) => t && !t.startsWith("<none>")) ? [{ ...image, repoTags }] : [];
        }),
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.system() });
      await queryClient.invalidateQueries({ queryKey: queryKeys.images() });
    },
    onError: (err: Error) => message.error(err.message),
  });

  const removeRef = (ref: string) => {
    setPending((prev) => new Set(prev).add(ref));
    return removeMutation.mutateAsync({ id: ref, force: true }).finally(() =>
      setPending((prev) => {
        const next = new Set(prev);
        next.delete(ref);
        return next;
      }),
    );
  };

  const pruneMutation = useMutation<PruneImagesResult, Error, Set<string>>({
    mutationFn: () => pruneImages(),
    onSuccess: async (result, ids) => {
      queryClient.setQueryData<ImageItem[]>(queryKeys.images(), (old) =>
        old?.filter((image) => !ids.has(image.id)),
      );
      if (result.errors.length > 0) {
        message.warning(
          `Pruned ${result.removed} image(s); ${result.errors.length} could not be removed: ${result.errors[0]}`,
        );
      } else {
        message.success(`Pruned ${result.removed} image(s)`);
      }
    },
    // A partial failure still removed images: refresh regardless of outcome
    // so rows already deleted don't linger.
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.system() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.images() });
    },
    onError: (err: Error) => message.error(err.message),
  });

  const deleteSelected = () => {
    void Promise.all(selectedRows.map((r) => removeRef(r.ref))).then(
      () => message.success(`Deleted ${selectedRows.length} image(s)`),
      () => undefined,
    );
    setSelected([]);
  };

  const runPrune = () => {
    const unusedRows = leaves.filter((r) => !usageByImage.has(r.id));
    const refs = unusedRows.map((r) => r.ref);
    const keys = new Set(unusedRows.map((r) => r.key));
    const ids = new Set(unused.map((i) => i.id));
    setPending((prev) => new Set([...prev, ...refs]));
    setSelected((prev) => prev.filter((k) => !keys.has(String(k))));
    void pruneMutation
      .mutateAsync(ids)
      .catch(() => undefined)
      .finally(() =>
        setPending((prev) => {
          const next = new Set(prev);
          for (const ref of refs) next.delete(ref);
          return next;
        }),
      );
  };

  usePageCommands([
    {
      id: "images.pull",
      group: "Images",
      label: "Pull image",
      keywords: "pull image download registry",
      icon: <CloudDownloadOutlined />,
      action: onPullOpen,
    },
    {
      id: "images.toggle-groups",
      group: "Images",
      label: allExpanded ? "Collapse all image groups" : "Expand all image groups",
      keywords: "expand collapse groups images tags",
      icon: allExpanded ? <ShrinkOutlined /> : <ExpandAltOutlined />,
      badge: allExpanded ? "expanded" : "collapsed",
      disabled: !hasGroups,
      action: onToggleAll,
    },
    {
      id: "images.delete-selected",
      group: "Selected",
      label: "Delete selected images",
      keywords: "delete remove selected images",
      icon: <DeleteOutlined />,
      danger: true,
      badge: `${selectedRows.length} selected`,
      disabled: !selectedRows.length,
      action: () => {
        modal.confirm({
          title: `Delete ${selectedRows.length} selected image(s)?`,
          centered: true,
          okText: "Delete",
          okType: "danger",
          content: "Selected images will be removed.",
          onOk: deleteSelected,
        });
      },
    },
    {
      id: "images.prune-unused",
      group: "Prune",
      label: "Prune unused images",
      keywords: "prune clean unused dangling images",
      icon: <ClearOutlined />,
      danger: true,
      badge: `${unused.length} unused`,
      disabled: !unused.length || pruneMutation.isPending,
      action: () => {
        modal.confirm({
          title: `Prune ${unused.length} unused image(s)?`,
          centered: true,
          okText: "Prune",
          okType: "danger",
          content: "Images not used by any running or stopped container will be removed.",
          onOk: runPrune,
        });
      },
    },
  ]);

  return {
    pending,
    pruning: pruneMutation.isPending,
    removeRef,
    deleteSelected,
    runPrune,
  };
}
