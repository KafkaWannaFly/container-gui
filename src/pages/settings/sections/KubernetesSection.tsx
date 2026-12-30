import { App, Button, Divider, Input, Select } from "antd";
import { useState } from "react";
import ConnectionDot from "../../../components/ConnectionDot";
import {
  DeleteOutlined,
  PauseCircleOutlined,
  PlayCircleOutlined,
  PlusOutlined,
  ReloadOutlined,
  StopOutlined,
} from "../../../components/icons";
import { useClusterSwitcher } from "../../../hooks/useClusterSwitcher";
import { usePageCommands } from "../../../hooks/usePageCommands";
import { hostPlatformName } from "../../../lib/platform";
import { useClusterLifecycleStore } from "../../../stores/clusterLifecycleStore";
import { useKubernetesStore } from "../../../stores/kubernetesStore";
import type { KubeCluster } from "../../../types/kubernetes";

const sourceLabel = (item: KubeCluster | null) =>
  item?.source === "wsl" ? `WSL · ${item.distro}` : item ? hostPlatformName() : null;

interface ClusterStatusRowProps {
  selectedEndpoint: string;
  cluster: KubeCluster | null;
  busy: boolean;
  pending: { id: string; action: "start" | "stop" } | null;
  reachable: boolean;
  statusLoading: boolean;
  statusVersion: string | null | undefined;
  statusMessage: string | null | undefined;
  onRun: (cluster: KubeCluster, action: "start" | "stop") => void;
  onCancel: () => void;
}

