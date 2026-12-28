import { useCommandPaletteStore } from "../stores/commandPaletteStore";
import { useConnectionStore } from "../stores/connectionStore";

export function resetCommandPaletteStore(): void {
  useCommandPaletteStore.setState({
    open: false,
    query: "",
    activeIndex: 0,
    pageCommands: [],
  });
}

export function resetConnectionStore(): void {
  useConnectionStore.setState({
    selection: null,
    customEndpoints: [],
    removedEndpoints: [],
    switchSeq: 0,
  });
}
