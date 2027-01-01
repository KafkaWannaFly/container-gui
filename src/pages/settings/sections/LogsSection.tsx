import { Alert, Checkbox, Divider, InputNumber } from "antd";
import { useState } from "react";
import { useLogsPreferences } from "../../../stores/preferencesStore";

const FALLBACK_STREAM_LIMIT = 30;

export default function LogsSection() {
  const { maxStreams, setLogs } = useLogsPreferences();
  const [lastNumeric, setLastNumeric] = useState<number>(maxStreams ?? FALLBACK_STREAM_LIMIT);

  const changeLimit = (value: number | null) => {
    if (typeof value !== "number" || !Number.isFinite(value) || value < 1) return;
    const next = Math.floor(value);
    setLastNumeric(next);
    setLogs({ maxStreams: next });
  };

  const toggleUnlimited = (unlimited: boolean) => {
    if (unlimited) setLogs({ maxStreams: null });
    else setLogs({ maxStreams: lastNumeric >= 1 ? lastNumeric : FALLBACK_STREAM_LIMIT });
  };

  return (
    <div className="card">
      <div className="section-title">Logs</div>
      <Divider style={{ margin: "0 0 16px" }} />
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 16,
            flexWrap: "wrap",
          }}
        >
          <div>
            <div style={{ color: "var(--bone)" }}>Log stream limit</div>
            <div className="dim" style={{ fontSize: 12 }}>
              Maximum log sources streamed at once on the Logs page. Applies on the next selection.
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 12, flex: "0 0 auto" }}>
            <InputNumber
              aria-label="Log stream limit"
              min={1}
              precision={0}
              step={10}
              style={{ width: 130 }}
              value={maxStreams ?? lastNumeric}
              disabled={maxStreams === null}
              onChange={changeLimit}
            />
            <Checkbox checked={maxStreams === null} onChange={(e) => toggleUnlimited(e.target.checked)}>
              No limit
            </Checkbox>
          </div>
        </div>

        <Alert
          type="warning"
          showIcon
          title={
            maxStreams === null
              ? "No limit set on log streams"
              : "Stream limits affect engine and cluster load"
          }
          description={
            <div>
              Every selected source opens its own log connection on the Docker engine or the Kubernetes
              kubelet API. High limits can increase CPU, memory, and network usage, slow down the app, or make
              container and cluster APIs less responsive.
              {maxStreams === null
                ? " With No limit enabled, selecting All or large namespaces can open hundreds of concurrent streams at once."
                : ""}
            </div>
          }
        />
      </div>
    </div>
  );
}
