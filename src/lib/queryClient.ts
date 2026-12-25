import { QueryClient } from "@tanstack/react-query";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      retry: 2,
      refetchOnWindowFocus: false,
    },
  },
});

export const queryKeys = {
  containersPrefix: () => ["containers"] as const,
  containers: (all = true) => ["containers", all] as const,
  containerStats: () => ["container-stats"] as const,
  metricsSeries: (ids: string[], maxPoints: number) => ["metrics-series", ids, maxPoints] as const,
  containerInspect: (id: string) => ["container-inspect", id] as const,
  composeProject: (workdir: string) => ["compose-project", workdir] as const,
  images: () => ["images"] as const,
  imageHistory: (ref: string) => ["image-history", ref] as const,
  imageInspect: (ref: string) => ["image-inspect", ref] as const,
  volumes: () => ["volumes"] as const,
  volumeDetail: (name: string) => ["volumes", name] as const,
  status: () => ["docker-status"] as const,
  system: () => ["system-info"] as const,
  environment: () => ["environment-report"] as const,
  contexts: () => ["docker-contexts"] as const,
  installedEndpoint: () => ["installed-endpoint"] as const,
  appInfo: () => ["app-info"] as const,
  autostart: () => ["autostart"] as const,
  containerChanges: (id: string) => ["container-changes", id] as const,
  containerFile: (id: string, path: string | null) => ["container-file", id, path] as const,
  containerDirs: (id: string) => ["container-dir", id] as const,
  containerDir: (id: string, startedAt: string | undefined, path: string, limit: number) =>
    ["container-dir", id, startedAt, path, limit] as const,
  execProbe: (id: string) => ["exec-probe", id] as const,
  endpointProbe: (host: string) => ["endpoint-probe", host] as const,
  kubeClusters: (wsl = false) => ["kube-clusters", wsl] as const,
  kubeProbe: (id: string) => ["kube-probe", id] as const,
  kubeSnapshot: (clusterId = "", namespaces: string[] | null = null) =>
    ["kube-snapshot", clusterId, namespaces] as const,
  kubeObjectDetailPrefix: () => ["kube-object-detail"] as const,
  kubeObjectDetail: (
    clusterId = "",
    kind = "",
    namespace: string | null = null,
    name = "",
    apiVersion: string | null = null,
  ) => ["kube-object-detail", clusterId, kind, namespace, name, apiVersion] as const,
};

// Queries whose data does not come from the connected engine.
const APP_SCOPED_ROOTS = new Set<unknown>([
  queryKeys.appInfo()[0],
  queryKeys.autostart()[0],
  queryKeys.endpointProbe("")[0],
  queryKeys.contexts()[0],
  queryKeys.environment()[0],
  queryKeys.kubeClusters()[0],
  queryKeys.kubeProbe("")[0],
  queryKeys.kubeSnapshot()[0],
  queryKeys.kubeObjectDetail()[0],
]);

/**
 * Reset every engine-scoped query after the session switches endpoint, so no
 * page keeps showing data from the previous engine.
 */
export function resetEngineQueries(client: QueryClient) {
  return client.resetQueries({
    predicate: (query) => !APP_SCOPED_ROOTS.has(query.queryKey[0]),
  });
}
