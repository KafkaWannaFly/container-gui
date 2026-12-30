import { useCommandPaletteStore, type PaletteCommand } from "../stores/commandPaletteStore";

export function findPageCommand(id: string): PaletteCommand | undefined {
  return useCommandPaletteStore.getState().pageCommands.find((cmd) => cmd.id === id);
}

export function getPageCommand(id: string): PaletteCommand {
  const command = findPageCommand(id);
  if (!command) {
    const available = useCommandPaletteStore
      .getState()
      .pageCommands.map((cmd) => cmd.id)
      .join(", ");
    throw new Error(`Missing page command "${id}". Available: ${available}`);
  }
  return command;
}