function ClusterStatusRow({
  selectedEndpoint,
  cluster,
  busy,
  pending,
  reachable,
  statusLoading,
  statusVersion,
  statusMessage,
  onRun,
  onCancel,
}: ClusterStatusRowProps) {
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        gap: 16,
        marginTop: 12,
      }}
    >
      <div className="dim" style={{ fontSize: 12 }}>
        {busy
          ? pending?.action === "start"
            ? "Starting cluster…"
            : "Stopping cluster…"
          : !selectedEndpoint
            ? "No endpoint yet — start the cluster to assign one"
            : statusLoading
              ? "Probing cluster…"
              : reachable
                ? `Connected · ${statusVersion ?? "version unknown"}`
                : (statusMessage ?? "Not reachable")}
        {cluster ? ` · ${sourceLabel(cluster)}` : ""}
        {cluster && cluster.profile === null ? " · managed outside the app" : ""}
      </div>
      {cluster?.profile ? (
        <div style={{ display: "flex", gap: 8, flex: "0 0 auto" }}>
          <Button
            size="small"
            icon={<PlayCircleOutlined />}
            loading={busy && pending?.action === "start"}
            disabled={reachable || statusLoading || pending !== null}
            onClick={() => onRun(cluster, "start")}
          >
            Start
          </Button>
          <Button
            size="small"
            danger
            icon={<PauseCircleOutlined />}
            loading={busy && pending?.action === "stop"}
            disabled={!reachable || pending !== null}
            onClick={() => onRun(cluster, "stop")}
          >
            Stop
          </Button>
          {busy ? (
            <Button size="small" icon={<StopOutlined />} onClick={onCancel}>
              Cancel
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

interface ClusterSelectProps {
  switcher: ReturnType<typeof useClusterSwitcher>;
  pendingId: string | undefined;
  customInput: string;
  onCustomInputChange: (value: string) => void;
  onAddEndpoint: () => void;
  onRemoveId: (id: string) => void;
}

function ClusterSelect({
  switcher,
  pendingId,
  customInput,
  onCustomInputChange,
  onAddEndpoint,
  onRemoveId,
}: ClusterSelectProps) {
  const { options, value, switchTo, onDropdownOpenChange, clusters } = switcher;

  return (
    <Select
      aria-label="Kubernetes cluster"
      style={{ flex: 1, minWidth: 0 }}
      loading={clusters.isLoading}
      {...(value ? { value } : {})}
      placeholder="Select or add a Kubernetes cluster"
      onChange={switchTo}
      onOpenChange={onDropdownOpenChange}
      options={options}
      labelRender={({ value: val }) => {
        const opt = options.find((o) => o.value === val);
        return (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <ConnectionDot reachable={opt?.reachable ?? false} busy={pendingId === val} />
            <span>{opt?.name ?? String(val)}</span>
            <span className="dim">·</span>
            <span className="mono">{opt?.endpoint || "no endpoint yet"}</span>
          </span>
        );
      }}
      optionRender={(option) => {
        const opt = option.data;
        const source = sourceLabel(opt.cluster);
        return (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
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
              <ConnectionDot reachable={opt.reachable} busy={pendingId === opt.value} />
              <span>{opt.name}</span>
              {source ? (
                <>
                  <span className="dim">·</span>
                  <span className="dim">{source}</span>
                </>
              ) : null}
              <span className="dim">·</span>
              <span className="mono" style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                {opt.endpoint || "—"}
              </span>
            </span>
            <Button
              type="text"
              size="small"
              aria-label={`Remove ${opt.name}`}
              icon={<DeleteOutlined />}
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onRemoveId(opt.value);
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
              placeholder="https://127.0.0.1:6443 · https://127.0.0.1:16443"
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

export default function KubernetesSection() {
  // Shared with the status bar drop-up: both follow the same stored pick.
  const switcher = useClusterSwitcher();
  const { selected, rescan, clusters, status } = switcher;
  const { message } = App.useApp();
  const addEndpoint = useKubernetesStore((state) => state.addEndpoint);
  const removeId = useKubernetesStore((state) => state.removeId);
  const resetRemovedIds = useKubernetesStore((state) => state.resetRemovedIds);
  const [customInput, setCustomInput] = useState("");
  const pending = useClusterLifecycleStore((state) => state.pending);
  const run = useClusterLifecycleStore((state) => state.run);
  const cancel = useClusterLifecycleStore((state) => state.cancel);

  const reachable = status.data?.state === "connected";
  const cluster = selected?.cluster ?? null;
  const busy = pending !== null && cluster !== null && pending.id === cluster.id;

  const handleAddEndpoint = () => {
    const next = customInput.trim();
    if (!next) return;
    if (!addEndpoint(next)) {
      message.warning("Enter an http(s) URL, e.g. https://127.0.0.1:6443");
      return;
    }
    setCustomInput("");
  };

  const handleScan = () => {
    resetRemovedIds();
    rescan();
  };

  usePageCommands([
    {
      id: "settings.kube-scan",
      group: "Settings",
      label: "Scan Kubernetes clusters",
      keywords: "scan refresh kubernetes clusters contexts",
      icon: <ReloadOutlined />,
      badge: clusters.isFetching ? "scanning" : undefined,
      disabled: clusters.isFetching,
      action: handleScan,
    },
    {
      id: "settings.kube-start",
      group: "Settings",
      label: "Start Kubernetes cluster",
      keywords: "start kubernetes cluster",
      icon: <PlayCircleOutlined />,
      badge: cluster?.name,
      disabled: !cluster?.profile || reachable || status.isLoading || pending !== null,
      action: () => {
        if (cluster) run(cluster, "start");
      },
    },
    {
      id: "settings.kube-stop",
      group: "Settings",
      label: "Stop Kubernetes cluster",
      keywords: "stop kubernetes cluster",
      icon: <PauseCircleOutlined />,
      danger: true,
      badge: cluster?.name,
      disabled: !cluster?.profile || !reachable || pending !== null,
      action: () => {
        if (cluster) run(cluster, "stop");
      },
    },
    {
      id: "settings.kube-cancel",
      group: "Settings",
      label: "Cancel Kubernetes cluster action",
      keywords: "cancel stop kubernetes cluster lifecycle",
      icon: <StopOutlined />,
      disabled: !busy,
      action: cancel,
    },
  ]);

  return (
    <div className="card">
      <div className="section-title">Kubernetes</div>
      <div>
        <div className="label">Cluster</div>
        <div style={{ display: "flex", gap: 8 }}>
          <ClusterSelect
            switcher={switcher}
            pendingId={pending?.id}
            customInput={customInput}
            onCustomInputChange={setCustomInput}
            onAddEndpoint={handleAddEndpoint}
            onRemoveId={removeId}
          />
          <Button icon={<ReloadOutlined />} loading={clusters.isFetching} onClick={handleScan}>
            Scan
          </Button>
        </div>
        {selected ? (
          <ClusterStatusRow
            selectedEndpoint={selected.endpoint}
            cluster={cluster}
            busy={busy}
            pending={pending}
            reachable={reachable}
            statusLoading={status.isLoading}
            statusVersion={status.data?.version}
            statusMessage={status.data?.message}
            onRun={run}
            onCancel={cancel}
          />
        ) : null}
      </div>
    </div>
  );
}
