import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useRef, useState } from "react";
import { endpointOrigin } from "../lib/endpointOrigin";
import { queryKeys } from "../lib/queryClient";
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
export function useEndpointSwitcher() {
  const queryClient = useQueryClient();
  const selection = useConnectionStore((state) => state.selection);
  const setSelection = useConnectionStore((state) => state.select);
  const customEndpoints = useConnectionStore((state) => state.customEndpoints);
  const removedEndpoints = useConnectionStore((state) => state.removedEndpoints);

  const contexts = useQuery({ queryKey: queryKeys.contexts(), queryFn: listDockerContexts });
  const status = useQuery({ queryKey: queryKeys.status(), queryFn: getDockerStatus });
  const installed = useQuery({ queryKey: queryKeys.installedEndpoint(), queryFn: getInstalledEndpoint });

  const endpoint = status.data?.endpoint;

  // Engine identity learned by probing endpoints on demand (host -> reported
  // OS from `docker info`). Kept in component state only: endpoints like a TCP
  // loopback port can be re-pointed at another engine externally, so nothing
  // is cached longer than this view lives.
  const [probedOs, setProbedOs] = useState<Record<string, string>>({});
  const probing = useRef(new Map<string, Promise<void>>());

  // Real engine OS per endpoint: the live connection is freshest, then the
  // background probes triggered by opening the dropdown.
  const engineOs = useMemo(() => {
    const map = new Map<string, string>(Object.entries(probedOs));
    const live = status.data;
    if (live && live.state === "connected" && live.os) {
      map.set(live.endpoint, live.os);
    }
    return map;
  }, [status.data, probedOs]);

  const options = useMemo(() => {
    const removed = new Set(removedEndpoints);
    const connected = status.data?.state === "connected";
    const byHost = new Map<string, EndpointOption>();

    // Prefer a meaningful CLI context name; generic ones ("default", "Installed")
    // are replaced with the origin derived from the connection string.
    const shownName = (host: string, raw?: string) => {
      const origin = endpointOrigin(host, engineOs.get(host));
      return raw && !GENERIC_CONTEXT_NAMES.has(raw.toLowerCase()) ? raw : origin;
    };

    const put = (host: string, name: string) => {
      const existing = byHost.get(host);
      if (existing) {
        if (existing.name !== name && !existing.name.split(", ").includes(name)) {
          existing.name = `${existing.name}, ${name}`;
        }
        existing.label = `${existing.name} · ${host}`;
        return;
      }
      byHost.set(host, {
        value: host,
        label: `${name} · ${host}`,
        name,
        host,
        // Green when the engine behind this endpoint answered a probe; the
        // live session's endpoint always has. Gray when nothing answered —
        // even if it is the endpoint currently picked.
        reachable: engineOs.has(host) || (connected && host === endpoint),
      });
    };

    const saved = installed.data;
    if (saved && !removed.has(saved)) {
      put(saved, shownName(saved, "Installed"));
    }

    for (const ctx of contexts.data ?? []) {
      if (removed.has(ctx.host)) continue;
      put(ctx.host, shownName(ctx.host, ctx.name));
    }

    for (const host of customEndpoints) {
      if (removed.has(host)) continue;
      put(host, shownName(host));
    }

    if (endpoint && !removed.has(endpoint) && !byHost.has(endpoint)) {
      put(endpoint, shownName(endpoint));
    }

    return Array.from(byHost.values());
  }, [
    contexts.data,
    customEndpoints,
    removedEndpoints,
    endpoint,
    installed.data,
    engineOs,
    status.data?.state,
  ]);

  // Probe every listed endpoint the app has not identified yet, so labels show
  // the engine that actually answers each connection string right now.
  const probeEndpoints = useCallback(() => {
    for (const option of options) {
      const host = option.host;
      if (engineOs.has(host) || probing.current.has(host)) continue;
      const probe = testConnection({ kind: kindFromHost(host), value: host })
        .then((result) => {
          if (result.state === "connected" && result.os) {
            const os = result.os;
            setProbedOs((prev) => (prev[host] === os ? prev : { ...prev, [host]: os }));
          }
        })
        .catch(() => {
          // Unreachable endpoints keep their derived origin label.
        })
        .finally(() => {
          probing.current.delete(host);
        });
      probing.current.set(host, probe);
    }
  }, [options, engineOs]);

  const resetProbes = useCallback(() => setProbedOs({}), []);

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

  const refreshConnectionQueries = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.installedEndpoint() });
    void queryClient.invalidateQueries({ queryKey: queryKeys.containersPrefix() });
    void queryClient.invalidateQueries({ queryKey: queryKeys.images() });
    void queryClient.invalidateQueries({ queryKey: queryKeys.volumes() });
    void queryClient.invalidateQueries({ queryKey: queryKeys.system() });
  };

  const applyMutation = useMutation({
    mutationFn: (config: ConnectionConfig) => switchDockerEndpoint(config),
    onSuccess: (result) => {
      selectEndpoint(result.endpoint);
      queryClient.setQueryData(queryKeys.status(), result);
      refreshConnectionQueries();
    },
    onError: () => {
      // The pick is applied even when the engine is down: the session now
      // targets it, so drop every cache filled from the previous engine.
      void queryClient.invalidateQueries({ queryKey: queryKeys.status() });
      refreshConnectionQueries();
    },
  });

  // Picking an endpoint connects to it right away; no separate apply step.
  // A failed switch keeps the previous engine connected but leaves the pick
  // selected, so any endpoint can be chosen before its engine is up.
  const switchTo = (next: string) => {
    selectEndpoint(next);
    applyMutation.mutate({ kind: kindFromHost(next), value: next });
  };

  return {
    options,
    value,
    switchTo,
    switching: applyMutation.isPending,
    probeEndpoints,
    resetProbes,
    contexts,
    status,
  };
}
