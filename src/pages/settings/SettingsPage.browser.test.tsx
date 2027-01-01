import { clearMocks } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "vitest-browser-react";
import { page } from "vitest/browser";
import dockerContextFixture from "../../../test-data/ipc/DockerContext.json";
import dockerStatusFixture from "../../../test-data/ipc/DockerStatus.connected.json";
import environmentReportFixture from "../../../test-data/ipc/EnvironmentReport.json";
import kubeClusterFixture from "../../../test-data/ipc/KubeCluster.host.json";
import kubeStatusFixture from "../../../test-data/ipc/KubeStatus.connected.json";
import { useAppearanceStore } from "../../stores/appearanceStore";
import { useKubernetesStore } from "../../stores/kubernetesStore";
import { usePreferencesStore } from "../../stores/preferencesStore";
import { useUpdaterStore } from "../../stores/updaterStore";
import { findPageCommand, getPageCommand } from "../../test/commands";
import { setupIpcMock } from "../../test/ipc";
import { renderWithProviders } from "../../test/render";
import { resetCommandPaletteStore } from "../../test/stores";
import { DEFAULT_ICON_PACK_ID, DEFAULT_THEME_ID } from "../../theme/antdTheme";
import SettingsPage from "./SettingsPage";

function resetStores() {
  useAppearanceStore.setState({ themeId: DEFAULT_THEME_ID, iconPackId: DEFAULT_ICON_PACK_ID });
  usePreferencesStore.setState({
    logs: { stamps: "local", wrap: true, pretty: true, maxStreams: 30 },
  });
  useKubernetesStore.setState({
    selection: null,
    customEndpoints: [],
    removedIds: [],
    wslScanned: false,
    hiddenKinds: null,
    namespaces: {},
  });
  useUpdaterStore.setState({ status: "idle", update: null, percent: null, error: null });
}

describe("SettingsPage commands", () => {
  beforeEach(() => {
    clearMocks();
    resetCommandPaletteStore();
    resetStores();
  });

  afterEach(async () => {
    await cleanup();
    clearMocks();
    resetCommandPaletteStore();
    resetStores();
    vi.restoreAllMocks();
  });

  it("registers section commands with engine, cluster, update, and appearance context", async () => {
    const ipc = setupIpcMock((cmd) => {
      switch (cmd) {
        case "docker_status":
          return dockerStatusFixture;
        case "list_contexts":
          return [dockerContextFixture];
        case "get_installed_endpoint":
          return null;
        case "kubernetes_clusters":
          return [kubeClusterFixture];
        case "kubernetes_probe":
          return kubeStatusFixture;
        case "autostart_enabled":
          return false;
        case "environment_report":
          return environmentReportFixture;
        case "plugin:app|version":
          return "1.5.2";
        case "plugin:app|tauri_version":
          return "2.0.0";
        default:
          return undefined;
      }
    });

    const screen = await renderWithProviders(<SettingsPage />, { initialEntries: ["/settings"] });
    await expect.element(page.getByText("Docker connection")).toBeVisible();
    await expect.poll(() => findPageCommand("settings.docker-scan")?.disabled).toBe(false);

    expect(getPageCommand("settings.engine-setup").disabled).toBeFalsy();
    void getPageCommand("settings.engine-setup").action();
    await expect.element(page.getByRole("dialog")).toBeVisible();

    const contextCalls = ipc.callsFor("list_contexts").length;
    void getPageCommand("settings.docker-scan").action();
    await expect.poll(() => ipc.callsFor("list_contexts").length).toBeGreaterThan(contextCalls);

    await expect.poll(() => findPageCommand("settings.kube-stop")?.disabled).toBe(false);
    expect(getPageCommand("settings.kube-start").disabled).toBe(true);
    expect(getPageCommand("settings.kube-stop").badge).toBe("minikube");
    expect(getPageCommand("settings.kube-cancel").disabled).toBe(true);

    const clusterCalls = ipc.callsFor("kubernetes_clusters").length;
    void getPageCommand("settings.kube-scan").action();
    await expect.poll(() => ipc.callsFor("kubernetes_clusters").length).toBeGreaterThan(clusterCalls);

    useUpdaterStore.setState({
      status: "available",
      update: { version: "9.9.9" } as never,
      percent: null,
      error: null,
    });
    await expect.poll(() => getPageCommand("settings.update").label).toBe("Install update 9.9.9 and restart");
    expect(getPageCommand("settings.update").disabled).toBe(false);

    const themeBefore = useAppearanceStore.getState().themeId;
    const themeCommand = getPageCommand("settings.next-theme");
    expect(themeCommand.label).toMatch(/^Switch theme to /);
    expect(themeCommand.disabled).toBe(false);
    void themeCommand.action();
    expect(useAppearanceStore.getState().themeId).not.toBe(themeBefore);

    expect(getPageCommand("settings.toggle-close-to-tray").label).toMatch(/Hide to tray|Exit when closing/);
    expect(getPageCommand("settings.toggle-autostart").label).toMatch(
      /Launch at system startup|Disable launch/,
    );
    expect(screen.container.textContent).toContain("Appearance");
  });

  it("lets the user set a numeric log stream limit or no limit with a load warning", async () => {
    setupIpcMock((cmd) => {
      switch (cmd) {
        case "docker_status":
          return dockerStatusFixture;
        case "list_contexts":
          return [dockerContextFixture];
        case "get_installed_endpoint":
          return null;
        case "kubernetes_clusters":
          return [kubeClusterFixture];
        case "kubernetes_probe":
          return kubeStatusFixture;
        case "autostart_enabled":
          return false;
        case "environment_report":
          return environmentReportFixture;
        case "plugin:app|version":
          return "1.5.2";
        case "plugin:app|tauri_version":
          return "2.0.0";
        default:
          return undefined;
      }
    });

    await renderWithProviders(<SettingsPage />, { initialEntries: ["/settings"] });

    await expect.element(page.getByText("Log stream limit")).toBeVisible();
    await expect
      .element(page.getByText(/High limits can increase CPU, memory, and network usage/))
      .toBeVisible();
    const numberInput = page.getByRole("spinbutton", { name: "Log stream limit" });
    await expect.element(numberInput).toHaveValue("30");

    await numberInput.fill("45");
    await expect.poll(() => usePreferencesStore.getState().logs.maxStreams).toBe(45);

    const noLimit = page.getByRole("checkbox", { name: "No limit" });
    await noLimit.click();
    await expect.poll(() => usePreferencesStore.getState().logs.maxStreams).toBeNull();
    await expect.element(numberInput).toBeDisabled();
    await expect.element(page.getByText(/can open hundreds of concurrent streams at once/)).toBeVisible();

    await noLimit.click();
    await expect.poll(() => usePreferencesStore.getState().logs.maxStreams).toBe(45);
    await expect.element(numberInput).toBeEnabled();
  });
});
