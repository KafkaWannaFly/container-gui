import { Divider, Select } from "antd";
import { BlockOutlined, CodeSandboxOutlined, SettingOutlined } from "../../../components/icons";
import { usePageCommands } from "../../../hooks/usePageCommands";
import { useAppearanceStore } from "../../../stores/appearanceStore";
import { getIconPack, getTheme, ICON_PACKS, type IconPackId, THEMES } from "../../../theme/antdTheme";

function IconPackPreview({ packId, label }: { packId: IconPackId; label: string }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 4,
          fontSize: 13,
          color: "var(--fog)",
        }}
      >
        <CodeSandboxOutlined packOverride={packId} />
        <BlockOutlined packOverride={packId} />
        <SettingOutlined packOverride={packId} />
      </span>
      <span>{label}</span>
    </span>
  );
}

export default function AppearanceSection() {
  const themeId = useAppearanceStore((state) => state.themeId);
  const setThemeId = useAppearanceStore((state) => state.setThemeId);
  const iconPackId = useAppearanceStore((state) => state.iconPackId);
  const setIconPackId = useAppearanceStore((state) => state.setIconPackId);
  const theme = getTheme(themeId);
  const iconPack = getIconPack(iconPackId);
  const sortedThemes = [...THEMES].toSorted((a, b) => a.name.localeCompare(b.name));
  const nextTheme = sortedThemes[(sortedThemes.findIndex((t) => t.id === themeId) + 1) % sortedThemes.length];
  const sortedIconPacks = [...ICON_PACKS].toSorted((a, b) => a.name.localeCompare(b.name));
  const nextIconPack =
    sortedIconPacks[(sortedIconPacks.findIndex((p) => p.id === iconPackId) + 1) % sortedIconPacks.length];

  usePageCommands([
    {
      id: "settings.next-theme",
      group: "Appearance",
      label: `Switch theme to ${nextTheme?.name ?? "next"}`,
      keywords: "theme appearance color switch next",
      icon: <SettingOutlined />,
      badge: theme.name,
      disabled: !nextTheme,
      action: () => {
        if (nextTheme) setThemeId(nextTheme.id);
      },
    },
    {
      id: "settings.next-icon-pack",
      group: "Appearance",
      label: `Switch icon pack to ${nextIconPack?.name ?? "next"}`,
      keywords: "icon pack appearance icons switch next",
      icon: <BlockOutlined />,
      badge: iconPack.name,
      disabled: !nextIconPack,
      action: () => {
        if (nextIconPack) setIconPackId(nextIconPack.id);
      },
    },
  ]);

  return (
    <div className="card">
      <div className="section-title">Appearance</div>
      <Divider style={{ margin: "0 0 16px" }} />
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16 }}>
          <div>
            <div style={{ color: "var(--bone)" }}>Theme</div>
            <div className="dim" style={{ fontSize: 12 }}>
              {theme.description}
            </div>
          </div>
          <Select
            aria-label="Theme"
            style={{ width: 240, flex: "0 0 auto" }}
            value={themeId}
            onChange={setThemeId}
            showSearch={{
              filterOption: (input, option) =>
                (option?.name ?? "").toLowerCase().includes(input.trim().toLowerCase()),
            }}
            options={[...THEMES]
              .toSorted((a, b) => a.name.localeCompare(b.name))
              .map((t) => ({
                value: t.id,
                name: t.name,
                label: (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                    <span style={{ display: "inline-flex", alignItems: "center" }}>
                      {t.swatches.map((color, idx) => (
                        <span
                          key={color}
                          style={{
                            width: 9,
                            height: 9,
                            borderRadius: 99,
                            background: color,
                            border: `1px solid ${t.palette.graphite}`,
                            marginLeft: idx === 0 ? 0 : -3,
                            flex: "0 0 auto",
                          }}
                        />
                      ))}
                    </span>
                    <span>{t.name}</span>
                  </span>
                ),
              }))}
          />
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16 }}>
          <div>
            <div style={{ color: "var(--bone)" }}>Icon pack</div>
            <div className="dim" style={{ fontSize: 12 }}>
              {iconPack.description}
            </div>
          </div>
          <Select
            aria-label="Icon pack"
            style={{ width: 240, flex: "0 0 auto" }}
            value={iconPackId}
            onChange={setIconPackId}
            showSearch={{
              filterOption: (input, option) =>
                `${option?.label ?? ""} ${option?.keywords ?? ""}`
                  .toLowerCase()
                  .includes(input.trim().toLowerCase()),
            }}
            options={[...ICON_PACKS]
              .toSorted((a, b) => a.name.localeCompare(b.name))
              .map((p) => ({
                value: p.id,
                label: p.name,
                keywords: p.keywords,
              }))}
            labelRender={({ value: val }) => {
              const pack = ICON_PACKS.find((p) => p.id === val) ?? iconPack;
              return <IconPackPreview packId={pack.id} label={pack.name} />;
            }}
            optionRender={(option) => (
              <IconPackPreview packId={option.data.value} label={option.data.label} />
            )}
          />
        </div>
      </div>
    </div>
  );
}
