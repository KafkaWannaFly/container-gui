import { StyleProvider } from "@ant-design/cssinjs";
import { HotkeysProvider } from "@tanstack/react-hotkeys";
import {
  Alert,
  Button,
  Checkbox,
  ConfigProvider,
  Dropdown,
  Input,
  Segmented,
  Select,
  Switch,
  Tooltip,
} from "antd";
import { act } from "react";
import { afterEach, expect, it } from "vitest";
import { render } from "vitest-browser-react";
import { CloudDownloadOutlined } from "../components/icons";
import { Pill, SearchInput, ShortcutBadge } from "../components/ui";
import { useAppearanceStore } from "../stores/appearanceStore";
import "../styles/index.css";
import { DEFAULT_ICON_PACK_ID, DEFAULT_THEME_ID, getTheme } from "./antdTheme";
import ThemeEffects from "./ThemeEffects";

function parseRgb(color: string): [number, number, number] {
  const match = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (!match) throw new Error(`Expected rgb() color, got "${color}"`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function hexToRgb(hex: string): [number, number, number] {
  return [
    Number.parseInt(hex.slice(1, 3), 16),
    Number.parseInt(hex.slice(3, 5), 16),
    Number.parseInt(hex.slice(5, 7), 16),
  ];
}

function channelLuminance(v: number): number {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function rgbLuminance([r, g, b]: [number, number, number]): number {
  return 0.2126 * channelLuminance(r) + 0.7152 * channelLuminance(g) + 0.0722 * channelLuminance(b);
}

function contrastRatio(fg: string, bg: string): number {
  const lf = rgbLuminance(parseRgb(fg));
  const lb = rgbLuminance(parseRgb(bg));
  return (Math.max(lf, lb) + 0.05) / (Math.min(lf, lb) + 0.05);
}

afterEach(() => {
  useAppearanceStore.setState({ themeId: DEFAULT_THEME_ID, iconPackId: DEFAULT_ICON_PACK_ID });
});

it("mirrors active theme display, ui, mono fonts and OpenType features to :root", async () => {
  useAppearanceStore.setState({ themeId: "linear" });
  await render(<ThemeEffects />);

  const root = document.documentElement;
  const linear = getTheme("linear");
  expect(root.dataset.theme).toBe("linear");
  expect(root.style.getPropertyValue("--font-display")).toBe(linear.fonts.display);
  expect(root.style.getPropertyValue("--font-ui")).toBe(linear.fonts.ui);
  expect(root.style.getPropertyValue("--font-mono")).toBe(linear.fonts.mono);
  expect(root.style.getPropertyValue("--font-ui-features")).toBe(linear.fonts.uiFeatures);
  expect(root.style.getPropertyValue("--font-mono-features")).toBe(linear.fonts.monoFeatures);

  // Switch to a multi-font theme (distinct display, ui, and mono fonts, default OpenType features).
  act(() => {
    useAppearanceStore.getState().setThemeId("genesis");
  });
  const genesis = getTheme("genesis");
  expect(root.dataset.theme).toBe("genesis");
  expect(root.style.getPropertyValue("--font-display")).toBe(genesis.fonts.display);
  expect(root.style.getPropertyValue("--font-ui")).toBe(genesis.fonts.ui);
  expect(root.style.getPropertyValue("--font-mono")).toBe(genesis.fonts.mono);
  expect(root.style.getPropertyValue("--font-display")).not.toBe(root.style.getPropertyValue("--font-ui"));
  expect(root.style.getPropertyValue("--font-ui-features")).toBe("normal");
  expect(root.style.getPropertyValue("--font-mono-features")).toBe("normal");

  act(() => {
    useAppearanceStore.getState().setThemeId("rawblock");
  });
  const rawblock = getTheme("rawblock");
  expect(root.dataset.theme).toBe("rawblock");
  expect(root.style.getPropertyValue("--font-display")).toBe(rawblock.fonts.display);
  expect(root.style.getPropertyValue("--font-ui")).toBe(rawblock.fonts.ui);
  expect(root.style.getPropertyValue("--font-mono")).toBe(rawblock.fonts.mono);
});

it("drives custom CSS colors, semantic aliases, radii, and light-mode tokens from AppTheme", async () => {
  useAppearanceStore.setState({ themeId: "linear" });
  const screen = await render(
    <>
      <ThemeEffects />
      <div className="card" />
      <div className="panel" />
      <div className="nav-item" />
      <span className="kbd" />
    </>,
  );

  const root = document.documentElement;
  const card = screen.container.querySelector(".card") as HTMLElement;
  const panel = screen.container.querySelector(".panel") as HTMLElement;
  const navItem = screen.container.querySelector(".nav-item") as HTMLElement;
  const kbd = screen.container.querySelector(".kbd") as HTMLElement;

  expect(root.dataset.mode).toBe("dark");
  expect(getComputedStyle(document.body).backgroundColor).toBe("rgb(8, 9, 10)");
  expect(getComputedStyle(card).borderTopLeftRadius).toBe("12px");
  expect(getComputedStyle(panel).borderTopLeftRadius).toBe("8px");
  expect(getComputedStyle(navItem).borderTopLeftRadius).toBe("6px");
  expect(getComputedStyle(kbd).borderTopLeftRadius).toBe("4px");
  expect(getComputedStyle(root).getPropertyValue("--bg-surface").trim()).toBe("#0f1011");

  act(() => {
    useAppearanceStore.getState().setThemeId("swiss-minimal");
  });
  const swissMinimal = getTheme("swiss-minimal");
  expect(root.dataset.mode).toBe("light");
  expect(parseRgb(getComputedStyle(document.body).backgroundColor)).toEqual(
    hexToRgb(swissMinimal.palette.void),
  );
  expect(getComputedStyle(card).borderTopLeftRadius).toBe("0px");
  expect(getComputedStyle(panel).borderTopLeftRadius).toBe("0px");
  expect(getComputedStyle(navItem).borderTopLeftRadius).toBe("0px");
  expect(getComputedStyle(kbd).borderTopLeftRadius).toBe("0px");
  expect(getComputedStyle(root).getPropertyValue("--ctp-blue").trim()).toBe("#1e66f5");

  act(() => {
    useAppearanceStore.getState().setThemeId("shopvibe");
  });
  expect(getComputedStyle(card).borderTopLeftRadius).toBe("16px");
  expect(getComputedStyle(panel).borderTopLeftRadius).toBe("12px");
  expect(getComputedStyle(navItem).borderTopLeftRadius).toBe("16px");

  act(() => {
    useAppearanceStore.getState().setThemeId("aurora");
  });
  expect(root.dataset.mode).toBe("dark");
  expect(getComputedStyle(navItem).borderTopLeftRadius).toBe("10px");
  expect(getComputedStyle(kbd).borderTopLeftRadius).toBe("6px");
  expect(getComputedStyle(root).getPropertyValue("--ctp-blue").trim()).toBe("#89b4fa");
});

it("rawblock theme borders only the outer search input wrapper, never the inner text input", async () => {
  useAppearanceStore.setState({ themeId: "rawblock" });
  const rawblock = getTheme("rawblock");

  const screen = await render(
    <HotkeysProvider>
      <StyleProvider layer>
        <ConfigProvider theme={rawblock.antd}>
          <ThemeEffects />
          <SearchInput
            value=""
            onChange={() => {}}
            options={{ caseSensitive: false, wholeWord: false, regex: false }}
            onOptionsChange={() => {}}
            placeholder="Filter containers"
          />
          <Input placeholder="Plain input" />
          <Input variant="borderless" prefix=">" placeholder="Borderless input" />
        </ConfigProvider>
      </StyleProvider>
    </HotkeysProvider>,
  );

  const searchInput = screen.getByPlaceholder("Filter containers").element() as HTMLInputElement;
  const searchWrapper = searchInput.closest(".ant-input-affix-wrapper") as HTMLElement;
  expect(searchWrapper).not.toBeNull();

  // Outer affix wrapper keeps RawBlock's 2px border; inner text input must not get a nested box border.
  expect(getComputedStyle(searchWrapper).borderTopStyle).toBe("solid");
  expect(getComputedStyle(searchWrapper).borderTopWidth).toBe("2px");
  expect(getComputedStyle(searchInput).borderTopStyle).toBe("none");
  expect(getComputedStyle(searchInput).borderTopWidth).toBe("0px");

  // Focusing should outline only the outer wrapper, never the inner input.
  await screen.getByPlaceholder("Filter containers").click();
  await expect.poll(() => getComputedStyle(searchWrapper).outlineStyle).toBe("solid");
  await expect.poll(() => getComputedStyle(searchWrapper).outlineWidth).toBe("2px");
  expect(getComputedStyle(searchInput).outlineStyle).toBe("none");

  // Standalone outlined input still gets RawBlock's 2px border.
  const plainInput = screen.getByPlaceholder("Plain input").element() as HTMLInputElement;
  expect(getComputedStyle(plainInput).borderTopStyle).toBe("solid");
  expect(getComputedStyle(plainInput).borderTopWidth).toBe("2px");

  // Borderless input (e.g. command palette) stays borderless on both wrapper and inner input.
  const borderlessInput = screen.getByPlaceholder("Borderless input").element() as HTMLInputElement;
  const borderlessWrapper = borderlessInput.closest(".ant-input-affix-wrapper") as HTMLElement;
  expect(getComputedStyle(borderlessWrapper).borderTopStyle).toBe("none");
  expect(getComputedStyle(borderlessInput).borderTopStyle).toBe("none");
});

it("primary button icons use the button text color", async () => {
  const screen = await render(
    <StyleProvider layer>
      <ConfigProvider theme={getTheme("linear").antd}>
        <ThemeEffects />
        <Button type="primary" icon={<CloudDownloadOutlined />}>
          Pull image
        </Button>
      </ConfigProvider>
    </StyleProvider>,
  );

  const button = screen.getByRole("button", { name: "Pull image" }).element() as HTMLElement;
  const icon = button.querySelector(".anticon") as HTMLElement;
  expect(icon).not.toBeNull();

  const buttonStyle = getComputedStyle(button);
  const iconStyle = getComputedStyle(icon);
  expect(iconStyle.color).toBe(buttonStyle.color);
  expect(contrastRatio(iconStyle.color, buttonStyle.backgroundColor)).toBeGreaterThanOrEqual(4.5);
});

it("rawblock theme keeps dropdowns, selects, tooltips, controls, and headings crisp and legible", async () => {
  useAppearanceStore.setState({ themeId: "rawblock" });
  const rawblock = getTheme("rawblock");

  const screen = await render(
    <HotkeysProvider>
      <StyleProvider layer>
        <ConfigProvider theme={rawblock.antd}>
          <ThemeEffects />
          <div style={{ padding: 20, display: "flex", flexDirection: "column", gap: 16 }}>
            <h1 style={{ margin: 0 }}>Display Title</h1>
            <h4 style={{ margin: 0 }}>Compact Heading</h4>
            <div className="section-title">Section Heading</div>

            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <Button type="primary">Primary</Button>
              <Button>Default</Button>
              <Button danger>Danger</Button>
              <Button disabled>Disabled</Button>
              <Segmented options={["Table", "Raw"]} defaultValue="Table" />
              <Checkbox defaultChecked>Checked</Checkbox>
              <Switch aria-label="Off switch" />
              <Switch aria-label="On switch" defaultChecked />
              <Pill tone="amber">Paused</Pill>
            </div>

            <Alert type="success" title="Engine ready" />

            <Tooltip
              open
              title={
                <span>
                  Find <ShortcutBadge>Ctrl + F</ShortcutBadge>
                </span>
              }
            >
              <span>Tooltip target</span>
            </Tooltip>

            <Dropdown
              open
              menu={{
                selectable: true,
                selectedKeys: ["selected"],
                items: [
                  {
                    key: "selected",
                    label: (
                      <span>
                        Selected endpoint <span className="dim">· unix:///var/run/docker.sock</span>
                      </span>
                    ),
                  },
                  { key: "other", label: "Other endpoint" },
                  { key: "disabled", label: "Disabled endpoint", disabled: true },
                ],
              }}
            >
              <Button>Endpoints</Button>
            </Dropdown>

            <Select
              aria-label="Theme select"
              open
              value="rawblock"
              style={{ width: 220 }}
              options={[
                { value: "rawblock", label: "RawBlock" },
                { value: "linear", label: "Linear" },
              ]}
            />
          </div>
        </ConfigProvider>
      </StyleProvider>
    </HotkeysProvider>,
  );

  // Dropdown menu has a crisp 2px border and high-contrast normal, selected, nested .dim, and disabled text.
  const dropdownMenu = document.querySelector(".ant-dropdown-menu") as HTMLElement;
  expect(dropdownMenu).not.toBeNull();
  expect(getComputedStyle(dropdownMenu).borderTopWidth).toBe("2px");
  expect(getComputedStyle(dropdownMenu).borderTopStyle).toBe("solid");

  const selectedDropdownItem = document.querySelector(".ant-dropdown-menu-item-selected") as HTMLElement;
  expect(selectedDropdownItem).not.toBeNull();
  const selDropStyle = getComputedStyle(selectedDropdownItem);
  expect(contrastRatio(selDropStyle.color, selDropStyle.backgroundColor)).toBeGreaterThanOrEqual(7);
  const selectedDim = selectedDropdownItem.querySelector(".dim") as HTMLElement;
  expect(
    contrastRatio(getComputedStyle(selectedDim).color, selDropStyle.backgroundColor),
  ).toBeGreaterThanOrEqual(4.5);

  const disabledDropdownItem = document.querySelector(".ant-dropdown-menu-item-disabled") as HTMLElement;
  expect(
    contrastRatio(
      getComputedStyle(disabledDropdownItem).color,
      getComputedStyle(dropdownMenu).backgroundColor,
    ),
  ).toBeGreaterThanOrEqual(4.5);

  // Select trigger and popup have 2px borders; selected+active option is high contrast (never black-on-#333).
  const selectTrigger = document.querySelector(".ant-select.ant-select-outlined") as HTMLElement;
  expect(getComputedStyle(selectTrigger).borderTopWidth).toBe("2px");
  const selectPopup = document.querySelector(".ant-select-dropdown") as HTMLElement;
  expect(selectPopup).not.toBeNull();
  expect(getComputedStyle(selectPopup).borderTopWidth).toBe("2px");

  const selectedOption = document.querySelector(".ant-select-item-option-selected") as HTMLElement;
  expect(selectedOption).not.toBeNull();
  const selOptStyle = getComputedStyle(selectedOption);
  expect(contrastRatio(selOptStyle.color, selOptStyle.backgroundColor)).toBeGreaterThanOrEqual(7);

  // Tooltip uses Ant Design v6 .ant-tooltip-container with white text & legible .kbd on black background.
  const tooltipContainer = document.querySelector(".ant-tooltip-container") as HTMLElement;
  expect(tooltipContainer).not.toBeNull();
  const tipStyle = getComputedStyle(tooltipContainer);
  expect(contrastRatio(tipStyle.color, tipStyle.backgroundColor)).toBeGreaterThanOrEqual(7);
  const tipKbd = tooltipContainer.querySelector(".kbd") as HTMLElement;
  expect(contrastRatio(getComputedStyle(tipKbd).color, tipStyle.backgroundColor)).toBeGreaterThanOrEqual(7);

  // Compact headings (h4, .section-title) use Work Sans rather than cramped/faux-bold Archivo Black.
  const h1 = screen.getByRole("heading", { level: 1 }).element() as HTMLElement;
  const h4 = screen.getByRole("heading", { level: 4 }).element() as HTMLElement;
  const sectionTitle = screen.getByText("Section Heading").element() as HTMLElement;
  expect(getComputedStyle(h1).fontFamily).toContain("Archivo Black");
  expect(getComputedStyle(h1).fontWeight).toBe("400");
  expect(getComputedStyle(h4).fontFamily).toContain("Work Sans");
  expect(getComputedStyle(sectionTitle).fontFamily).toContain("Work Sans");

  // Warning Pill (amber) is WCAG AA readable on white background.
  const warningPill = screen.getByText("Paused").element() as HTMLElement;
  expect(contrastRatio(getComputedStyle(warningPill).color, "rgb(255, 255, 255)")).toBeGreaterThanOrEqual(
    4.5,
  );

  // Disabled button stays legible rather than faint 25% alpha.
  const disabledBtn = screen.getByRole("button", { name: "Disabled" }).element() as HTMLElement;
  const disabledStyle = getComputedStyle(disabledBtn);
  expect(contrastRatio(disabledStyle.color, disabledStyle.backgroundColor)).toBeGreaterThanOrEqual(4.5);
});
