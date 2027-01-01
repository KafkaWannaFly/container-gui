import { Button, Dropdown, Spin } from "antd";
import { useNavigate } from "react-router-dom";
import ConnectionDot from "../../components/ConnectionDot";
import {
  DownOutlined,
  PauseCircleOutlined,
  PlayCircleOutlined,
  SettingOutlined,
  StopOutlined,
} from "../../components/icons";
import { KubernetesGlyph } from "../../components/ui";
import { useClusterSwitcher } from "../../hooks/useClusterSwitcher";
import { useClusterLifecycleStore } from "../../stores/clusterLifecycleStore";

export default function ClusterDropUp() {
  const navigate = useNavigate();
  const { options, value, selected, switchTo, onDropdownOpenChange, status } = useClusterSwitcher();
  const pending = useClusterLifecycleStore((state) => state.pending);
  const run = useClusterLifecycleStore((state) => state.run);
  const cancel = useClusterLifecycleStore((state) => state.cancel);

  const reachable = status.data?.state === "connected";
  const cluster = selected?.cluster ?? null;
  const label = selected?.name ?? "No cluster";
  const busy = pending !== null && pending.id === value;

  return (
    <>
      <Dropdown
        trigger={["click"]}
        placement="topRight"
        popupRender={(menu) => (
          <div className="endpoint-dropup">
            <div className="endpoint-dropup-header">
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <ConnectionDot reachable={reachable} busy={busy} />
                <span style={{ color: "var(--paper)", flex: 1, minWidth: 0 }}>{label}</span>
                {reachable && status.data?.version ? (
                  <span className="mono dim">{status.data.version}</span>
                ) : null}
              </div>
              {selected ? (
                <div className="mono dim" style={{ overflowWrap: "anywhere" }}>
                  {selected.endpoint || "no endpoint yet"}
                </div>
              ) : null}
              {cluster?.source === "wsl" ? <div className="mono dim">WSL · {cluster.distro}</div> : null}
              {selected && !reachable && !busy && status.data ? (
                <div className="ping-bad">{status.data.message ?? "Not reachable"}</div>
              ) : null}
            </div>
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
                  <ConnectionDot reachable={opt.reachable} busy={pending?.id === opt.value} />
                  <span>{opt.name}</span>
                  {opt.cluster?.source === "wsl" ? <span className="dim">· {opt.cluster.distro}</span> : null}
                  <span className="dim">·</span>
                  <span className="mono" style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                    {opt.endpoint || "—"}
                  </span>
                </span>
              ),
            })),
            ...(options.length > 0 ? [{ type: "divider" as const }] : []),
            ...(cluster?.profile
              ? [
                  {
                    key: "__start",
                    label: "Start cluster",
                    icon: <PlayCircleOutlined />,
                    disabled: reachable || pending !== null,
                  },
                  {
                    key: "__stop",
                    label: "Stop cluster",
                    icon: <PauseCircleOutlined />,
                    disabled: !reachable || pending !== null,
                  },
                  { type: "divider" as const },
                ]
              : []),
            ...(pending
              ? [
                  {
                    key: "__cancel",
                    label: `Cancel ${pending.action} of "${pending.name}"`,
                    icon: <StopOutlined />,
                  },
                  { type: "divider" as const },
                ]
              : []),
            { key: "__settings", label: "Manage clusters…", icon: <SettingOutlined /> },
          ],
          onClick: ({ key }) => {
            if (key === "__settings") void navigate("/settings");
            else if (key === "__cancel") cancel();
            else if (key === "__start" || key === "__stop") {
              if (cluster?.profile) {
                run(cluster, key === "__start" ? "start" : "stop");
              }
            } else if (key !== value) switchTo(key);
          },
        }}
      >
        <Button
          type="text"
          className="mono truncate statusbar-endpoint statusbar-endpoint-switch"
          title="Switch Kubernetes cluster"
        >
          {busy ? (
            <Spin size="small" style={{ flex: "0 0 auto" }} />
          ) : (
            <KubernetesGlyph
              style={{
                fontSize: 12,
                display: "block",
                flex: "0 0 auto",
                // Same at-a-glance language as the Docker whale: dimmed
                // when the selected cluster is not reachable.
                filter: reachable ? undefined : "grayscale(1) opacity(0.55)",
              }}
            />
          )}
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label}</span>
          <DownOutlined style={{ fontSize: 8, flex: "0 0 auto", transform: "rotate(180deg)" }} />
        </Button>
      </Dropdown>
    </>
  );
}
