import { useQuery, useQueryClient } from "@tanstack/react-query";
import { App } from "antd";
import { useCallback, useMemo } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useClusterSwitcher } from "../../../../hooks/useClusterSwitcher";
import { queryKeys } from "../../../../lib/queryClient";
import { getKubeObjectDetail } from "../../../../services/tauriApi";
import { CLUSTER_SCOPE, isClusterScopedKind, kubeDetailPath, normalizeKubeKind } from "../../model";
import { tabsForKind } from "../model";
import type { KubeClusterConn } from "../types";
import { resolveActiveTab } from "./tabNav";

export function useKubeDetailData() {
  const { kind: rawKind = "", namespace: rawNs = "", name: rawName = "" } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { message } = App.useApp();
  const [params, setParams] = useSearchParams();

  const kind = normalizeKubeKind(decodeURIComponent(rawKind));
  const decodedNs = decodeURIComponent(rawNs);
  const namespace = !decodedNs || decodedNs === CLUSTER_SCOPE || isClusterScopedKind(kind) ? null : decodedNs;
  const name = decodeURIComponent(rawName);
  const apiVersionParam = params.get("apiVersion");
  const containerParam = params.get("container");

  const { selected: pickedCluster } = useClusterSwitcher();
  const cluster: KubeClusterConn | null = useMemo(() => {
    if (!pickedCluster) return null;
    const custom = pickedCluster.value.startsWith("custom:");
    return {
      id: pickedCluster.value,
      name: pickedCluster.name,
      endpoint: pickedCluster.endpoint,
      context: custom ? null : pickedCluster.name,
      distro: custom ? null : (pickedCluster.cluster?.distro ?? null),
    };
  }, [pickedCluster]);

  const detailQuery = useQuery({
    queryKey: queryKeys.kubeObjectDetail(cluster?.id ?? "", kind, namespace, name, apiVersionParam),
    queryFn: () =>
      getKubeObjectDetail({
        endpoint: cluster?.endpoint ?? "",
        context: cluster?.context ?? null,
        distro: cluster?.distro ?? null,
        kind,
        apiVersion: apiVersionParam,
        namespace,
        name,
      }),
    enabled: Boolean(cluster?.endpoint && kind && name),
    retry: false,
    staleTime: 10_000,
  });

  const detail = detailQuery.data;
  const tabLayout = useMemo(() => tabsForKind(detail?.kind ?? kind), [detail?.kind, kind]);
  const tab = resolveActiveTab(tabLayout.all, params.get("tab"));

  const setTab = useCallback(
    (key: string, extra?: { container?: string }) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set("tab", key);
          if (extra?.container) next.set("container", extra.container);
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  const onCopy = useCallback(
    (text: string, label: string) => {
      void navigator.clipboard.writeText(text).then(
        () => message.success(`${label} copied`),
        () => message.error("Clipboard unavailable"),
      );
    },
    [message],
  );

  const onNavigateObject = useCallback(
    (
      targetKind: string,
      targetNs: string | null | undefined,
      targetName: string,
      opts?: { tab?: string; apiVersion?: string | null; container?: string | null },
    ) => {
      void navigate(kubeDetailPath(targetKind, targetNs, targetName, opts));
    },
    [navigate],
  );

  const refresh = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.kubeObjectDetail().slice(0, 1) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.kubeSnapshot().slice(0, 1) });
  }, [queryClient]);

  return {
    kind,
    namespace,
    name,
    apiVersionParam,
    containerParam,
    cluster,
    detailQuery,
    detail,
    tabLayout,
    tab,
    setTab,
    onCopy,
    onNavigateObject,
    refresh,
    navigate,
  };
}
