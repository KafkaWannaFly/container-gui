import { HotkeysProvider, useHotkey } from "@tanstack/react-hotkeys";
import { useQuery } from "@tanstack/react-query";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Button, Dropdown, Result, Spin, Tooltip } from "antd";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import whale from "../assets/whale.png";
import ClusterLifecycleNotifier from "../components/ClusterLifecycleNotifier";
import CommandPalette from "../components/CommandPalette";
import ConnectionDot from "../components/ConnectionDot";
import EngineSetupWizard from "../components/EngineSetupWizard";
import {
  BlockOutlined,
  BorderOutlined,
  CloseOutlined,
  CodeSandboxOutlined,
  CommandOutlined,
  DownOutlined,
  HddOutlined,
  MinusOutlined,
  PauseCircleOutlined,
  PlayCircleOutlined,
  ReloadOutlined,
  RestoreOutlined,
  SettingOutlined,
  StopOutlined,
} from "../components/icons";
import PageTransition from "../components/PageTransition";
import { Glyph, KubernetesGlyph } from "../components/ui";
import UpdateNotifier from "../components/UpdateNotifier";
import { useClusterSwitcher } from "../hooks/useClusterSwitcher";
import { useDockerEvents } from "../hooks/useDockerEvents";
import { useEndpointSwitcher } from "../hooks/useEndpointSwitcher";
import { endpointOrigin } from "../lib/endpointOrigin";
import { queryKeys } from "../lib/queryClient";
import { getDockerStatus, setCloseToTray } from "../services/tauriApi";
import { useClusterLifecycleStore } from "../stores/clusterLifecycleStore";
import { useCommandPaletteStore } from "../stores/commandPaletteStore";
import { useConnectionStore } from "../stores/connectionStore";
import { usePreferencesStore } from "../stores/preferencesStore";

const NAV = [
  { key: "/containers", label: "Containers", icon: CodeSandboxOutlined },
  { key: "/images", label: "Images", icon: BlockOutlined },
  { key: "/volumes", label: "Volumes", icon: HddOutlined },
  { key: "/kubernetes", label: "Kubernetes", icon: KubernetesGlyph },
  { key: "/settings", label: "Settings", icon: SettingOutlined },
];

function WindowControls() {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    const win = getCurrentWindow();
    let disposed = false;
    void win.setDecorations(false).catch(() => {});
    const sync = () => {
      void win
        .isMaximized()
        .then((val) => {
          if (!disposed) setMaximized(val);
        })
        .catch(() => {});
    };
    sync();
    const unlistenPromise = win.onResized(sync);
    return () => {
      disposed = true;
      void unlistenPromise.then((unlisten) => unlisten()).catch(() => {});
    };
  }, []);

  const win = getCurrentWindow();

  return (
    <div className="win-controls">
      <Button
        type="text"
        className="win-btn"
        aria-label="Minimize"
        title="Minimize"
        icon={<MinusOutlined style={{ fontSize: 10 }} />}
        onClick={() => void win.minimize()}
      />
      <Button
        type="text"
        className="win-btn"
        aria-label={maximized ? "Restore" : "Maximize"}
        title={maximized ? "Restore" : "Maximize"}
        icon={
          maximized ? (
            <RestoreOutlined style={{ fontSize: 10 }} />
          ) : (
            <BorderOutlined style={{ fontSize: 10 }} />
          )
        }
        onClick={() => void win.toggleMaximize()}
      />
      <Button
        type="text"
        className="win-btn close"
        aria-label="Close"
        title="Close"
        icon={<CloseOutlined style={{ fontSize: 10 }} />}
        onClick={() => void win.close()}
      />
    </div>
  );
}

function CommandButton() {
  const togglePalette = useCommandPaletteStore((state) => state.togglePalette);
  return (
    <Tooltip title="Command palette (F1)">
      <Button
        type="text"
        size="small"
        aria-label="Command palette"
        icon={<CommandOutlined />}
        onClick={togglePalette}
      />
    </Tooltip>
  );
}

