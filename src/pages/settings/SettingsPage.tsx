import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getTauriVersion, getVersion } from "@tauri-apps/api/app";
import { Button, Divider, Input, Progress, Select, Tooltip } from "antd";
import { useCallback, useMemo, useRef, useState } from "react";
import { z } from "zod";
import EngineSetupWizard from "../../components/EngineSetupWizard";
import {
  BlockOutlined,
  CloudDownloadOutlined,
  CodeSandboxOutlined,
  DeleteOutlined,
  PlusOutlined,
  ReloadOutlined,
  SettingOutlined,
  SyncOutlined,
} from "../../components/icons";
import { useAppUpdater } from "../../hooks/useAppUpdater";
import { usePersistentState } from "../../hooks/usePersistentState";
import { useConnectionStore } from "../../lib/connectionStore";
import { endpointOrigin } from "../../lib/endpointOrigin";
import { queryKeys } from "../../lib/queryClient";
import {
  getDockerStatus,
  getInstalledEndpoint,
  listDockerContexts,
  switchDockerEndpoint,
  testConnection,
} from "../../services/tauriApi";
import { ICON_PACKS, THEMES, useTheme } from "../../theme/antdTheme";
import type { ConnectionConfig } from "../../types/docker";

const StringListSchema = z.array(z.string());

// Context names that say nothing about the endpoint itself; the dropdown shows
// the derived origin instead of these.
const GENERIC_CONTEXT_NAMES = new Set(["default", "installed"]);

