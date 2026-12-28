import { Dropdown } from "antd";
import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import ConnectionDot from "../../components/ConnectionDot";
import { SettingOutlined } from "../../components/icons";
import { useEndpointSwitcher } from "../../hooks/useEndpointSwitcher";

export default function EndpointDropUp({ children, header }: { children: ReactNode; header: ReactNode }) {
  const navigate = useNavigate();
  const { options, value, switchTo, onDropdownOpenChange } = useEndpointSwitcher();

  return (
    <Dropdown
      trigger={["click"]}
      placement="topRight"
      popupRender={(menu) => (
        <div className="endpoint-dropup">
          {header}
          {menu}
        </div>
      )}
      onOpenChange={onDropdownOpenChange}
      menu={{
        selectable: true,
        selectedKeys: value ? [value] : [],
        items: [
          ...options.map((opt) => ({
            key: opt.value,
            label: (
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6, maxWidth: 420 }}>
                <ConnectionDot reachable={opt.reachable} />
                <span>{opt.name}</span>
                <span className="dim">·</span>
                <span className="mono" style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                  {opt.host}
                </span>
              </span>
            ),
          })),
          { type: "divider" as const },
          { key: "__settings", label: "Manage endpoints…", icon: <SettingOutlined /> },
        ],
        onClick: ({ key }) => {
          if (key === "__settings") void navigate("/settings");
          else if (key !== value) switchTo(key);
        },
      }}
    >
      {children}
    </Dropdown>
  );
}
