import { Checkbox, Dropdown, type MenuProps, Tooltip } from "antd";
import { useMemo, useState } from "react";
import { CheckOutlined, DownOutlined, EyeOutlined } from "../icons";
import {
  LOCAL_TZ,
  offsetMinutes,
  type Stamps,
  stampsLabelOf,
  TZ_PREFIX,
  ZONES,
  zoneOffset,
} from "./logParse";

export function zoneItems(selected: Stamps): NonNullable<MenuProps["items"]> {
  const check = (key: Stamps) => (selected === key ? <CheckOutlined /> : <span className="lg-nocheck" />);
  const zones = ZONES.map(([tz, cities]) => ({ tz, cities, offset: zoneOffset(tz) })).toSorted(
    (a, b) => offsetMinutes(a.offset) - offsetMinutes(b.offset),
  );
  return [
    { key: `${TZ_PREFIX}off`, icon: check("off"), label: "Hidden" },
    {
      key: `${TZ_PREFIX}local`,
      icon: check("local"),
      label: "Local time",
      extra: `UTC${zoneOffset(LOCAL_TZ)}`,
    },
    { key: `${TZ_PREFIX}UTC`, icon: check("UTC"), label: "UTC", extra: "UTC+00:00" },
    { type: "divider" },
    ...zones.map(({ tz, cities, offset }) => ({
      key: `${TZ_PREFIX}${tz}`,
      icon: check(tz),
      label: cities,
      extra: `UTC${offset}`,
    })),
  ];
}

export type PrettyMenuMode = "none" | "always" | "when-json";

export function LogDisplayMenu({
  stamps,
  zone,
  wrap,
  pretty = false,
  hasJson = false,
  prettyMode = "none",
  view,
  showViewToggle = false,
  onViewChange,
  onUpdate,
}: {
  stamps: Stamps;
  zone: string | null;
  wrap: boolean;
  pretty?: boolean;
  hasJson?: boolean;
  prettyMode?: PrettyMenuMode;
  view?: "merged" | "split" | undefined;
  showViewToggle?: boolean | undefined;
  onViewChange?: ((value: "merged" | "split") => void) | undefined;
  onUpdate: (patch: { stamps?: Stamps; wrap?: boolean; pretty?: boolean }) => void;
}) {
  const [displayOpen, setDisplayOpen] = useState(false);
  // Built lazily: formatting ~400 zone offsets is only worth it once the menu opens.
  const zones = useMemo(() => (displayOpen ? zoneItems(stamps) : []), [displayOpen, stamps]);
  const stampsLabel = stampsLabelOf(stamps, zone);

  const onDisplayClick: MenuProps["onClick"] = ({ key }) => {
    if (key === "wrap") onUpdate({ wrap: !wrap });
    else if (key === "pretty") onUpdate({ pretty: !pretty });
    else if (key.startsWith("view:")) {
      onViewChange?.(key.slice("view:".length) as "merged" | "split");
      setDisplayOpen(false);
    } else if (key.startsWith(TZ_PREFIX)) {
      onUpdate({ stamps: key.slice(TZ_PREFIX.length) });
      setDisplayOpen(false);
    }
  };

  const viewItems: NonNullable<MenuProps["items"]> =
    showViewToggle && view && onViewChange
      ? [
          {
            key: "view",
            label: (
              <span className="lg-menu-row">
                View <span className="dim">{view === "split" ? "Side by side" : "Merged"}</span>
              </span>
            ),
            children: [
              {
                key: "view:merged",
                icon: view === "merged" ? <CheckOutlined /> : <span className="lg-nocheck" />,
                label: "Merged",
              },
              {
                key: "view:split",
                icon: view === "split" ? <CheckOutlined /> : <span className="lg-nocheck" />,
                label: "Side by side",
              },
            ],
          },
          { type: "divider" },
        ]
      : [];

  const prettyItems: NonNullable<MenuProps["items"]> =
    prettyMode === "always"
      ? [
          {
            key: "pretty",
            disabled: !hasJson,
            label: (
              <Tooltip
                placement="left"
                title={
                  hasJson
                    ? "Show JSON lines as level, message and fields. Click a line for the full object."
                    : "No JSON lines in this log."
                }
              >
                <Checkbox checked={pretty && hasJson} disabled={!hasJson}>
                  Pretty JSON
                </Checkbox>
              </Tooltip>
            ),
          },
        ]
      : prettyMode === "when-json" && hasJson
        ? [{ key: "pretty", label: <Checkbox checked={pretty}>Pretty JSON</Checkbox> }]
        : [];

  return (
    <Dropdown
      trigger={["click"]}
      placement="bottomRight"
      open={displayOpen}
      // Stay open while toggling options; close on outside click or the button.
      onOpenChange={(next, info) => {
        if (info.source === "trigger") setDisplayOpen(next);
      }}
      menu={{
        onClick: onDisplayClick,
        items: [
          ...viewItems,
          {
            key: "timestamps",
            label: (
              <span className="lg-menu-row">
                Timestamps <span className="dim">{stampsLabel}</span>
              </span>
            ),
            popupClassName: "lg-tz-menu",
            children: zones,
          },
          { type: "divider" },
          { key: "wrap", label: <Checkbox checked={wrap}>Wrap lines</Checkbox> },
          ...prettyItems,
        ],
      }}
    >
      <button type="button" className="lg-select-trigger" aria-haspopup="menu" aria-expanded={displayOpen}>
        <EyeOutlined />
        <span>Display</span>
        <DownOutlined className="lg-chev" />
      </button>
    </Dropdown>
  );
}