function kindFromHost(host: string): ConnectionConfig["kind"] {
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

function ConnectionDot({ reachable }: { reachable: boolean }) {
  return (
    <span
      aria-hidden
      title={reachable ? "Engine reachable" : "Engine not reachable"}
      style={{
        width: 6,
        height: 6,
        flex: "0 0 auto",
        borderRadius: 99,
        background: reachable ? "var(--green)" : "var(--fog)",
      }}
    />
  );
}

function UpdateControls() {
  const { status, update, percent, error, checkForUpdate, installUpdate } = useAppUpdater();
  const busy = status === "downloading" || status === "installing";

  return (
    <div className="toolbar" style={{ marginTop: 12 }}>
      {status === "available" && update ? (
        <Button type="primary" icon={<CloudDownloadOutlined />} onClick={() => void installUpdate()}>
          Install {update.version} & restart
        </Button>
      ) : (
        <Button
          icon={<SyncOutlined />}
          loading={status === "checking"}
          disabled={busy}
          onClick={() => void checkForUpdate()}
        >
          Check for updates
        </Button>
      )}
      {busy ? (
        <Progress
          style={{ width: 220, margin: 0 }}
          size="small"
          percent={percent ?? 0}
          status="active"
          showInfo={percent != null}
        />
      ) : null}
      <span className={status === "error" ? "ping-bad" : "dim"} style={{ fontSize: 12 }}>
        {status === "up-to-date" && "You're on the latest version"}
        {status === "available" && update && `Version ${update.version} is available`}
        {status === "installing" && "Installing… the app will restart"}
        {status === "error" && (error ?? "Update failed")}
      </span>
    </div>
  );
}

export default function SettingsPage() {
  const queryClient = useQueryClient();
  const { themeId, theme, setThemeId, iconPackId, iconPack, setIconPackId } = useTheme();
  // Form fields fall back to what the backend reports until the user edits them.
  // Start from the last pick so leaving and re-entering Settings keeps the
  // dropdown on the endpoint the user chose (even a not-connected one).
  const [valueChoice, setValue] = useState<string | undefined>(
    () => useConnectionStore.getState().selection?.endpoint,
  );
  const setSelection = useConnectionStore((state) => state.select);
  const [customInput, setCustomInput] = useState("");
  const [customEndpoints, setCustomEndpoints] = usePersistentState("custom-endpoints", StringListSchema, []);
  const [removedEndpoints, setRemovedEndpoints] = usePersistentState(
    "removed-endpoints",
    StringListSchema,
    [],
  );
  const [setupOpen, setSetupOpen] = useState(false);

  const contexts = useQuery({ queryKey: queryKeys.contexts(), queryFn: listDockerContexts });
  const status = useQuery({ queryKey: queryKeys.status(), queryFn: getDockerStatus });
  const installed = useQuery({ queryKey: queryKeys.installedEndpoint(), queryFn: getInstalledEndpoint });
  const appInfo = useQuery({
    queryKey: queryKeys.appInfo(),
    queryFn: async () => ({ version: await getVersion(), tauri: await getTauriVersion() }),
    staleTime: Number.POSITIVE_INFINITY,
  });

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
    const byHost = new Map<
      string,
      { value: string; label: string; name: string; host: string; reachable: boolean }
    >();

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

  const value =
    valueChoice !== undefined && options.some((o) => o.value === valueChoice)
      ? valueChoice
      : endpoint && !removedEndpoints.includes(endpoint)
        ? endpoint
        : (options[0]?.value ?? "");

  const handleAddEndpoint = () => {
    const next = customInput.trim();
    if (!next) return;
    setRemovedEndpoints((prev) => prev.filter((item) => item !== next));
    setCustomEndpoints((prev) => (prev.includes(next) ? prev : [...prev, next]));
    setValue(next);
    setCustomInput("");
  };

  const handleRemoveEndpoint = (target: string) => {
    setCustomEndpoints((prev) => prev.filter((item) => item !== target));
    setRemovedEndpoints((prev) => (prev.includes(target) ? prev : [...prev, target]));
    if (valueChoice === target) {
      setValue(undefined);
    }
    if (useConnectionStore.getState().selection?.endpoint === target) {
      setSelection(null);
    }
  };

  const handleScanContexts = () => {
    setRemovedEndpoints([]);
    // Drop learned engine identities so the next dropdown open re-probes;
    // endpoints may have been re-pointed at another engine since.
    setProbedOs({});
    void contexts.refetch();
  };

  // Mirror the pick into the status bar, using the same label the dropdown
  // shows for that endpoint.
  const selectEndpoint = (endpoint: string) => {
    const name = options.find((o) => o.value === endpoint)?.name ?? endpointOrigin(endpoint);
    setSelection({ endpoint, name });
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
      setValue(result.endpoint);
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
  const handleSelectEndpoint = (next: string) => {
    setValue(next);
    selectEndpoint(next);
    applyMutation.mutate({ kind: kindFromHost(next), value: next });
  };

  return (
    <div className="page">
      <EngineSetupWizard open={setupOpen} onClose={() => setSetupOpen(false)} />
      {status.data && status.data.state !== "connected" ? (
        <div className="card">
          <div className="section-title">Container engine</div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16 }}>
            <div>
              <div style={{ color: "var(--bone)" }}>No engine connected</div>
              <div className="dim" style={{ fontSize: 12 }}>
                Install a backend-only engine (Podman or Docker Engine in WSL) — no Docker Desktop required.
              </div>
            </div>
            <Button type="primary" onClick={() => setSetupOpen(true)}>
              Set up container engine
            </Button>
          </div>
        </div>
      ) : null}
      <div className="card">
        <div className="section-title">Docker connection</div>
        <div>
          <div className="label">Endpoint</div>
          <div style={{ display: "flex", gap: 8 }}>
            <Select
              aria-label="Endpoint"
              style={{ flex: 1, minWidth: 0 }}
              loading={contexts.isLoading || status.isLoading || applyMutation.isPending}
              value={value || undefined}
              placeholder="Select or add a Docker endpoint"
              onChange={handleSelectEndpoint}
              onOpenChange={(open) => {
                if (open) probeEndpoints();
              }}
              options={options}
              labelRender={({ value: val }) => {
                const opt = options.find((o) => o.value === val);
                const host = opt?.host ?? String(val);
                return (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <ConnectionDot reachable={opt?.reachable ?? false} />
                    {opt?.name ? (
                      <>
                        <span>{opt.name}</span>
                        <span className="dim">·</span>
                      </>
                    ) : null}
                    <span className="mono">{host}</span>
                  </span>
                );
              }}
              optionRender={(option) => {
                const { name, host, reachable } = option.data;
                return (
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                    }}
                  >
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      <ConnectionDot reachable={reachable} />
                      {name ? (
                        <>
                          <span>{name}</span>
                          <span className="dim">·</span>
                        </>
                      ) : null}
                      <span className="mono" style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                        {host}
                      </span>
                    </span>
                    <Button
                      type="text"
                      size="small"
                      aria-label={`Remove ${host}`}
                      icon={<DeleteOutlined />}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                      }}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        handleRemoveEndpoint(host);
                      }}
                    />
                  </div>
                );
              }}
              popupRender={(menu) => (
                <>
                  {menu}
                  <Divider style={{ margin: "6px 0" }} />
                  <div style={{ display: "flex", gap: 8, padding: "4px 8px 6px" }}>
                    <Input
                      className="mono"
                      size="small"
                      value={customInput}
                      onChange={(e) => setCustomInput(e.target.value)}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleAddEndpoint();
                        }
                      }}
                      placeholder="unix:///var/run/docker.sock · npipe:////./pipe/docker_engine · tcp://127.0.0.1:2375"
                    />
                    <Button
                      size="small"
                      icon={<PlusOutlined />}
                      disabled={!customInput.trim()}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={handleAddEndpoint}
                    >
                      Add
                    </Button>
                  </div>
                </>
              )}
            />
            <Button icon={<ReloadOutlined />} loading={contexts.isFetching} onClick={handleScanContexts}>
              Scan
            </Button>
            <Tooltip title="Install extra docker engines">
              <Button icon={<CloudDownloadOutlined />} onClick={() => setSetupOpen(true)}>
                Install Extra
              </Button>
            </Tooltip>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="section-title">Appearance</div>
        <Divider style={{ margin: "0 0 16px" }} />
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16 }}>
            <div>
              <div style={{ color: "var(--bone)" }}>Theme</div>
              <div className="dim" style={{ fontSize: 12 }}>
                {theme.description}
              </div>
            </div>
            <Select
              aria-label="Theme"
              style={{ width: 240, flex: "0 0 auto" }}
              value={themeId}
              onChange={setThemeId}
              showSearch={{
                filterOption: (input, option) =>
                  (option?.name ?? "").toLowerCase().includes(input.trim().toLowerCase()),
              }}
              options={[...THEMES]
                .sort((a, b) => a.name.localeCompare(b.name))
                .map((t) => ({
                  value: t.id,
                  name: t.name,
                  label: (
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                      <span style={{ display: "inline-flex", alignItems: "center" }}>
                        {t.swatches.map((color, idx) => (
                          <span
                            key={color}
                            style={{
                              width: 9,
                              height: 9,
                              borderRadius: 99,
                              background: color,
                              border: `1px solid ${t.palette.graphite}`,
                              marginLeft: idx === 0 ? 0 : -3,
                              flex: "0 0 auto",
                            }}
                          />
                        ))}
                      </span>
                      <span>{t.name}</span>
                    </span>
                  ),
                }))}
            />
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16 }}>
            <div>
              <div style={{ color: "var(--bone)" }}>Icon pack</div>
              <div className="dim" style={{ fontSize: 12 }}>
                {iconPack.description}
              </div>
            </div>
            <Select
              aria-label="Icon pack"
              style={{ width: 240, flex: "0 0 auto" }}
              value={iconPackId}
              onChange={setIconPackId}
              showSearch={{
                filterOption: (input, option) =>
                  `${option?.label ?? ""} ${option?.keywords ?? ""}`
                    .toLowerCase()
                    .includes(input.trim().toLowerCase()),
              }}
              options={[...ICON_PACKS]
                .sort((a, b) => a.name.localeCompare(b.name))
                .map((p) => ({
                  value: p.id,
                  label: p.name,
                  keywords: p.keywords,
                }))}
              labelRender={({ value: val }) => {
                const pack = ICON_PACKS.find((p) => p.id === val) ?? iconPack;
                return (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                        fontSize: 13,
                        color: "var(--fog)",
                      }}
                    >
                      <CodeSandboxOutlined packOverride={pack.id} />
                      <BlockOutlined packOverride={pack.id} />
                      <SettingOutlined packOverride={pack.id} />
                    </span>
                    <span>{pack.name}</span>
                  </span>
                );
              }}
              optionRender={(option) => {
                const packId = option.data.value;
                return (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                        fontSize: 13,
                        color: "var(--fog)",
                      }}
                    >
                      <CodeSandboxOutlined packOverride={packId} />
                      <BlockOutlined packOverride={packId} />
                      <SettingOutlined packOverride={packId} />
                    </span>
                    <span>{option.data.label}</span>
                  </span>
                );
              }}
            />
          </div>
        </div>
      </div>

      <div className="card">
        <div className="section-title">About</div>
        <div className="mono dim" style={{ display: "flex", gap: 24, flexWrap: "wrap" }}>
          <span>container-gui {appInfo.data?.version ?? "—"}</span>
          <span>tauri {appInfo.data?.tauri ?? "—"}</span>
          <span>docker engine {status.data?.engineVersion ?? "—"}</span>
        </div>
        <UpdateControls />
      </div>
    </div>
  );
}
