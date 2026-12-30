import { clearMocks } from "@tauri-apps/api/mocks";
import { Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "vitest-browser-react";
import { findPageCommand, getPageCommand } from "../../../test/commands";
import { setupIpcMock } from "../../../test/ipc";
import { renderWithProviders } from "../../../test/render";
import { resetCommandPaletteStore } from "../../../test/stores";
import ContainerDetailPage from "./ContainerDetailPage";

function makeInspect(overrides: Record<string, unknown> = {}) {
  return {
    Id: "ctr-1",
    Name: "/web",
    Image: "sha256:image-1",
    Created: "2026-12-25T10:00:00Z",
    RestartCount: 0,
    State: {
      Status: "running",
      Running: true,
      Paused: false,
      StartedAt: "2026-12-25T10:00:00Z",
      FinishedAt: "0001-01-01T00:00:00Z",
      ExitCode: 0,
    },
    Config: {
      Image: "nginx:1.27",
      Env: [],
      Cmd: ["nginx"],
      Entrypoint: [],
      Labels: {},
      User: "",
      WorkingDir: "/",
    },
    HostConfig: {
      RestartPolicy: { Name: "no" },
      LogConfig: { Type: "json-file" },
    },
    NetworkSettings: { Networks: {}, Ports: {} },
    Mounts: [],
    ...overrides,
  };
}

function setupDetailIpc(inspect: Record<string, unknown>) {
  return setupIpcMock({
    inspect_container: inspect,
    inspect_image: {
      Id: "sha256:image-1",
      RepoTags: ["nginx:1.27"],
      Created: "2026-12-25T10:00:00Z",
      Size: 42,
      Config: { Env: [], Labels: {}, Cmd: [], Entrypoint: [] },
    },
    metrics_latest: [],
    stream_container_logs: () => undefined,
    stop_stream: () => undefined,
    container_action: () => undefined,
  });
}

async function renderDetail() {
  return renderWithProviders(
    <Routes>
      <Route path="/containers/:id" element={<ContainerDetailPage />} />
    </Routes>,
    { initialEntries: ["/containers/ctr-1"] },
  );
}

describe("ContainerDetailPage commands", () => {
  beforeEach(() => {
    clearMocks();
    resetCommandPaletteStore();
  });

  afterEach(async () => {
    await cleanup();
    clearMocks();
    resetCommandPaletteStore();
    vi.restoreAllMocks();
  });

  it("registers running-state actions, tabs, and log commands with context", async () => {
    const ipc = setupDetailIpc(makeInspect());
    await renderDetail();

    await expect.poll(() => findPageCommand("container.pause")?.disabled).toBe(false);
    expect(getPageCommand("container.start").disabled).toBe(true);
    expect(getPageCommand("container.pause").disabled).toBe(false);
    expect(getPageCommand("container.unpause").disabled).toBe(true);
    expect(getPageCommand("container.restart").disabled).toBe(false);
    expect(getPageCommand("container.stop").disabled).toBe(false);
    expect(getPageCommand("container.kill").disabled).toBe(false);
    expect(getPageCommand("container.tab.logs").badge).toBe("current");
    expect(getPageCommand("container.tab.info").badge).toBeUndefined();

    const follow = getPageCommand("container.logs.toggle-follow");
    expect(follow.label).toBe("Pause log following");
    void follow.action();
    await expect
      .poll(() => getPageCommand("container.logs.toggle-follow").label)
      .toBe("Resume log following");
    expect(getPageCommand("container.logs.toggle-follow").badge).toBe("paused");

    void getPageCommand("container.pause").action();
    await expect
      .poll(() => ipc.callsFor("container_action"))
      .toContainEqual({ cmd: "container_action", args: { id: "ctr-1", action: "pause" } });

    void getPageCommand("container.tab.info").action();
    await expect.poll(() => getPageCommand("container.tab.info").badge).toBe("current");
    expect(getPageCommand("container.tab.logs").badge).toBeUndefined();
  });

  it("enables start and disables live actions for a stopped container", async () => {
    const ipc = setupDetailIpc(
      makeInspect({
        State: {
          Status: "exited",
          Running: false,
          Paused: false,
          StartedAt: "2026-12-25T10:00:00Z",
          FinishedAt: "2026-12-25T10:05:00Z",
          ExitCode: 0,
        },
      }),
    );
    await renderDetail();

    await expect.poll(() => findPageCommand("container.start")?.disabled).toBe(false);
    expect(getPageCommand("container.pause").disabled).toBe(true);
    expect(getPageCommand("container.unpause").disabled).toBe(true);
    expect(getPageCommand("container.restart").disabled).toBe(true);
    expect(getPageCommand("container.stop").disabled).toBe(true);
    expect(getPageCommand("container.kill").disabled).toBe(true);

    void getPageCommand("container.start").action();
    await expect
      .poll(() => ipc.callsFor("container_action"))
      .toContainEqual({ cmd: "container_action", args: { id: "ctr-1", action: "start" } });
  });
});
