import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { endpointOrigin } from "../lib/endpointOrigin";
import { queryKeys, resetEngineQueries } from "../lib/queryClient";
import {
  getDockerStatus,
  getInstalledEndpoint,
  listDockerContexts,
  switchDockerEndpoint,
  testConnection,
} from "../services/tauriApi";
import { useConnectionStore } from "../stores/connectionStore";
import type { ConnectionConfig } from "../types/docker";

// Context names that say nothing about the endpoint itself; the dropdown shows
// the derived origin instead of these.
const GENERIC_CONTEXT_NAMES = new Set(["default", "installed"]);

export function kindFromHost(host: string): ConnectionConfig["kind"] {
  const trimmed = host.trim();
  if (
    trimmed.startsWith("npipe:") ||
    trimmed.startsWith("//./pipe/") ||
    trimmed.startsWith("\\\\.\\pipe\\")
  ) {
    return "npipe";
  }
  if (trimmed.startsWith("unix:") || trimmed.startsWith("/")) return "unix";
  if (trimmed.startsWith("tcp:") || trimmed.startsWith("http") || trimmed.includes(":")) return "tcp";
  return "unix";
}

const PROBE_STALE_MS = 30_000;
const PROBE_TIMEOUT_MS = 5_000;

/** Reported engine OS behind `host`, or null when nothing answers in time. */
async function probeEndpoint(host: string): Promise<string | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), PROBE_TIMEOUT_MS);
  });
  try {
    const result = await Promise.race([testConnection({ kind: kindFromHost(host), value: host }), timeout]);
    return result && result.state === "connected" && result.os ? result.os : null;
  } catch {
    // Unreachable endpoints keep their derived origin label.
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export interface EndpointOption {
  value: string;
  label: string;
  name: string;
  host: string;
  reachable: boolean;
}

/**
 * Endpoint list and switching shared by the Settings dropdown and the status
 * bar drop-up. Both read and write the pick through `useConnectionStore`, so
 * they always show the same endpoint.
 */
// Settings and the status bar each own a hook instance; the sequence number
// lives in the shared store so a late reply to an older pick is ignored.
const isLatestSwitch = (seq: number) => useConnectionStore.getState().switchSeq === seq;

export function useEndpointSwitcher() {
  const queryClient = useQueryClient();
  const selection = useConnectionStore((state) => state.selection);
  const setSelection = useConnectionStore((state) => state.select);
  const customEndpoints = useConnectionStore((state) => state.customEndpoints);
  const removedEndpoints = useConnectionStore((state) => state.removedEndpoints);
  const beginSwitch = useConnectionStore((state) => state.beginSwitch);
  // Probes run only while this instance's dropdown is open.
  const [probing, setProbing] = useState(false);

  const contexts = useQuery({ queryKey: queryKeys.contexts(), queryFn: listDockerContexts });
  const status = useQuery({ queryKey: queryKeys.status(), queryFn: getDockerStatus });
  const installed = useQuery({ queryKey: queryKeys.installedEndpoint(), queryFn: getInstalledEndpoint });

  const endpoint = status.data?.endpoint;

  // Every listed endpoint with the raw names it is known by, in display order.
  const entries = useMemo(() => {
    const removed = new Set(removedEndpoints);
    const byHost = new Map<string, (string | undefined)[]>();
    const put = (host: string, raw?: string) => {
      if (removed.has(host)) return;
      const names = byHost.get(host);
      if (names) names.push(raw);
      else byHost.set(host, [raw]);
    };
    if (installed.data) put(installed.data, "Installed");
    for (const ctx of contexts.data ?? []) put(ctx.host, ctx.name);
    for (const host of customEndpoints) put(host);
    if (endpoint && !byHost.has(endpoint)) put(endpoint);
    return Array.from(byHost, ([host, names]) => ({ host, names }));
  }, [contexts.data, customEndpoints, removedEndpoints, endpoint, installed.data]);

  // Engine identity learned by probing each endpoint (host -> reported OS from
  // `docker info`). Cached briefly only: endpoints like a TCP loopback port can
  // be re-pointed at another engine externally.
  const probedOs = useQueries({
    queries: entries.map(({ host }) => ({
      queryKey: queryKeys.endpointProbe(host),
      queryFn: () => probeEndpoint(host),
      staleTime: PROBE_STALE_MS,
      retry: false,
      enabled: probing,
    })),
    combine: (results) => results.map((probe) => probe.data ?? null),
  });

  // Real engine OS per endpoint: the live connection is freshest, then probes.

  const engineOs = useMemo(() => {
    const map = new Map<string, string>();
    entries.forEach(({ host }, index) => {
      const os = probedOs[index];
      if (os) map.set(host, os);
    });
    const live = status.data;
    if (live && live.state === "connected" && live.os) map.set(live.endpoint, live.os);
    return map;
  }, [entries, probedOs, status.data]);

  const options = useMemo(() => {
    const connected = status.data?.state === "connected";
    return entries.map(({ host, names }): EndpointOption => {
      // Prefer meaningful CLI context names; generic ones ("default",
      // "Installed") are replaced with the origin derived from the host.
      const origin = endpointOrigin(host, engineOs.get(host));
      const shown: string[] = [];
      for (const raw of names) {
        const name = raw && !GENERIC_CONTEXT_NAMES.has(raw.toLowerCase()) ? raw : origin;
        if (!shown.includes(name)) shown.push(name);
      }
      const name = shown.join(", ");
      return {
        value: host,
        label: `${name} · ${host}`,
        name,
        host,
        // Green when the engine behind this endpoint answered a probe; the
        // live session's endpoint always has. Gray when nothing answered -
        // even if it is the endpoint currently picked.
        reachable: engineOs.has(host) || (connected && host === endpoint),
      };
    });
  }, [entries, engineOs, status.data?.state, endpoint]);

  const onDropdownOpenChange = useCallback((open: boolean) => setProbing(open), []);

  // Forget learned engine identities so the next dropdown open re-probes.
  const resetProbes = useCallback(
    () => queryClient.removeQueries({ queryKey: [queryKeys.endpointProbe("")[0]] }),
    [queryClient],
  );

  const picked = selection?.endpoint;
  const value =
    picked !== undefined && options.some((o) => o.value === picked)
      ? picked
      : endpoint && !removedEndpoints.includes(endpoint)
        ? endpoint
        : (options[0]?.value ?? "");

  // Mirror the pick into the status bar, using the same label the dropdown
  // shows for that endpoint.
  const selectEndpoint = (next: string) => {
    const name = options.find((o) => o.value === next)?.name ?? endpointOrigin(next);
    setSelection({ endpoint: next, name });
  };

  const applyMutation = useMutation({
    mutationFn: ({ config }: { config: ConnectionConfig; seq: number }) => switchDockerEndpoint(config),
    onSuccess: (result, { seq }) => {
      if (!isLatestSwitch(seq)) return;
      void resetEngineQueries(queryClient);
      queryClient.setQueryData(queryKeys.status(), result);
      selectEndpoint(result.endpoint);
    },
    onError: (_err, { seq }) => {
      if (!isLatestSwitch(seq)) return;
      // The backend applies the pick even when its engine is down: the
      // session now targets it in standby (no engine), so every cache filled
      // from the previous engine is stale.
      void resetEngineQueries(queryClient);
    },
  });

  // Picking an endpoint connects to it right away; no separate apply step.
  // A failed switch leaves the session on the pick in standby, so any
  // endpoint can be chosen before its engine is up.
  const switchTo = (next: string) => {
    selectEndpoint(next);
    const seq = beginSwitch();
    applyMutation.mutate({ config: { kind: kindFromHost(next), value: next }, seq });
  };

  return {
    options,
    value,
    switchTo,
    switching: applyMutation.isPending,
    onDropdownOpenChange,
    resetProbes,
    contexts,
    status,
  };
}
