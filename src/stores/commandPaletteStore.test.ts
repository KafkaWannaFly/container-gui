import { beforeEach, describe, expect, it, vi } from "vitest";
import { type PaletteCommand, useCommandPaletteStore } from "./commandPaletteStore";

function resetStore() {
  useCommandPaletteStore.setState({
    open: false,
    query: "",
    activeIndex: 0,
    pageCommands: [],
  });
}

describe("commandPaletteStore", () => {
  beforeEach(() => {
    resetStore();
  });

  it("initializes closed with empty query, activeIndex 0, and no pageCommands", () => {
    const state = useCommandPaletteStore.getState();
    expect(state.open).toBe(false);
    expect(state.query).toBe("");
    expect(state.activeIndex).toBe(0);
    expect(state.pageCommands).toEqual([]);
  });

  it("opens and resets query and activeIndex, and closes without clearing pageCommands", () => {
    useCommandPaletteStore.setState({ query: "stale", activeIndex: 4 });
    useCommandPaletteStore.getState().openPalette();

    expect(useCommandPaletteStore.getState().open).toBe(true);
    expect(useCommandPaletteStore.getState().query).toBe("");
    expect(useCommandPaletteStore.getState().activeIndex).toBe(0);

    useCommandPaletteStore.getState().setQuery("containers");
    useCommandPaletteStore.getState().setActiveIndex(2);
    useCommandPaletteStore.getState().closePalette();

    expect(useCommandPaletteStore.getState().open).toBe(false);
    expect(useCommandPaletteStore.getState().query).toBe("containers");
    expect(useCommandPaletteStore.getState().activeIndex).toBe(2);
  });

  it("toggles open state and resets query/activeIndex when opening", () => {
    useCommandPaletteStore.setState({ open: false, query: "old", activeIndex: 3 });

    useCommandPaletteStore.getState().togglePalette();
    expect(useCommandPaletteStore.getState().open).toBe(true);
    expect(useCommandPaletteStore.getState().query).toBe("");
    expect(useCommandPaletteStore.getState().activeIndex).toBe(0);

    useCommandPaletteStore.getState().setQuery("images");
    useCommandPaletteStore.getState().togglePalette();
    expect(useCommandPaletteStore.getState().open).toBe(false);
    expect(useCommandPaletteStore.getState().query).toBe("images");
  });

  it("resets activeIndex to 0 when query changes and allows explicit activeIndex updates", () => {
    useCommandPaletteStore.getState().setActiveIndex(5);
    expect(useCommandPaletteStore.getState().activeIndex).toBe(5);

    useCommandPaletteStore.getState().setQuery("vol");
    expect(useCommandPaletteStore.getState().query).toBe("vol");
    expect(useCommandPaletteStore.getState().activeIndex).toBe(0);
  });

  it("replaces pageCommands", () => {
    const cmd: PaletteCommand = {
      id: "refresh",
      group: "Page",
      label: "Refresh",
      icon: null,
      action: vi.fn<() => void>(),
    };

    useCommandPaletteStore.getState().setPageCommands([cmd]);
    expect(useCommandPaletteStore.getState().pageCommands).toEqual([cmd]);

    useCommandPaletteStore.getState().setPageCommands([]);
    expect(useCommandPaletteStore.getState().pageCommands).toEqual([]);
  });
});
