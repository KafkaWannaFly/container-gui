import { useQuery } from "@tanstack/react-query";
import { getTauriVersion, getVersion } from "@tauri-apps/api/app";
import { App, Button, Divider, Input, Progress, Select, Tooltip } from "antd";
import { useState } from "react";
import ConnectionDot from "../../components/ConnectionDot";
import EngineSetupWizard from "../../components/EngineSetupWizard";
import {
  BlockOutlined,
  CloudDownloadOutlined,
  CodeSandboxOutlined,
  DeleteOutlined,
  PauseCircleOutlined,
  PlayCircleOutlined,
  PlusOutlined,
  ReloadOutlined,
  SettingOutlined,
  StopOutlined,
  SyncOutlined,
} from "../../components/icons";
import { useAppUpdater } from "../../hooks/useAppUpdater";
import { useClusterSwitcher } from "../../hooks/useClusterSwitcher";
import { useEndpointSwitcher } from "../../hooks/useEndpointSwitcher";
import { queryKeys } from "../../lib/queryClient";
import { getAutostartEnabled, setAutostart } from "../../services/tauriApi";
import { useAppearanceStore } from "../../stores/appearanceStore";
import { useClusterLifecycleStore } from "../../stores/clusterLifecycleStore";
import { useConnectionStore } from "../../stores/connectionStore";
import { useKubernetesStore } from "../../stores/kubernetesStore";
import { useSystemPreferences } from "../../stores/preferencesStore";
import { getIconPack, getTheme, ICON_PACKS, THEMES } from "../../theme/antdTheme";
import type { KubeCluster } from "../../types/kubernetes";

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

function SystemControls() {
  const { message } = App.useApp();
  const { closeToTray, autoStart, setSystem } = useSystemPreferences();
  const autostart = useQuery({ queryKey: queryKeys.autostart(), queryFn: getAutostartEnabled });
  // The OS registration is the source of truth; the stored pick only bridges
  // the first check (e.g. autostart removed outside the app).
  const startInTray = autostart.data ?? autoStart;

  const handleAutostart = (value: string) => {
    const enabled = value === "tray";
    setSystem({ autoStart: enabled });
    void setAutostart(enabled)
      .catch((err: Error) => message.error(err.message))
      .finally(() => void autostart.refetch());
  };

  return (
    <div className="card">
      <div className="section-title">System</div>
      <Divider style={{ margin: "0 0 16px" }} />
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16 }}>
          <div>
            <div style={{ color: "var(--bone)" }}>When closing</div>
            <div className="dim" style={{ fontSize: 12 }}>
              Hide to the system tray and keep running, or exit the app.
            </div>
          </div>
          <Select
            aria-label="When closing"
            style={{ width: 240, flex: "0 0 auto" }}
            value={closeToTray ? "tray" : "exit"}
            onChange={(value) => setSystem({ closeToTray: value === "tray" })}
            options={[
              { value: "tray", label: "Run in tray" },
              { value: "exit", label: "Exit" },
            ]}
          />
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16 }}>
          <div>
            <div style={{ color: "var(--bone)" }}>At system startup</div>
            <div className="dim" style={{ fontSize: 12 }}>
              Launch automatically when you sign in to Windows, hidden in the tray.
            </div>
          </div>
          <Select
            aria-label="At system startup"
            style={{ width: 240, flex: "0 0 auto" }}
            loading={autostart.isLoading}
            value={startInTray ? "tray" : "none"}
            onChange={handleAutostart}
            options={[
              { value: "tray", label: "Run in tray" },
              { value: "none", label: "Don't run" },
            ]}
          />
        </div>
      </div>
    </div>
  );
}

