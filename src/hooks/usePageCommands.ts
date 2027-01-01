import { useEffect, useId, useRef } from "react";
import { useCommandPaletteStore, type PaletteCommand } from "../stores/commandPaletteStore";

/**
 * Registers contextual commands (such as actions on selected table rows) while
 * the calling page is mounted. Multiple components can register at once.
 */
export function usePageCommands(commands: PaletteCommand[]) {
  const source = useId();
  const registerPageCommands = useCommandPaletteStore((state) => state.registerPageCommands);
  const unregisterPageCommands = useCommandPaletteStore((state) => state.unregisterPageCommands);
  const latestRef = useRef(commands);
  const registeredSigRef = useRef<string | null>(null);
  const sig = commands
    .map(
      (c) =>
        `${c.id}:${c.group}:${c.label}:${c.keywords ?? ""}:${c.badge ?? ""}:${c.disabled ? 1 : 0}:${c.danger ? 1 : 0}`,
    )
    .join("|");

  // Callers pass inline arrays with fresh action/icon identities every render;
  // re-register only when command metadata (sig) changes, while actions keep
  // delegating to the latest render's closures through latestRef.
  useEffect(() => {
    latestRef.current = commands;
    if (registeredSigRef.current === sig) return;
    registeredSigRef.current = sig;
    registerPageCommands(
      source,
      commands.map((cmd, idx) => ({
        ...cmd,
        action: () => latestRef.current[idx]?.action(),
      })),
    );
  });

  useEffect(() => () => unregisterPageCommands(source), [unregisterPageCommands, source]);
}
