import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { queryKeys } from "../../../lib/queryClient";
import { imageHistory, inspectImage, listContainers, listImages } from "../../../services/tauriApi";
import { compareTags, findImageContainers, findUsedTags, splitRef } from "./imageDetailUtils";

export function useImageDetail(id: string) {
  const inspect = useQuery({
    queryKey: queryKeys.imageInspect(id),
    queryFn: () => inspectImage(id),
    retry: 1,
  });
  const list = useQuery({ queryKey: queryKeys.images(), queryFn: listImages });
  const allContainers = useQuery({
    queryKey: queryKeys.containers(true),
    queryFn: () => listContainers(true),
  });

  const image = inspect.data;
  const summary = list.data?.find((i) => i.id === id);
  const refs = useMemo(
    () => (summary?.repoTags ?? image?.RepoTags ?? []).filter((t) => t && !t.startsWith("<none>")),
    [summary, image],
  );
  const repo = refs[0] ? splitRef(refs[0]).repo : "<none>";
  const tags = useMemo(() => refs.map((r) => splitRef(r).tag), [refs]);
  const sortedTags = useMemo(() => [...tags].toSorted(compareTags), [tags]);
  const tag = sortedTags.find((t) => t === "latest") ?? sortedTags[0];

  const containers = useMemo(
    () => findImageContainers(allContainers.data ?? [], refs, id, image?.Id),
    [allContainers.data, refs, id, image],
  );
  const usedTags = useMemo(() => findUsedTags(containers, tags, repo), [containers, tags, repo]);

  const historyRef = tag ? `${repo}:${tag}` : id;
  const history = useQuery({
    queryKey: queryKeys.imageHistory(historyRef),
    queryFn: () => imageHistory(historyRef),
    staleTime: Number.POSITIVE_INFINITY,
    enabled: inspect.isSuccess,
  });
  const layerCount = history.data?.length ?? 0;
  const withContent = (history.data ?? []).filter((l) => l.size > 0).length;

  return {
    inspect,
    image,
    repo,
    tags,
    sortedTags,
    tag,
    containers,
    usedTags,
    history,
    layerCount,
    withContent,
  };
}
