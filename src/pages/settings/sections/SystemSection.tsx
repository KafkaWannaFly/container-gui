import { useQuery } from "@tanstack/react-query";
import { App, Divider, Select } from "antd";
import { queryKeys } from "../../../lib/queryClient";
import { getAutostartEnabled, setAutostart } from "../../../services/tauriApi";
import { useSystemPreferences } from "../../../stores/preferencesStore";

export default function SystemSection() {
  const { message } = App.useApp();
  const { closeToTray, autoStart, setSystem } = useSystemPreferences();
  const autostart = useQuery({ queryKey: queryKeys.autostart(), queryFn: getAutostartEnabled });
  // The OS registration is the source of truth; the stored pick only bridges
  // the first check (e.g. autostart removed outside the app).
  const startInTray = autostart.data ?? autoStart;

  const handleAutostart = (value: string) => {
    const enabled = value === "tray";
    setSystem({ autoStart: enabled });
    void setAutostart(enabled)
      .catch((err: Error) => message.error(err.message))
      .finally(() => void autostart.refetch());
  };

  return (
    <div className="card">
      <div className="section-title">System</div>
      <Divider style={{ margin: "0 0 16px" }} />
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16 }}>
          <div>
            <div style={{ color: "var(--bone)" }}>When closing</div>
            <div className="dim" style={{ fontSize: 12 }}>
              Hide to the system tray and keep running, or exit the app.
            </div>
          </div>
          <Select
            aria-label="When closing"
            style={{ width: 240, flex: "0 0 auto" }}
            value={closeToTray ? "tray" : "exit"}
            onChange={(value) => setSystem({ closeToTray: value === "tray" })}
            options={[
              { value: "tray", label: "Run in tray" },
              { value: "exit", label: "Exit" },
            ]}
          />
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16 }}>
          <div>
            <div style={{ color: "var(--bone)" }}>At system startup</div>
            <div className="dim" style={{ fontSize: 12 }}>
              Launch automatically when you sign in to your computer, hidden in the tray.
            </div>
          </div>
          <Select
            aria-label="At system startup"
            style={{ width: 240, flex: "0 0 auto" }}
            loading={autostart.isLoading}
            value={startInTray ? "tray" : "none"}
            onChange={handleAutostart}
            options={[
              { value: "tray", label: "Run in tray" },
              { value: "none", label: "Don't run" },
            ]}
          />
        </div>
      </div>
    </div>
  );
}
