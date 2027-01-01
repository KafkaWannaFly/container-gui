import { HotkeysProvider, useHotkey } from "@tanstack/react-hotkeys";
import { useQuery } from "@tanstack/react-query";
import { Spin } from "antd";
import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { AppErrorBoundary, SilentErrorBoundary } from "../components/boundaries";
import ClusterLifecycleNotifier from "../components/ClusterLifecycleNotifier";
import CommandPalette from "../components/CommandPalette";
import EngineSetupWizard from "../components/EngineSetupWizard";
import { CloudDownloadOutlined, ReloadOutlined } from "../components/icons";
import PageTransition from "../components/PageTransition";
import { Glyph } from "../components/ui";
import UpdateNotifier from "../components/UpdateNotifier";
import { useDockerEvents } from "../hooks/useDockerEvents";
import { usePageCommands } from "../hooks/usePageCommands";
import { endpointOrigin } from "../lib/endpointOrigin";
import { queryKeys } from "../lib/queryClient";
import { getDockerStatus, setCloseToTray } from "../services/tauriApi";
import { useConnectionStore } from "../stores/connectionStore";
import { usePreferencesStore } from "../stores/preferencesStore";
import CommandButton from "./mainLayout/CommandButton";
import SideNav from "./mainLayout/SideNav";
import StandbyScreen from "./mainLayout/StandbyScreen";
import StatusBar from "./mainLayout/StatusBar";
import WindowControls from "./mainLayout/WindowControls";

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
  const appScoped = preferences || section === "/kubernetes" || section === "/logs" || section === "/dev";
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

  usePageCommands([
    {
      id: "app.engine-setup",
      group: "Application",
      label: "Open container engine setup",
      keywords: "setup install engine docker podman wizard connection",
      icon: <CloudDownloadOutlined />,
      badge: standby ? "engine offline" : undefined,
      action: () => setSetupOpen(true),
    },
    {
      id: "app.retry-engine",
      group: "Application",
      label: "Retry container engine connection",
      keywords: "retry reconnect refresh engine docker status",
      icon: <ReloadOutlined />,
      disabled: !standby,
      action: () => void refetch(),
    },
  ]);

  return (
    <HotkeysProvider>
      <SilentErrorBoundary scope="CommandPalette">
        <CommandPalette />
      </SilentErrorBoundary>
      <div className="app-shell">
        <SilentErrorBoundary scope="UpdateNotifier">
          <UpdateNotifier />
        </SilentErrorBoundary>
        <SilentErrorBoundary scope="ClusterLifecycleNotifier">
          <ClusterLifecycleNotifier />
        </SilentErrorBoundary>
        <SilentErrorBoundary scope="EngineSetupWizard">
          <EngineSetupWizard open={setupOpen} onClose={() => setSetupOpen(false)} />
        </SilentErrorBoundary>
        <header className="topbar" data-tauri-drag-region>
          <div className="topbar-brand" data-tauri-drag-region>
            <Glyph />
          </div>
          <div className="topbar-right" data-tauri-drag-region>
            <CommandButton />
            <WindowControls />
          </div>
        </header>

        <SideNav />

        <main className="main">
          <div className="main-body">
            {showStandby ? (
              <StandbyScreen
                message={status?.message}
                onOpenSetup={() => setSetupOpen(true)}
                onRetry={() => void refetch()}
              />
            ) : showSpinner ? (
              <div style={{ display: "flex", justifyContent: "center", paddingTop: 120 }}>
                <Spin />
              </div>
            ) : (
              // Remount pages on endpoint switch so open streams restart
              // against the new engine.
              <AppErrorBoundary
                variant="page"
                scope="page"
                title="This page encountered an error"
                resetKeys={[location.pathname, status?.endpoint]}
              >
                <PageTransition scope={status?.endpoint ?? ""} />
              </AppErrorBoundary>
            )}
          </div>
        </main>

        <StatusBar
          status={status}
          shownEndpoint={shownEndpoint}
          linked={linked}
          connected={connected}
          endpointLabel={endpointLabel}
        />
      </div>
    </HotkeysProvider>
  );
}
