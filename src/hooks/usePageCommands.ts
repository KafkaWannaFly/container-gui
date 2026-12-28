import { useEffect, useRef } from "react";
import { useCommandPaletteStore, type PaletteCommand } from "../stores/commandPaletteStore";

/**
 * Registers contextual commands (such as actions on selected table rows) while
 * the calling page is mounted.
 */
export function usePageCommands(commands: PaletteCommand[]) {
  const setPageCommands = useCommandPaletteStore((state) => state.setPageCommands);
  const latestRef = useRef(commands);
  const sig = commands.map((c) => `${c.id}:${c.badge ?? ""}:${c.disabled ? 1 : 0}`).join("|");

  useEffect(() => {
    latestRef.current = commands;
  });

  useEffect(() => {
    setPageCommands(
      latestRef.current.map((cmd, idx) => ({
        ...cmd,
        action: () => latestRef.current[idx]?.action(),
      })),
    );
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- `sig` intentionally gates updates to command metadata changes
  }, [sig, setPageCommands]);

  useEffect(() => () => setPageCommands([]), [setPageCommands]);
}
