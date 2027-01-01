import { NavLink } from "react-router-dom";
import {
  BlockOutlined,
  CodeOutlined,
  CodeSandboxOutlined,
  FileTextOutlined,
  HddOutlined,
  SettingOutlined,
} from "../../components/icons";
import { KubernetesGlyph } from "../../components/ui";

const NAV = [
  { key: "/containers", label: "Containers", icon: CodeSandboxOutlined },
  { key: "/logs", label: "Logs", icon: FileTextOutlined },
  { key: "/images", label: "Images", icon: BlockOutlined },
  { key: "/volumes", label: "Volumes", icon: HddOutlined },
  { key: "/kubernetes", label: "Kubernetes", icon: KubernetesGlyph },
  { key: "/settings", label: "Settings", icon: SettingOutlined },
];

const DEV_NAV = import.meta.env.DEV
  ? [{ key: "/dev/components", label: "Components", icon: CodeOutlined }]
  : [];

export default function SideNav() {
  return (
    <aside className="side">
      {[...NAV, ...DEV_NAV].map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.key}
            to={item.key}
            className={({ isActive }) => `nav-item${isActive ? " active" : ""}`}
          >
            {({ isActive }) => (
              <>
                <Icon style={{ fontSize: 14, color: isActive ? "var(--lime)" : "var(--ash)" }} />
                <span style={{ flex: 1 }}>{item.label}</span>
              </>
            )}
          </NavLink>
        );
      })}
    </aside>
  );
}
