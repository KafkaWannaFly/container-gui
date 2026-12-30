import { clearMocks } from "@tauri-apps/api/mocks";
import { Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "vitest-browser-react";
import composeProjectFixture from "../../../../test-data/ipc/ComposeProject.json";
import composeRunFixture from "../../../../test-data/ipc/ComposeRun.json";
import { findPageCommand, getPageCommand } from "../../../test/commands";
import { makeContainer } from "../../../test/fixtures/docker";
import { setupIpcMock } from "../../../test/ipc";
import { renderWithProviders } from "../../../test/render";
import { resetCommandPaletteStore } from "../../../test/stores";
import GroupDetailPage from "./GroupDetailPage";

describe("GroupDetailPage commands", () => {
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

  it("registers compose lifecycle commands and switches tabs with current context", async () => {
    const ipc = setupIpcMock({
      list_containers: [
        makeContainer({
          id: "web-1",
          names: ["demo-web-1"],
          state: "running",
          composeProject: "demo",
          composeService: "web",
          composeWorkingDir: "C:/Projects/demo",
          composeConfigFiles: "C:/Projects/demo/compose.yaml",
        }),
        makeContainer({
          id: "db-1",
          names: ["demo-db-1"],
          state: "exited",
          composeProject: "demo",
          composeService: "db",
          composeWorkingDir: "C:/Projects/demo",
          composeConfigFiles: "C:/Projects/demo/compose.yaml",
        }),
      ],
      compose_project: composeProjectFixture,
      metrics_latest: [],
      stream_container_logs: () => undefined,
      stop_stream: () => undefined,
      compose_action: composeRunFixture,
    });

    await renderWithProviders(
      <Routes>
        <Route path="/containers/group/:project" element={<GroupDetailPage />} />
      </Routes>,
      { initialEntries: ["/containers/group/demo"] },
    );

    await expect.poll(() => findPageCommand("group.up")?.disabled).toBe(false);
    expect(getPageCommand("group.up").label).toBe("Start stopped compose services");
    expect(getPageCommand("group.up").badge).toBe("1/2 running");
    expect(getPageCommand("group.stop").disabled).toBe(false);
    expect(getPageCommand("group.restart").disabled).toBe(false);
    expect(getPageCommand("group.remove-orphans").disabled).toBe(false);
    expect(getPageCommand("group.tab.logs").badge).toBe("current");

    void getPageCommand("group.up").action();
    await expect
      .poll(() => ipc.callsFor("compose_action"))
      .toContainEqual({
        cmd: "compose_action",
        args: expect.objectContaining({
          request: expect.objectContaining({ action: "up", workdir: "C:/Projects/demo" }),
        }),
      });

    void getPageCommand("group.tab.info").action();
    await expect.poll(() => getPageCommand("group.tab.info").badge).toBe("current");
    expect(getPageCommand("group.tab.logs").badge).toBeUndefined();
    await expect.poll(() => findPageCommand("group.profile.default")).toBeDefined();
  });
});