function EndpointDropUp({ children, header }: { children: ReactNode; header: ReactNode }) {
  const navigate = useNavigate();
  const { options, value, switchTo, onDropdownOpenChange } = useEndpointSwitcher();

  return (
    <Dropdown
      trigger={["click"]}
      placement="topRight"
      popupRender={(menu) => (
        <div className="endpoint-dropup">
          {header}
          {menu}
        </div>
      )}
      onOpenChange={onDropdownOpenChange}
      menu={{
        selectable: true,
        selectedKeys: value ? [value] : [],
        items: [
          ...options.map((opt) => ({
            key: opt.value,
            label: (
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6, maxWidth: 420 }}>
                <ConnectionDot reachable={opt.reachable} />
                <span>{opt.name}</span>
                <span className="dim">·</span>
                <span className="mono" style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                  {opt.host}
                </span>
              </span>
            ),
          })),
          { type: "divider" as const },
          { key: "__settings", label: "Manage endpoints…", icon: <SettingOutlined /> },
        ],
        onClick: ({ key }) => {
          if (key === "__settings") navigate("/settings");
          else if (key !== value) switchTo(key);
        },
      }}
    >
      {children}
    </Dropdown>
  );
}

function ClusterDropUp() {
  const navigate = useNavigate();
  const { options, value, selected, switchTo, onDropdownOpenChange, status } = useClusterSwitcher();
  const pending = useClusterLifecycleStore((state) => state.pending);
  const run = useClusterLifecycleStore((state) => state.run);
  const cancel = useClusterLifecycleStore((state) => state.cancel);

  const reachable = status.data?.state === "connected";
  const cluster = selected?.cluster ?? null;
  const label = selected?.name ?? "No cluster";
  const busy = pending !== null && pending.id === value;

  return (
    <>
      <Dropdown
        trigger={["click"]}
        placement="topRight"
        popupRender={(menu) => (
          <div className="endpoint-dropup">
            <div className="endpoint-dropup-header">
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <ConnectionDot reachable={reachable} busy={busy} />
                <span style={{ color: "var(--paper)", flex: 1, minWidth: 0 }}>{label}</span>
                {reachable && status.data?.version ? (
                  <span className="mono dim">{status.data.version}</span>
                ) : null}
              </div>
              {selected ? (
                <div className="mono dim" style={{ overflowWrap: "anywhere" }}>
                  {selected.endpoint || "no endpoint yet"}
                </div>
              ) : null}
              {cluster?.source === "wsl" ? <div className="mono dim">WSL · {cluster.distro}</div> : null}
              {selected && !reachable && !busy && status.data ? (
                <div className="ping-bad">{status.data.message ?? "Not reachable"}</div>
              ) : null}
            </div>
            {menu}
          </div>
        )}
        onOpenChange={onDropdownOpenChange}
        menu={{
          selectable: true,
          selectedKeys: value ? [value] : [],
          items: [
            ...options.map((opt) => ({
              key: opt.value,
              label: (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6, maxWidth: 420 }}>
                  <ConnectionDot reachable={opt.reachable} busy={pending?.id === opt.value} />
                  <span>{opt.name}</span>
                  {opt.cluster?.source === "wsl" ? <span className="dim">· {opt.cluster.distro}</span> : null}
                  <span className="dim">·</span>
                  <span className="mono" style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                    {opt.endpoint || "—"}
                  </span>
                </span>
              ),
            })),
            ...(options.length > 0 ? [{ type: "divider" as const }] : []),
            ...(cluster?.profile
              ? [
                  {
                    key: "__start",
                    label: "Start cluster",
                    icon: <PlayCircleOutlined />,
                    disabled: reachable || pending !== null,
                  },
                  {
                    key: "__stop",
                    label: "Stop cluster",
                    icon: <PauseCircleOutlined />,
                    disabled: !reachable || pending !== null,
                  },
                  { type: "divider" as const },
                ]
              : []),
            ...(pending
              ? [
                  {
                    key: "__cancel",
                    label: `Cancel ${pending.action} of "${pending.name}"`,
                    icon: <StopOutlined />,
                  },
                  { type: "divider" as const },
                ]
              : []),
            { key: "__settings", label: "Manage clusters…", icon: <SettingOutlined /> },
          ],
          onClick: ({ key }) => {
            if (key === "__settings") navigate("/settings");
            else if (key === "__cancel") cancel();
            else if (key === "__start" || key === "__stop") {
              if (cluster?.profile) {
                run(cluster, key === "__start" ? "start" : "stop");
              }
            } else if (key !== value) switchTo(key);
          },
        }}
      >
        <button
          type="button"
          className="mono statusbar-endpoint statusbar-endpoint-switch"
          title="Switch Kubernetes cluster"
        >
          {busy ? (
            <Spin size="small" style={{ flex: "0 0 auto" }} />
          ) : (
            <KubernetesGlyph
              style={{
                fontSize: 12,
                display: "block",
                flex: "0 0 auto",
                // Same at-a-glance language as the Docker whale: dimmed
                // when the selected cluster is not reachable.
                filter: reachable ? undefined : "grayscale(1) opacity(0.55)",
              }}
            />
          )}
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label}</span>
          <DownOutlined style={{ fontSize: 8, flex: "0 0 auto", transform: "rotate(180deg)" }} />
        </button>
      </Dropdown>
    </>
  );
}

