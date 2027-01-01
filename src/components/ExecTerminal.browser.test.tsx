import type { Terminal } from "@xterm/xterm";
import { useRef, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "vitest-browser-react";
import type { ExecSession } from "../services/tauriApi";
import type { ExecEvent } from "../types/docker";

type FakeDisposable = { dispose: ReturnType<typeof vi.fn<() => void>> };

const xtermMocks = vi.hoisted(() => {
  const terminals: FakeTerm[] = [];
  const fits: FakeFit[] = [];

  class FakeFit {
    fit = vi.fn<() => void>();
    constructor() {
      fits.push(this);
    }
  }

  class FakeTerm {
    cols = 80;
    rows = 24;
    options: Record<string, unknown>;
    loadAddon = vi.fn<(addon: unknown) => void>();
    open = vi.fn<(host: HTMLElement) => void>();
    write = vi.fn<(data: string) => void>();
    focus = vi.fn<() => void>();
    dispose = vi.fn<() => void>();
    dataDisposables: FakeDisposable[] = [];
    resizeDisposables: FakeDisposable[] = [];
    dataHandlers: Array<(data: string) => void> = [];
    resizeHandlers: Array<(size: { cols: number; rows: number }) => void> = [];

    constructor(opts: Record<string, unknown> = {}) {
      this.options = { ...opts };
      terminals.push(this);
    }

    onData(cb: (data: string) => void) {
      this.dataHandlers.push(cb);
      const d = { dispose: vi.fn<() => void>() };
      this.dataDisposables.push(d);
      return d;
    }

    onResize(cb: (size: { cols: number; rows: number }) => void) {
      this.resizeHandlers.push(cb);
      const d = { dispose: vi.fn<() => void>() };
      this.resizeDisposables.push(d);
      return d;
    }
  }

  return { terminals, fits, FakeTerm, FakeFit };
});

vi.mock("@xterm/xterm", () => ({ Terminal: xtermMocks.FakeTerm }));
vi.mock("@xterm/addon-fit", () => ({ FitAddon: xtermMocks.FakeFit }));

import { ExecTerminal } from "./ExecTerminal";

type ConnectFn = (size: { cols: number; rows: number }, onEvent: (event: ExecEvent) => void) => ExecSession;

type HarnessProps = {
  enabled?: boolean;
  termTheme?: Record<string, string>;
  termFont?: string;
  onStatusChange?: (status: "attached" | "ended") => void;
  connectImpl?: ConnectFn;
};

const DEFAULT_THEME = { background: "#000" };
const noopStatus = (_status: "attached" | "ended") => {};

function defaultConnect(onSession?: (session: ExecSession) => void): ConnectFn {
  return (_size, _onEvent) => {
    const session: ExecSession = {
      write: vi.fn<(data: string) => void>(),
      resize: vi.fn<(cols: number, rows: number) => void>(),
      close: vi.fn<() => void>(),
    };
    onSession?.(session);
    return session;
  };
}

function Harness({
  enabled = true,
  termTheme = DEFAULT_THEME,
  termFont = "mono-a",
  onStatusChange = noopStatus,
  connectImpl,
}: HarnessProps) {
  const termRef = useRef<Terminal | null>(null);
  const execRef = useRef<ExecSession | null>(null);
  return (
    <ExecTerminal
      enabled={enabled}
      termTheme={termTheme}
      termFont={termFont}
      termRef={termRef}
      execRef={execRef}
      onStatusChange={onStatusChange}
      connect={connectImpl ?? defaultConnect()}
    />
  );
}

describe("ExecTerminal", () => {
  beforeEach(() => {
    xtermMocks.terminals.length = 0;
    xtermMocks.fits.length = 0;
  });

  afterEach(async () => {
    await cleanup();
  });

  it("starts one session, forwards output and exit events, and cleans up on unmount", async () => {
    const sessions: ExecSession[] = [];
    const events: Array<(event: ExecEvent) => void> = [];
    const statuses: string[] = [];
    const connectImpl = vi.fn<ConnectFn>((size, onEvent) => {
      events.push(onEvent);
      return defaultConnect((s) => sessions.push(s))(size, onEvent);
    });

    const screen = await render(
      <Harness connectImpl={connectImpl} onStatusChange={(s) => statuses.push(s)} />,
    );

    expect(connectImpl).toHaveBeenCalledTimes(1);
    expect(connectImpl.mock.calls[0]?.[0]).toEqual({ cols: 80, rows: 24 });
    expect(statuses).toEqual(["attached"]);

    const term = xtermMocks.terminals[0];
    const fit = xtermMocks.fits[0];
    const session = sessions[0];
    expect(term).toBeDefined();
    expect(term?.open).toHaveBeenCalledTimes(1);
    expect(fit?.fit).toHaveBeenCalled();
    expect(term?.focus).toHaveBeenCalled();

    events[0]?.({ kind: "output", stream: "stdout", data: "hello" });
    expect(term?.write).toHaveBeenCalledWith("hello");

    term?.dataHandlers[0]?.("ls\n");
    expect(session?.write).toHaveBeenCalledWith("ls\n");

    term?.resizeHandlers[0]?.({ cols: 120, rows: 40 });
    expect(session?.resize).toHaveBeenCalledWith(120, 40);

    events[0]?.({ kind: "exit", code: 0, error: null });
    expect(statuses).toEqual(["attached", "ended"]);
    expect(String(term?.write.mock.lastCall?.[0])).toContain("session ended, exit 0");

    await screen.unmount();
    expect(session?.close).toHaveBeenCalledTimes(1);
    expect(term?.dispose).toHaveBeenCalledTimes(1);
    expect(term?.dataDisposables[0]?.dispose).toHaveBeenCalledTimes(1);
    expect(term?.resizeDisposables[0]?.dispose).toHaveBeenCalledTimes(1);
  });

  it("ignores inline callback identity changes, reconnects on key change and cleans up stale session", async () => {
    const sessions: ExecSession[] = [];
    const connectCalls: string[] = [];
    function KeyedParent() {
      const [target, setTarget] = useState("a");
      const [, setTick] = useState(0);
      const termRef = useRef<Terminal | null>(null);
      const execRef = useRef<ExecSession | null>(null);
      const connect = (size: { cols: number; rows: number }, onEvent: (e: ExecEvent) => void) => {
        connectCalls.push(target);
        return defaultConnect((s) => sessions.push(s))(size, onEvent);
      };
      return (
        <div>
          <button type="button" onClick={() => setTick((n) => n + 1)}>
            rerender
          </button>
          <button type="button" onClick={() => setTarget("b")}>
            switch
          </button>
          <ExecTerminal
            key={target}
            termTheme={{ background: "#000" }}
            termFont="mono-a"
            termRef={termRef}
            execRef={execRef}
            onStatusChange={(s) => noopStatus(s)}
            connect={connect}
          />
        </div>
      );
    }

    const screen = await render(<KeyedParent />);
    expect(connectCalls).toEqual(["a"]);

    await screen.getByRole("button", { name: "rerender" }).click();
    expect(connectCalls).toEqual(["a"]);
    expect(sessions[0]?.close).not.toHaveBeenCalled();

    await screen.getByRole("button", { name: "switch" }).click();
    expect(connectCalls).toEqual(["a", "b"]);
    expect(sessions).toHaveLength(2);
    expect(sessions[0]?.close).toHaveBeenCalledTimes(1);
    expect(xtermMocks.terminals[0]?.dispose).toHaveBeenCalledTimes(1);
    expect(sessions[1]?.close).not.toHaveBeenCalled();
  });

  it("respects enabled and applies live theme/font updates without reconnecting", async () => {
    const connectImpl = vi.fn<ConnectFn>(defaultConnect());
    const screen = await render(
      <Harness
        enabled={false}
        termTheme={{ background: "#111" }}
        termFont="mono-a"
        connectImpl={connectImpl}
      />,
    );
    expect(connectImpl).not.toHaveBeenCalled();

    await screen.rerender(
      <Harness enabled termTheme={{ background: "#111" }} termFont="mono-a" connectImpl={connectImpl} />,
    );
    expect(connectImpl).toHaveBeenCalledTimes(1);

    await screen.rerender(
      <Harness enabled termTheme={{ background: "#222" }} termFont="mono-b" connectImpl={connectImpl} />,
    );
    expect(connectImpl).toHaveBeenCalledTimes(1);
    const term = xtermMocks.terminals[0];
    expect(term?.options.theme).toEqual({ background: "#222" });
    expect(term?.options.fontFamily).toBe("mono-b");

    await screen.rerender(
      <Harness
        enabled={false}
        termTheme={{ background: "#222" }}
        termFont="mono-b"
        connectImpl={connectImpl}
      />,
    );
    expect(connectImpl).toHaveBeenCalledTimes(1);
    expect(term?.dispose).toHaveBeenCalledTimes(1);
  });
});