function KubernetesControls() {
  // Shared with the status bar drop-up: both follow the same stored pick.
  const { options, value, selected, switchTo, onDropdownOpenChange, rescan, clusters, status } =
    useClusterSwitcher();
  const { message } = App.useApp();
  const addEndpoint = useKubernetesStore((state) => state.addEndpoint);
  const removeId = useKubernetesStore((state) => state.removeId);
  const resetRemovedIds = useKubernetesStore((state) => state.resetRemovedIds);
  const [customInput, setCustomInput] = useState("");
  const pending = useClusterLifecycleStore((state) => state.pending);
  const run = useClusterLifecycleStore((state) => state.run);
  const cancel = useClusterLifecycleStore((state) => state.cancel);

  const reachable = status.data?.state === "connected";
  const cluster = selected?.cluster ?? null;
  const busy = pending !== null && cluster !== null && pending.id === cluster.id;

  const handleAddEndpoint = () => {
    const next = customInput.trim();
    if (!next) return;
    if (!addEndpoint(next)) {
      message.warning("Enter an http(s) URL, e.g. https://127.0.0.1:6443");
      return;
    }
    setCustomInput("");
  };

  const handleScan = () => {
    resetRemovedIds();
    rescan();
  };

  const sourceLabel = (item: KubeCluster | null) =>
    item?.source === "wsl" ? `WSL · ${item.distro}` : item ? "Windows" : null;

  return (
    <div className="card">
      <div className="section-title">Kubernetes</div>
      <div>
        <div className="label">Cluster</div>
        <div style={{ display: "flex", gap: 8 }}>
          <Select
            aria-label="Kubernetes cluster"
            style={{ flex: 1, minWidth: 0 }}
            loading={clusters.isLoading}
            value={value || undefined}
            placeholder="Select or add a Kubernetes cluster"
            onChange={switchTo}
            onOpenChange={onDropdownOpenChange}
            options={options}
            labelRender={({ value: val }) => {
              const opt = options.find((o) => o.value === val);
              return (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <ConnectionDot reachable={opt?.reachable ?? false} busy={pending?.id === val} />
                  <span>{opt?.name ?? String(val)}</span>
                  <span className="dim">·</span>
                  <span className="mono">{opt?.endpoint || "no endpoint yet"}</span>
                </span>
              );
            }}
            optionRender={(option) => {
              const opt = option.data;
              const source = sourceLabel(opt.cluster);
              return (
                <div
                  style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}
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
                    <ConnectionDot reachable={opt.reachable} busy={pending?.id === opt.value} />
                    <span>{opt.name}</span>
                    {source ? (
                      <>
                        <span className="dim">·</span>
                        <span className="dim">{source}</span>
                      </>
                    ) : null}
                    <span className="dim">·</span>
                    <span className="mono" style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                      {opt.endpoint || "—"}
                    </span>
                  </span>
                  <Button
                    type="text"
                    size="small"
                    aria-label={`Remove ${opt.name}`}
                    icon={<DeleteOutlined />}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      removeId(opt.value);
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
                    placeholder="https://127.0.0.1:6443 · https://127.0.0.1:16443"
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
          <Button icon={<ReloadOutlined />} loading={clusters.isFetching} onClick={handleScan}>
            Scan
          </Button>
        </div>
        {selected ? (
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 16,
              marginTop: 12,
            }}
          >
            <div className="dim" style={{ fontSize: 12 }}>
              {busy
                ? pending?.action === "start"
                  ? "Starting cluster…"
                  : "Stopping cluster…"
                : !selected.endpoint
                  ? "No endpoint yet — start the cluster to assign one"
                  : status.isLoading
                    ? "Probing cluster…"
                    : reachable
                      ? `Connected · ${status.data?.version ?? "version unknown"}`
                      : (status.data?.message ?? "Not reachable")}
              {cluster ? ` · ${sourceLabel(cluster)}` : ""}
              {cluster && cluster.profile === null ? " · managed outside the app" : ""}
            </div>
            {cluster?.profile ? (
              <div style={{ display: "flex", gap: 8, flex: "0 0 auto" }}>
                <Button
                  size="small"
                  icon={<PlayCircleOutlined />}
                  loading={busy && pending?.action === "start"}
                  disabled={reachable || status.isLoading || pending !== null}
                  onClick={() => run(cluster, "start")}
                >
                  Start
                </Button>
                <Button
                  size="small"
                  danger
                  icon={<PauseCircleOutlined />}
                  loading={busy && pending?.action === "stop"}
                  disabled={!reachable || pending !== null}
                  onClick={() => run(cluster, "stop")}
                >
                  Stop
                </Button>
                {busy ? (
                  <Button size="small" icon={<StopOutlined />} onClick={cancel}>
                    Cancel
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export default function SettingsPage() {
  const themeId = useAppearanceStore((state) => state.themeId);
  const setThemeId = useAppearanceStore((state) => state.setThemeId);
  const iconPackId = useAppearanceStore((state) => state.iconPackId);
  const setIconPackId = useAppearanceStore((state) => state.setIconPackId);
  const theme = getTheme(themeId);
  const iconPack = getIconPack(iconPackId);
  // Shared with the status bar drop-up: both follow the same stored pick.
  const { options, value, switchTo, switching, onDropdownOpenChange, resetProbes, contexts, status } =
    useEndpointSwitcher();
  const addEndpoint = useConnectionStore((state) => state.addEndpoint);
  const removeEndpoint = useConnectionStore((state) => state.removeEndpoint);
  const resetRemovedEndpoints = useConnectionStore((state) => state.resetRemovedEndpoints);
  const [customInput, setCustomInput] = useState("");
  const [setupOpen, setSetupOpen] = useState(false);

  const appInfo = useQuery({
    queryKey: queryKeys.appInfo(),
    queryFn: async () => ({ version: await getVersion(), tauri: await getTauriVersion() }),
    staleTime: Number.POSITIVE_INFINITY,
  });

  const handleAddEndpoint = () => {
    const next = customInput.trim();
    if (!next) return;
    addEndpoint(next);
    setCustomInput("");
  };

  const handleScanContexts = () => {
    resetRemovedEndpoints();
    // Drop learned engine identities so the next dropdown open re-probes;
    // endpoints may have been re-pointed at another engine since.
    resetProbes();
    void contexts.refetch();
  };

  return (
    <div className="page">
      <EngineSetupWizard open={setupOpen} onClose={() => setSetupOpen(false)} />
      {status.isError || status.data?.state === "standby" || status.data?.state === "error" ? (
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
              loading={contexts.isLoading || status.isLoading || switching}
              value={value || undefined}
              placeholder="Select or add a Docker endpoint"
              onChange={switchTo}
              onOpenChange={onDropdownOpenChange}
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
                        removeEndpoint(host);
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

      <KubernetesControls />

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

      <SystemControls />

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
