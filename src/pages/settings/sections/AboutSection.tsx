import { useQuery } from "@tanstack/react-query";
import { getTauriVersion, getVersion } from "@tauri-apps/api/app";
import { Button, Progress } from "antd";
import { CloudDownloadOutlined, SyncOutlined } from "../../../components/icons";
import { useAppUpdater } from "../../../hooks/useAppUpdater";
import { usePageCommands } from "../../../hooks/usePageCommands";
import { queryKeys } from "../../../lib/queryClient";

function UpdateControls() {
  const { status, update, percent, error, checkForUpdate, installUpdate } = useAppUpdater();
  const busy = status === "downloading" || status === "installing";
  const canInstall = status === "available" && Boolean(update);

  usePageCommands([
    {
      id: "settings.update",
      group: "Settings",
      label: canInstall && update ? `Install update ${update.version} and restart` : "Check for updates",
      keywords: "update upgrade version install check",
      icon: canInstall ? <CloudDownloadOutlined /> : <SyncOutlined />,
      badge: status === "checking" ? "checking" : status,
      disabled: busy || status === "checking",
      action: () => {
        if (canInstall) void installUpdate();
        else void checkForUpdate();
      },
    },
  ]);

  return (
    <div className="toolbar" style={{ marginTop: 12 }}>
      {status === "available" && update ? (
        <Button type="primary" icon={<CloudDownloadOutlined />} onClick={() => void installUpdate()}>
          Install {update.version} & restart
        </Button>
      ) : (
        <Button
          icon={<SyncOutlined />}
          loading={status === "checking"}
          disabled={busy}
          onClick={() => void checkForUpdate()}
        >
          Check for updates
        </Button>
      )}
      {busy ? (
        <Progress
          style={{ width: 220, margin: 0 }}
          size="small"
          percent={percent ?? 0}
          status="active"
          showInfo={percent != null}
        />
      ) : null}
      <span className={status === "error" ? "ping-bad" : "dim"} style={{ fontSize: 12 }}>
        {status === "up-to-date" && "You're on the latest version"}
        {status === "available" && update && `Version ${update.version} is available`}
        {status === "installing" && "Installing… the app will restart"}
        {status === "error" && (error ?? "Update failed")}
      </span>
    </div>
  );
}

export default function AboutSection({ engineVersion }: { engineVersion: string | null | undefined }) {
  const appInfo = useQuery({
    queryKey: queryKeys.appInfo(),
    queryFn: async () => ({ version: await getVersion(), tauri: await getTauriVersion() }),
    staleTime: Number.POSITIVE_INFINITY,
  });

  return (
    <div className="card">
      <div className="section-title">About</div>
      <div className="mono dim" style={{ display: "flex", gap: 24, flexWrap: "wrap" }}>
        <span>container-gui {appInfo.data?.version ?? "—"}</span>
        <span>tauri {appInfo.data?.tauri ?? "—"}</span>
        <span>docker engine {engineVersion ?? "—"}</span>
      </div>
      <UpdateControls />
    </div>
  );
}