export default function MainLayout() {
  const location = useLocation();
  const [setupOpen, setSetupOpen] = useState(false);

  // Keep the native close handler in sync with the stored preference: hide
  // to the tray, or let the close exit the app.
  const closeToTray = usePreferencesStore((state) => state.system.closeToTray);
  useEffect(() => {
    void setCloseToTray(closeToTray).catch(() => {});
  }, [closeToTray]);

  const {
    data: status,
    isError,
    refetch,
  } = useQuery({
    queryKey: queryKeys.status(),
    queryFn: getDockerStatus,
    refetchInterval: 10_000,
  });

  const standby = isError || (status != null && status.state === "standby");
  // Preferences hosts the backend switcher, so it must stay reachable while
  // Docker is down. The Kubernetes workspace is cluster-scoped too — it must
  // not be hidden behind the Docker engine's standby screen.
  const section = `/${location.pathname.split("/")[1] ?? ""}`;
  const preferences = section === "/settings";
  const appScoped = preferences || section === "/kubernetes";
  const showStandby = standby && !appScoped;
  const showSpinner = status == null && !appScoped;

  // The settings dropdown can pick an endpoint whose engine is down; the
  // session then targets the pick in standby. The bar shows the pick and,
  // while a switch is in flight, whether the session has caught up with it.
  const selected = useConnectionStore((state) => state.selection);
  const shownEndpoint = selected?.endpoint ?? status?.endpoint ?? null;
  const linked = selected == null || selected.endpoint === status?.endpoint;
  const connected = linked && status?.state === "connected";
  // Linked: the live engine's own OS names it. Otherwise echo the dropdown
  // label the user picked.
  const shownName = shownEndpoint
    ? linked
      ? endpointOrigin(shownEndpoint, status?.os)
      : (selected?.name ?? endpointOrigin(shownEndpoint))
    : null;
  const endpointLabel = shownName ?? "connecting…";
  useDockerEvents(preferences);
  // Suppress WebView2's native browser find bar on every route; mounted search inputs
  // register their own `Mod+F` handler via `useSearchHotkey`.
  useHotkey("Mod+F", () => {}, {
    requireReset: true,
    conflictBehavior: "allow",
    stopPropagation: false,
  });
  useEffect(() => {
    // Suppress WebView2's native context menu outside text fields; row menus handle their own.
    const suppress = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest("input, textarea, [contenteditable]"))
        return;
      event.preventDefault();
    };
    document.addEventListener("contextmenu", suppress);
    return () => document.removeEventListener("contextmenu", suppress);
  }, []);

  const nav = useMemo(
    () =>
      NAV.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.key}
            to={item.key}
            className={({ isActive }) => `nav-item${isActive ? " active" : ""}`}
          >
            {({ isActive }) => (
              <>
                <Icon style={{ fontSize: 14, color: isActive ? "var(--lime)" : "var(--ash)" }} />
                <span style={{ flex: 1 }}>{item.label}</span>
              </>
            )}
          </NavLink>
        );
      }),
    [],
  );

  return (
    <HotkeysProvider>
      <CommandPalette />
      <div className="app-shell">
        <UpdateNotifier />
        <ClusterLifecycleNotifier />
        <EngineSetupWizard open={setupOpen} onClose={() => setSetupOpen(false)} />
        <header className="topbar" data-tauri-drag-region>
          <div className="topbar-brand" data-tauri-drag-region>
            <Glyph />
          </div>
          <div className="topbar-right" data-tauri-drag-region>
            <CommandButton />
            <WindowControls />
          </div>
        </header>

        <aside className="side">{nav}</aside>

        <main className="main">
          <div className="main-body">
            {showStandby ? (
              <div style={{ display: "flex", justifyContent: "center", paddingTop: 80 }}>
                <Result
                  status="warning"
                  title="Container engine not reachable"
                  subTitle={
                    status?.message ??
                    "No Docker-compatible engine is running. Install a backend-only engine, or retry if it is starting up."
                  }
                  extra={
                    <div style={{ display: "flex", gap: 8, justifyContent: "center" }}>
                      <Button type="primary" onClick={() => setSetupOpen(true)}>
                        Set up container engine
                      </Button>
                      <Button icon={<ReloadOutlined />} onClick={() => void refetch()}>
                        Retry now
                      </Button>
                    </div>
                  }
                />
              </div>
            ) : showSpinner ? (
              <div style={{ display: "flex", justifyContent: "center", paddingTop: 120 }}>
                <Spin />
              </div>
            ) : (
              // Remount pages on endpoint switch so open streams restart
              // against the new engine.
              <PageTransition scope={status?.endpoint ?? ""} />
            )}
          </div>
        </main>

        <footer className="statusbar">
          <div className="statusbar-item">
            {status && shownEndpoint ? (
              <EndpointDropUp
                header={
                  <div className="endpoint-dropup-header">
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <ConnectionDot reachable={connected} />
                      <span style={{ color: "var(--paper)", flex: 1, minWidth: 0 }}>{endpointLabel}</span>
                    </div>
                    <div className="mono dim" style={{ overflowWrap: "anywhere" }}>
                      {shownEndpoint}
                    </div>
                    {connected ? (
                      <div className="mono dim">
                        Engine {status.engineVersion ?? "—"} · API {status.apiVersion ?? "—"} ·{" "}
                        {status.os ?? "—"}/{status.arch ?? "—"}
                      </div>
                    ) : linked ? (
                      <div className="ping-bad" style={{ textTransform: "capitalize" }}>
                        {status.message ?? status.state}
                      </div>
                    ) : (
                      <div className="ping-bad">
                        Not connected · session is on {endpointOrigin(status.endpoint, status.os)}
                      </div>
                    )}
                  </div>
                }
              >
                <button
                  type="button"
                  className="mono statusbar-endpoint statusbar-endpoint-switch"
                  title="Switch endpoint"
                >
                  <img
                    src={whale}
                    alt=""
                    aria-hidden="true"
                    style={{
                      width: 12,
                      height: 12,
                      display: "block",
                      flex: "0 0 auto",
                      filter: connected ? undefined : "grayscale(1) opacity(0.55)",
                    }}
                  />
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {endpointLabel}
                  </span>
                  <DownOutlined style={{ fontSize: 8, flex: "0 0 auto", transform: "rotate(180deg)" }} />
                </button>
              </EndpointDropUp>
            ) : (
              <span className="mono statusbar-endpoint">
                <img
                  src={whale}
                  alt=""
                  aria-hidden="true"
                  style={{
                    width: 12,
                    height: 12,
                    display: "block",
                    flex: "0 0 auto",
                    filter: connected ? undefined : "grayscale(1) opacity(0.55)",
                  }}
                />
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {endpointLabel}
                </span>
              </span>
            )}
          </div>
          <div className="statusbar-item">
            <ClusterDropUp />
          </div>
        </footer>
      </div>
    </HotkeysProvider>
  );
}
