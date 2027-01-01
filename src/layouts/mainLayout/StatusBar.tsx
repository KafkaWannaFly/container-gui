import { Button } from "antd";
import whale from "../../assets/whale.png";
import ConnectionDot from "../../components/ConnectionDot";
import { DownOutlined } from "../../components/icons";
import { endpointOrigin } from "../../lib/endpointOrigin";
import type { DockerStatus } from "../../types/docker";
import ClusterDropUp from "./ClusterDropUp";
import EndpointDropUp from "./EndpointDropUp";

interface StatusBarProps {
  status: DockerStatus | undefined;
  shownEndpoint: string | null;
  linked: boolean;
  connected: boolean;
  endpointLabel: string;
}

export default function StatusBar({
  status,
  shownEndpoint,
  linked,
  connected,
  endpointLabel,
}: StatusBarProps) {
  return (
    <footer className="statusbar">
      <div className="statusbar-item">
        {status && shownEndpoint ? (
          <EndpointDropUp
            header={
              <div className="endpoint-dropup-header">
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <ConnectionDot reachable={connected} />
                  <span style={{ color: "var(--paper)", flex: 1, minWidth: 0 }}>{endpointLabel}</span>
                </div>
                <div className="mono dim" style={{ overflowWrap: "anywhere" }}>
                  {shownEndpoint}
                </div>
                {connected ? (
                  <div className="mono dim">
                    Engine {status.engineVersion ?? "—"} · API {status.apiVersion ?? "—"} · {status.os ?? "—"}
                    /{status.arch ?? "—"}
                  </div>
                ) : linked ? (
                  <div className="ping-bad" style={{ textTransform: "capitalize" }}>
                    {status.message ?? status.state}
                  </div>
                ) : (
                  <div className="ping-bad">
                    Not connected · session is on {endpointOrigin(status.endpoint, status.os)}
                  </div>
                )}
              </div>
            }
          >
            <Button
              type="text"
              className="mono truncate statusbar-endpoint statusbar-endpoint-switch"
              title="Switch endpoint"
            >
              <img
                src={whale}
                alt=""
                aria-hidden="true"
                style={{
                  width: 12,
                  height: 12,
                  display: "block",
                  flex: "0 0 auto",
                  filter: connected ? undefined : "grayscale(1) opacity(0.55)",
                }}
              />
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {endpointLabel}
              </span>
              <DownOutlined style={{ fontSize: 8, flex: "0 0 auto", transform: "rotate(180deg)" }} />
            </Button>
          </EndpointDropUp>
        ) : (
          <span className="mono truncate statusbar-endpoint">
            <img
              src={whale}
              alt=""
              aria-hidden="true"
              style={{
                width: 12,
                height: 12,
                display: "block",
                flex: "0 0 auto",
                filter: connected ? undefined : "grayscale(1) opacity(0.55)",
              }}
            />
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {endpointLabel}
            </span>
          </span>
        )}
      </div>
      <div className="statusbar-item">
        <ClusterDropUp />
      </div>
    </footer>
  );
}
