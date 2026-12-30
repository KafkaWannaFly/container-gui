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
  const sig = commands
    .map(
      (c) =>
        `${c.id}:${c.group}:${c.label}:${c.keywords ?? ""}:${c.badge ?? ""}:${c.disabled ? 1 : 0}:${c.danger ? 1 : 0}`,
    )
    .join("|");

  useEffect(() => {
    latestRef.current = commands;
  });

  useEffect(() => {
    registerPageCommands(
      source,
      latestRef.current.map((cmd, idx) => ({
        ...cmd,
        action: () => latestRef.current[idx]?.action(),
      })),
    );
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- `sig` intentionally gates updates to command metadata changes
  }, [sig, registerPageCommands, source]);

  useEffect(() => () => unregisterPageCommands(source), [unregisterPageCommands, source]);
}
