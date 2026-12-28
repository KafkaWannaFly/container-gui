import type { Channel } from "@tauri-apps/api/core";
import { clearMocks } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";
import { useConnectionStore } from "../stores/connectionStore";
import { makeEnvironmentReport, makeMinimalEnvironmentReport } from "../test/fixtures/docker";
import { type ChannelDriver, createChannelDriver, setupIpcMock } from "../test/ipc";
import { renderWithProviders } from "../test/render";
import { resetConnectionStore } from "../test/stores";
import type { InstallEvent, InstallRequest } from "../types/docker";
import EngineSetupWizard from "./EngineSetupWizard";

interface CapturedInstallStream {
  streamId: string;
  request: InstallRequest;
  driver: ChannelDriver<InstallEvent>;
}

describe("EngineSetupWizard", () => {
  beforeEach(() => {
    resetConnectionStore();
  });

  afterEach(async () => {
    await cleanup();
    clearMocks();
    resetConnectionStore();
    vi.restoreAllMocks();
  });

  it("renders nothing and does not query environment when closed", async () => {
    const ipc = setupIpcMock(() => makeEnvironmentReport());
    const onClose = vi.fn<() => void>();

    const screen = await renderWithProviders(<EngineSetupWizard open={false} onClose={onClose} />);

    await expect.element(screen.getByText("Set up container engine")).not.toBeInTheDocument();
    expect(ipc.callsFor("environment_report")).toHaveLength(0);
  });

  describe("Step 0: Check system & EnvironmentReport rendering", () => {
    it("renders a full EnvironmentReport and enables Continue", async () => {
      setupIpcMock((cmd) => {
        if (cmd === "environment_report") return makeEnvironmentReport();
        return undefined;
      });
      const onClose = vi.fn<() => void>();

      const screen = await renderWithProviders(<EngineSetupWizard open onClose={onClose} />);

      await expect.element(screen.getByText("Set up container engine")).toBeVisible();
      await expect.element(screen.getByText("enabled in firmware")).toBeVisible();
      await expect.element(screen.getByText("installed · default version 2")).toBeVisible();
      await expect.element(screen.getByText("Ubuntu (docker installed)")).toBeVisible();
      await expect.element(screen.getByText("28.1.0")).toBeVisible();
      await expect.element(screen.getByText("5.4.0 · 1 machine(s)")).toBeVisible();
      await expect.element(screen.getByText(/winget/i)).not.toBeInTheDocument();
      await expect.element(screen.getByRole("button", { name: "Continue" })).toBeEnabled();

      await screen.getByRole("button", { name: "Cancel" }).click();
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("shows WSL2 warning and disables Continue on minimal report, then enables after Re-check", async () => {
      let wslReady = false;
      const ipc = setupIpcMock((cmd) => {
        if (cmd === "environment_report") {
          return wslReady ? makeEnvironmentReport() : makeMinimalEnvironmentReport();
        }
        return undefined;
      });

      const screen = await renderWithProviders(<EngineSetupWizard open onClose={() => {}} />);

      await expect.element(screen.getByText("WSL2 is required")).toBeVisible();
      await expect.element(screen.getByText("unknown")).toBeVisible();
      await expect.element(screen.getByText("not installed")).toBeVisible();
      await expect
        .element(screen.getByText("not detected — Podman install may need a manual CLI"))
        .toBeVisible();
      await expect.element(screen.getByRole("button", { name: "Continue" })).toBeDisabled();

      wslReady = true;
      await screen.getByRole("button", { name: /Re-check/i }).click();

      await expect.element(screen.getByText("installed · default version 2")).toBeVisible();
      await expect.element(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
      expect(ipc.callsFor("environment_report")).toHaveLength(2);
    });

    it("shows virtualization error alert and disables Continue when virtualization is false", async () => {
      setupIpcMock((cmd) => {
        if (cmd === "environment_report") {
          return makeEnvironmentReport({ virtualization: false });
        }
        return undefined;
      });

      const screen = await renderWithProviders(<EngineSetupWizard open onClose={() => {}} />);

      await expect.element(screen.getByText("Virtualization is disabled")).toBeVisible();
      await expect.element(screen.getByText("disabled — required for WSL2")).toBeVisible();
      await expect.element(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    });
  });

  describe("full step flow, engine choice, and Channel streaming", () => {
    it("completes a Podman install from Check system -> Choose engine -> Install -> Ready and opens Containers", async () => {
      let captured: CapturedInstallStream | null = null;
      const ipc = setupIpcMock((cmd, args) => {
        if (cmd === "environment_report") return makeEnvironmentReport();
        if (cmd === "install_engine") {
          const channel = args?.onEvent as Channel<InstallEvent>;
          captured = {
            streamId: String(args?.streamId),
            request: args?.request as InstallRequest,
            driver: createChannelDriver(channel),
          };
          return new Promise(() => {});
        }
        if (cmd === "stop_stream") return null;
        return undefined;
      });

      useConnectionStore.getState().select({ endpoint: "tcp://stale:2375", name: "Stale" });
      const onClose = vi.fn<() => void>();
      const screen = await renderWithProviders(<EngineSetupWizard open onClose={onClose} />, {
        initialEntries: ["/settings"],
        locationProbe: true,
      });

      // Step 0 -> Step 1
      await screen.getByRole("button", { name: "Continue" }).click();
      await expect.element(screen.getByRole("button", { name: "Install Podman" })).toBeVisible();

      // Step 1 -> Step 2 (Podman default)
      await screen.getByRole("button", { name: "Install Podman" }).click();
      const machineInput = screen.getByRole("textbox");
      await expect.element(machineInput).toHaveValue("podman-machine-default");

      // Customize machine name and switch to Rootful
      await userEvent.fill(machineInput, "podman-dev");
      await screen.getByText("Rootful").click();
      await expect
        .element(screen.getByText("Rootful: needed for ports below 1024 and some bind mounts."))
        .toBeVisible();

      // Begin install
      await screen.getByRole("button", { name: /Begin install/i }).click();
      await expect.element(screen.getByText("Install Podman CLI")).toBeVisible();
      await expect.element(screen.getByRole("button", { name: /Cancel install/i })).toBeVisible();

      expect(ipc.callsFor("install_engine")).toHaveLength(1);
      expect(captured).not.toBeNull();
      const stream = captured as unknown as CapturedInstallStream;
      expect(stream.request).toEqual({
        engine: "podman",
        unitName: "podman-dev",
        target: null,
        rootless: false,
        cpus: 2,
        memoryMib: 2048,
        diskGib: 100,
      });

      // Push streamed Channel events: phase, download (known + unknown total), lines (stdout + stderr)
      stream.driver.send({ kind: "phase", index: 0, total: 4, name: "Install Podman CLI" });
      stream.driver.send({ kind: "download", bytes: 1_048_576, totalBytes: 4_194_304 });
      await expect.element(screen.getByText("Downloading… 1.0 / 4.2 MB")).toBeVisible();

      stream.driver.send({ kind: "download", bytes: 100_000, totalBytes: null });
      await expect.element(screen.getByText("Downloading… 0.1 MB")).toBeVisible();

      stream.driver.send({ kind: "line", stream: "stdout", text: "Installing Podman CLI..." });
      stream.driver.send({ kind: "line", stream: "stderr", text: "Warning: retrying mirror" });
      await expect.element(screen.getByText("Installing Podman CLI...")).toBeVisible();
      await expect.element(screen.getByText("Warning: retrying mirror")).toBeVisible();

      // Advance phase clears download banner
      stream.driver.send({ kind: "phase", index: 2, total: 4, name: "Start machine" });
      await expect.element(screen.getByText(/Downloading…/)).not.toBeInTheDocument();

      // Complete install -> Step 3 Ready
      stream.driver.send({ kind: "end", error: null, unitName: "podman-dev" });
      stream.driver.end();

      await expect.element(screen.getByText("Engine ready")).toBeVisible();
      await expect
        .element(screen.getByText("Podman is installed and Container GUI is connected."))
        .toBeVisible();
      await expect.element(screen.getByText("Machine: podman-dev")).toBeVisible();
      await expect.element(screen.getByText("npipe:////./pipe/docker_engine")).toBeVisible();
      expect(useConnectionStore.getState().selection).toBeNull();

      // Open Containers closes wizard and navigates to /containers
      await screen.getByRole("button", { name: /Open Containers/i }).click();
      expect(onClose).toHaveBeenCalledTimes(1);
      await expect.element(screen.getByTestId("test-location")).toHaveTextContent("/containers");
    });

    it("lets the user choose Docker Engine (WSL) with an existing distro and resolves unitName on completion", async () => {
      let captured: CapturedInstallStream | null = null;
      setupIpcMock((cmd, args) => {
        if (cmd === "environment_report") {
          return makeEnvironmentReport({
            wsl: {
              installed: true,
              defaultVersion: 2,
              distros: [
                { name: "Ubuntu", state: "Running", version: 2, hasDocker: true },
                { name: "LegacyDistro", state: "Stopped", version: 1, hasDocker: false },
                { name: "docker-desktop", state: "Stopped", version: 2, hasDocker: true },
              ],
              installables: ["Ubuntu", "Ubuntu-24.04", "Debian"],
            },
          });
        }
        if (cmd === "install_engine") {
          captured = {
            streamId: String(args?.streamId),
            request: args?.request as InstallRequest,
            driver: createChannelDriver(args?.onEvent as Channel<InstallEvent>),
          };
          return new Promise(() => {});
        }
        return undefined;
      });

      const screen = await renderWithProviders(<EngineSetupWizard open onClose={() => {}} />);

      await screen.getByRole("button", { name: "Continue" }).click();
      await screen.getByText("Docker Engine (WSL)").click();
      await expect.element(screen.getByRole("button", { name: "Install Docker Engine" })).toBeVisible();
      await expect.element(screen.getByText("Install into")).toBeVisible();

      // Open the AntD Select dropdown and verify filtering + options, then choose existing Ubuntu
      await screen.getByRole("combobox").click();
      await expect.element(page.getByText("Ubuntu-24.04")).toBeVisible();
      await expect.element(page.getByText("WSL 1 · unsupported")).toBeVisible();
      await expect.element(page.getByText("docker-desktop")).not.toBeInTheDocument();

      await page.getByText("running · WSL2").click();
      await expect
        .element(
          screen.getByText(
            "Installs the real Docker daemon into 'Ubuntu'. No GUI, no Docker Desktop license.",
          ),
        )
        .toBeVisible();

      // Step 2: Docker WSL config
      await screen.getByRole("button", { name: "Install Docker Engine" }).click();
      await expect.element(screen.getByText("Docker already installed")).toBeVisible();
      await expect.element(screen.getByText("root in WSL · isolated")).toBeVisible();

      await screen.getByRole("button", { name: /Begin install/i }).click();
      expect(captured).not.toBeNull();
      const stream = captured as unknown as CapturedInstallStream;
      expect(stream.request).toEqual({
        engine: "dockerWsl",
        unitName: "Ubuntu",
        target: { kind: "existing", name: "Ubuntu" },
        rootless: true,
        cpus: 2,
        memoryMib: 2048,
        diskGib: 100,
      });

      stream.driver.send({ kind: "end", error: null, unitName: "Ubuntu" });
      await expect.element(screen.getByText("Engine ready")).toBeVisible();
      await expect.element(screen.getByText("Distribution: Ubuntu")).toBeVisible();
      await expect.element(screen.getByText("tcp://127.0.0.1:2375")).toBeVisible();
    });

    it("warns and does not start install when Podman machine name is blank", async () => {
      const ipc = setupIpcMock((cmd) => {
        if (cmd === "environment_report") return makeEnvironmentReport();
        return undefined;
      });

      const screen = await renderWithProviders(<EngineSetupWizard open onClose={() => {}} />);
      await screen.getByRole("button", { name: "Continue" }).click();
      await screen.getByRole("button", { name: "Install Podman" }).click();

      const machineInput = screen.getByRole("textbox");
      await userEvent.fill(machineInput, "   ");
      await screen.getByRole("button", { name: /Begin install/i }).click();

      await expect.element(page.getByText("Give the machine/distribution a name first.")).toBeVisible();
      expect(ipc.callsFor("install_engine")).toHaveLength(0);
    });
  });

  describe("error states, retry, cancel, and close disposal", () => {
    it("shows install error alert on end-with-error event and allows retrying", async () => {
      const streams: CapturedInstallStream[] = [];
      setupIpcMock((cmd, args) => {
        if (cmd === "environment_report") return makeEnvironmentReport();
        if (cmd === "install_engine") {
          streams.push({
            streamId: String(args?.streamId),
            request: args?.request as InstallRequest,
            driver: createChannelDriver(args?.onEvent as Channel<InstallEvent>),
          });
          return new Promise(() => {});
        }
        return undefined;
      });

      const screen = await renderWithProviders(<EngineSetupWizard open onClose={() => {}} />);
      await screen.getByRole("button", { name: "Continue" }).click();
      await screen.getByRole("button", { name: "Install Podman" }).click();
      await screen.getByRole("button", { name: /Begin install/i }).click();

      expect(streams).toHaveLength(1);
      streams[0]?.driver.send({ kind: "end", error: "WSL import failed", unitName: null });

      await expect.element(screen.getByText("Install failed")).toBeVisible();
      await expect.element(screen.getByText("WSL import failed")).toBeVisible();
      await expect.element(screen.getByRole("button", { name: /Retry install/i })).toBeVisible();

      // Retry starts a fresh stream and succeeds
      await screen.getByRole("button", { name: /Retry install/i }).click();
      expect(streams).toHaveLength(2);
      streams[1]?.driver.send({ kind: "end", error: null, unitName: "podman-machine-default" });

      await expect.element(screen.getByText("Engine ready")).toBeVisible();
    });

    it("shows install error alert when the install_engine IPC invoke rejects", async () => {
      setupIpcMock((cmd) => {
        if (cmd === "environment_report") return makeEnvironmentReport();
        if (cmd === "install_engine") return Promise.reject({ kind: "Io", message: "Backend unavailable" });
        return undefined;
      });

      const screen = await renderWithProviders(<EngineSetupWizard open onClose={() => {}} />);
      await screen.getByRole("button", { name: "Continue" }).click();
      await screen.getByRole("button", { name: "Install Podman" }).click();
      await screen.getByRole("button", { name: /Begin install/i }).click();

      await expect.element(screen.getByText("Install failed")).toBeVisible();
      await expect.element(screen.getByText("Backend unavailable")).toBeVisible();
    });

    it("disposes the stream via stop_stream when clicking Cancel install", async () => {
      let activeStreamId = "";
      const ipc = setupIpcMock((cmd, args) => {
        if (cmd === "environment_report") return makeEnvironmentReport();
        if (cmd === "install_engine") {
          activeStreamId = String(args?.streamId);
          return new Promise(() => {});
        }
        if (cmd === "stop_stream") return null;
        return undefined;
      });

      const screen = await renderWithProviders(<EngineSetupWizard open onClose={() => {}} />);
      await screen.getByRole("button", { name: "Continue" }).click();
      await screen.getByRole("button", { name: "Install Podman" }).click();
      await screen.getByRole("button", { name: /Begin install/i }).click();

      await screen.getByRole("button", { name: /Cancel install/i }).click();

      await expect.element(screen.getByRole("button", { name: /Begin install/i })).toBeVisible();
      expect(ipc.callsFor("stop_stream").map((c) => c.args)).toEqual([{ streamId: activeStreamId }]);
    });

    it("confirms before closing mid-install and disposes the stream only when Stop install is confirmed", async () => {
      let activeStreamId = "";
      const ipc = setupIpcMock((cmd, args) => {
        if (cmd === "environment_report") return makeEnvironmentReport();
        if (cmd === "install_engine") {
          activeStreamId = String(args?.streamId);
          return new Promise(() => {});
        }
        if (cmd === "stop_stream") return null;
        return undefined;
      });

      const onClose = vi.fn<() => void>();
      const screen = await renderWithProviders(<EngineSetupWizard open onClose={onClose} />);
      await screen.getByRole("button", { name: "Continue" }).click();
      await screen.getByRole("button", { name: "Install Podman" }).click();
      await screen.getByRole("button", { name: /Begin install/i }).click();

      // Click modal close button -> confirmation dialog appears
      await screen.getByRole("button", { name: "Close" }).click();
      await expect.element(page.getByText("Closing stops the install that is in progress.")).toBeVisible();

      // Keep installing -> stream stays alive and wizard stays open
      await page.getByRole("button", { name: "Keep installing" }).click();
      expect(ipc.callsFor("stop_stream")).toHaveLength(0);
      expect(onClose).not.toHaveBeenCalled();

      // Close again and confirm Stop install -> stop_stream + onClose
      await screen.getByRole("button", { name: "Close" }).click();
      await page.getByRole("button", { name: "Stop install" }).click();
      expect(ipc.callsFor("stop_stream").map((c) => c.args)).toEqual([{ streamId: activeStreamId }]);
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("disposes the active install stream when the wizard unmounts (open becomes false)", async () => {
      let activeStreamId = "";
      const ipc = setupIpcMock((cmd, args) => {
        if (cmd === "environment_report") return makeEnvironmentReport();
        if (cmd === "install_engine") {
          activeStreamId = String(args?.streamId);
          return new Promise(() => {});
        }
        if (cmd === "stop_stream") return null;
        return undefined;
      });

      const screen = await renderWithProviders(<EngineSetupWizard open onClose={() => {}} />);
      await screen.getByRole("button", { name: "Continue" }).click();
      await screen.getByRole("button", { name: "Install Podman" }).click();
      await screen.getByRole("button", { name: /Begin install/i }).click();

      await screen.rerender(<EngineSetupWizard open={false} onClose={() => {}} />);
      expect(ipc.callsFor("stop_stream").map((c) => c.args)).toEqual([{ streamId: activeStreamId }]);
    });
  });
});
