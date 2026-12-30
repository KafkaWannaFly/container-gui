import { Button, Divider, Input, Select, Tooltip } from "antd";
import { useState } from "react";
import ConnectionDot from "../../../components/ConnectionDot";
import {
  CloudDownloadOutlined,
  DeleteOutlined,
  PlusOutlined,
  ReloadOutlined,
} from "../../../components/icons";
import type { useEndpointSwitcher } from "../../../hooks/useEndpointSwitcher";
import { usePageCommands } from "../../../hooks/usePageCommands";
import { hostPlatform, hostPlatformName } from "../../../lib/platform";
import { useConnectionStore } from "../../../stores/connectionStore";

type EndpointSwitcher = ReturnType<typeof useEndpointSwitcher>;

interface EndpointSelectProps {
  switcher: EndpointSwitcher;
  customInput: string;
  onCustomInputChange: (value: string) => void;
  onAddEndpoint: () => void;
  onRemoveEndpoint: (host: string) => void;
}

function EndpointSelect({
  switcher,
  customInput,
  onCustomInputChange,
  onAddEndpoint,
  onRemoveEndpoint,
}: EndpointSelectProps) {
  const { options, value, switchTo, switching, onDropdownOpenChange, contexts, status } = switcher;

  return (
    <Select
      aria-label="Endpoint"
      style={{ flex: 1, minWidth: 0 }}
      loading={contexts.isLoading || status.isLoading || switching}
      {...(value ? { value } : {})}
      placeholder="Select or add a Docker endpoint"
      onChange={switchTo}
      onOpenChange={onDropdownOpenChange}
      options={options}
      labelRender={({ value: val }) => {
        const opt = options.find((o) => o.value === val);
        const host = opt?.host ?? String(val);
        return (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <ConnectionDot reachable={opt?.reachable ?? false} />
            {opt?.name ? (
              <>
                <span>{opt.name}</span>
                <span className="dim">·</span>
              </>
            ) : null}
            <span className="mono">{host}</span>
          </span>
        );
      }}
      optionRender={(option) => {
        const { name, host, reachable } = option.data;
        return (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
            }}
          >
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                minWidth: 0,
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              <ConnectionDot reachable={reachable} />
              {name ? (
                <>
                  <span>{name}</span>
                  <span className="dim">·</span>
                </>
              ) : null}
              <span className="mono" style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                {host}
              </span>
            </span>
            <Button
              type="text"
              size="small"
              aria-label={`Remove ${host}`}
              icon={<DeleteOutlined />}
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onRemoveEndpoint(host);
              }}
            />
          </div>
        );
      }}
      popupRender={(menu) => (
        <>
          {menu}
          <Divider style={{ margin: "6px 0" }} />
          <div style={{ display: "flex", gap: 8, padding: "4px 8px 6px" }}>
            <Input
              className="mono"
              size="small"
              value={customInput}
              onChange={(e) => onCustomInputChange(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter") {
                  e.preventDefault();
                  onAddEndpoint();
                }
              }}
              placeholder={
                hostPlatform() === "windows"
                  ? "unix:///var/run/docker.sock · npipe:////./pipe/docker_engine · tcp://127.0.0.1:2375"
                  : "unix:///var/run/docker.sock · tcp://127.0.0.1:2375"
              }
            />
            <Button
              size="small"
              icon={<PlusOutlined />}
              disabled={!customInput.trim()}
              onMouseDown={(e) => e.preventDefault()}
              onClick={onAddEndpoint}
            >
              Add
            </Button>
          </div>
        </>
      )}
    />
  );
}

interface DockerConnectionSectionProps {
  switcher: EndpointSwitcher;
  onOpenSetup: () => void;
}

export default function DockerConnectionSection({ switcher, onOpenSetup }: DockerConnectionSectionProps) {
  const addEndpoint = useConnectionStore((state) => state.addEndpoint);
  const removeEndpoint = useConnectionStore((state) => state.removeEndpoint);
  const resetRemovedEndpoints = useConnectionStore((state) => state.resetRemovedEndpoints);
  const [customInput, setCustomInput] = useState("");
  const { resetProbes, contexts, status } = switcher;

  const handleAddEndpoint = () => {
    const next = customInput.trim();
    if (!next) return;
    addEndpoint(next);
    setCustomInput("");
  };

  const handleScanContexts = () => {
    resetRemovedEndpoints();
    // Drop learned engine identities so the next dropdown open re-probes;
    // endpoints may have been re-pointed at another engine since.
    resetProbes();
    void contexts.refetch();
  };

  const engineUnavailable =
    status.isError || status.data?.state === "standby" || status.data?.state === "error";

  usePageCommands([
    {
      id: "settings.engine-setup",
      group: "Settings",
      label: "Set up container engine",
      keywords: "install setup engine docker podman wizard",
      icon: <CloudDownloadOutlined />,
      badge: engineUnavailable ? "disconnected" : undefined,
      action: onOpenSetup,
    },
    {
      id: "settings.engine-install-extra",
      group: "Settings",
      label: "Install extra Docker engines",
      keywords: "install extra engine docker podman wsl",
      icon: <CloudDownloadOutlined />,
      action: onOpenSetup,
    },
    {
      id: "settings.docker-scan",
      group: "Settings",
      label: "Scan Docker contexts",
      keywords: "scan refresh docker contexts endpoints",
      icon: <ReloadOutlined />,
      badge: contexts.isFetching ? "scanning" : undefined,
      disabled: contexts.isFetching,
      action: handleScanContexts,
    },
  ]);

  return (
    <>
      {status.isError || status.data?.state === "standby" || status.data?.state === "error" ? (
        <div className="card">
          <div className="section-title">Container engine</div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16 }}>
            <div>
              <div style={{ color: "var(--bone)" }}>No engine connected</div>
              <div className="dim" style={{ fontSize: 12 }}>
                {hostPlatform() === "windows"
                  ? "Install a backend-only engine (Podman or Docker Engine in WSL) — no Docker Desktop required."
                  : `Engine installation is not yet available on ${hostPlatformName()}.`}
              </div>
            </div>
            <Button type="primary" onClick={onOpenSetup}>
              Set up container engine
            </Button>
          </div>
        </div>
      ) : null}
      <div className="card">
        <div className="section-title">Docker connection</div>
        <div>
          <div className="label">Endpoint</div>
          <div style={{ display: "flex", gap: 8 }}>
            <EndpointSelect
              switcher={switcher}
              customInput={customInput}
              onCustomInputChange={setCustomInput}
              onAddEndpoint={handleAddEndpoint}
              onRemoveEndpoint={removeEndpoint}
            />
            <Button icon={<ReloadOutlined />} loading={contexts.isFetching} onClick={handleScanContexts}>
              Scan
            </Button>
            <Tooltip title="Install extra docker engines">
              <Button icon={<CloudDownloadOutlined />} onClick={onOpenSetup}>
                Install Extra
              </Button>
            </Tooltip>
          </div>
        </div>
      </div>
    </>
  );
}
