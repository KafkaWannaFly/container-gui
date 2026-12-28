import { useMutation, useQueryClient } from "@tanstack/react-query";
import { App } from "antd";
import { type Dispatch, type Key, type SetStateAction, useState } from "react";
import { DeleteOutlined } from "../../../components/icons";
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
}

export function useImageListActions({
  leaves,
  unused,
  selectedRows,
  usageByImage,
  setSelected,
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

  usePageCommands([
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
  ]);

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

  return {
    pending,
    pruning: pruneMutation.isPending,
    removeRef,
    deleteSelected,
    runPrune,
  };
}
