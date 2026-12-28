import type { Channel } from "@tauri-apps/api/core";
import { mockIPC } from "@tauri-apps/api/mocks";

export interface RecordedIpcCall {
  cmd: string;
  args: Record<string, unknown>;
}

export type IpcCommandHandler = (args: Record<string, unknown>) => unknown;

export type IpcHandlerEntry =
  | IpcCommandHandler
  | Record<string, unknown>
  | readonly unknown[]
  | string
  | number
  | boolean
  | null
  | undefined;

export type IpcDispatcher = (cmd: string, args: Record<string, unknown>) => unknown;

export interface IpcMock {
  calls: RecordedIpcCall[];
  callsFor: (cmd: string) => RecordedIpcCall[];
}

export interface SetupIpcMockOptions {
  shouldMockEvents?: boolean;
}

export function setupIpcMock(
  handlers: Record<string, IpcHandlerEntry> | IpcDispatcher = {},
  options?: SetupIpcMockOptions,
): IpcMock {
  const calls: RecordedIpcCall[] = [];

  mockIPC((cmd, rawArgs) => {
    const args = (rawArgs ?? {}) as Record<string, unknown>;
    calls.push({ cmd, args });

    if (typeof handlers === "function") {
      return handlers(cmd, args);
    }

    const handler = handlers[cmd];
    if (typeof handler === "function") {
      return handler(args);
    }
    if (cmd in handlers) {
      return handler;
    }
    return undefined;
  }, options);

  return {
    calls,
    callsFor(cmd: string) {
      return calls.filter((c) => c.cmd === cmd);
    },
  };
}

interface TauriInternalsWithRunCallback {
  runCallback?: (id: number, data: unknown) => void;
}

export interface ChannelDriver<T> {
  send: (message: T) => void;
  end: () => void;
}

/**
 * Drives a real Tauri `Channel` captured from `mockIPC` by dispatching indexed
 * messages through `window.__TAURI_INTERNALS__.runCallback`.
 */
export function createChannelDriver<T>(channel: Channel<T>): ChannelDriver<T> {
  let index = 0;
  const run = (payload: unknown) => {
    const internals = Reflect.get(window, "__TAURI_INTERNALS__") as TauriInternalsWithRunCallback | undefined;
    if (!internals?.runCallback) {
      throw new Error("Tauri internals runCallback is not initialized; call mockIPC first");
    }
    internals.runCallback(channel.id, payload);
  };

  return {
    send(message: T) {
      run({ index: index++, message });
    },
    end() {
      run({ index: index++, end: true });
    },
  };
}
