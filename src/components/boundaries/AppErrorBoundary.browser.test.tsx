import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";

const { logErrorMock } = vi.hoisted(() => ({
  logErrorMock: vi.fn<(_message: string) => Promise<void>>((_message: string) => Promise.resolve()),
}));

vi.mock("@tauri-apps/plugin-log", () => ({
  error: (message: string) => logErrorMock(message),
}));

import { AppErrorBoundary, RootErrorBoundary, SilentErrorBoundary } from "./index";

function Bomb({ shouldThrow, message = "Boom!" }: { shouldThrow: boolean; message?: string }) {
  if (shouldThrow) {
    throw new Error(message);
  }
  return <div data-testid="healthy">All good</div>;
}

describe("Error boundaries", () => {
  beforeEach(() => {
    logErrorMock.mockClear();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("shows the fallback when a child throws and logs the error", async () => {
    const screen = await render(
      <AppErrorBoundary variant="page" scope="test-page" title="Page broke">
        <Bomb shouldThrow message="Render failure" />
      </AppErrorBoundary>,
    );

    await expect.element(screen.getByRole("alert")).toBeVisible();
    await expect.element(screen.getByText("Page broke")).toBeVisible();
    await expect.element(screen.getByText("Render failure")).toBeVisible();
    expect(logErrorMock).toHaveBeenCalledTimes(1);
    expect(String(logErrorMock.mock.calls[0]?.[0])).toContain("[boundary:test-page]");
    expect(String(logErrorMock.mock.calls[0]?.[0])).toContain("Render failure");
  });

  it("recovers when clicking 'Try again' once the child stops throwing", async () => {
    let shouldThrow = true;
    function Flaky() {
      if (shouldThrow) {
        throw new Error("Transient crash");
      }
      return <div data-testid="recovered">Recovered!</div>;
    }

    const onReset = vi.fn<() => void>();
    const screen = await render(
      <AppErrorBoundary variant="tab" scope="test-tab" title="Tab broke" onReset={onReset}>
        <Flaky />
      </AppErrorBoundary>,
    );

    await expect.element(screen.getByText("Tab broke")).toBeVisible();
    await expect.element(screen.getByText("Transient crash")).toBeVisible();

    shouldThrow = false;
    await screen.getByRole("button", { name: /try again/i }).click();

    await expect.element(screen.getByTestId("recovered")).toBeVisible();
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it("recovers when a resetKey changes", async () => {
    const screen = await render(
      <AppErrorBoundary variant="widget" scope="test-widget" title="Widget broke" resetKeys={["a"]}>
        <Bomb shouldThrow message="Bad state for a" />
      </AppErrorBoundary>,
    );

    await expect.element(screen.getByText("Widget broke")).toBeVisible();
    await expect.element(screen.getByText("Bad state for a")).toBeVisible();

    await screen.rerender(
      <AppErrorBoundary variant="widget" scope="test-widget" title="Widget broke" resetKeys={["b"]}>
        <Bomb shouldThrow={false} />
      </AppErrorBoundary>,
    );

    await expect.element(screen.getByTestId("healthy")).toBeVisible();
  });

  it("renders the dependency-free RootErrorBoundary fallback with drag region, Reload, and Close", async () => {
    let shouldThrow = true;
    function RootFlaky() {
      if (shouldThrow) {
        throw new Error("Catastrophic crash");
      }
      return <div data-testid="root-ok">Root ok</div>;
    }

    const screen = await render(
      <RootErrorBoundary>
        <RootFlaky />
      </RootErrorBoundary>,
    );

    await expect.element(screen.getByRole("alert")).toBeVisible();
    await expect.element(screen.getByText("Something went wrong")).toBeVisible();
    await expect.element(screen.getByText("Catastrophic crash")).toBeVisible();
    await expect.element(screen.getByRole("button", { name: "Reload" })).toBeVisible();
    expect(screen.container.querySelector("[data-tauri-drag-region]")).not.toBeNull();
    expect(screen.container.querySelectorAll('button[aria-label="Close"], button').length).toBeGreaterThan(2);

    shouldThrow = false;
    await screen.getByRole("button", { name: "Try again" }).click();
    await expect.element(screen.getByTestId("root-ok")).toBeVisible();
  });

  it("renders null and logs in SilentErrorBoundary for overlays", async () => {
    const screen = await render(
      <SilentErrorBoundary scope="TestOverlay">
        <Bomb shouldThrow message="Overlay crash" />
      </SilentErrorBoundary>,
    );

    expect(screen.container.innerHTML).toBe("");
    expect(logErrorMock).toHaveBeenCalledTimes(1);
    expect(String(logErrorMock.mock.calls[0]?.[0])).toContain("[overlay:TestOverlay]");
  });
});
