import { App, Button, Dropdown, type MenuProps, Tabs, Tooltip } from "antd";
import { Link } from "react-router-dom";
import {
  ApartmentOutlined,
  ArrowLeftOutlined,
  BuildOutlined,
  CloudDownloadOutlined,
  CopyOutlined,
  DeleteOutlined,
  DisconnectOutlined,
  FileTextOutlined,
  FolderOpenOutlined,
  InfoCircleOutlined,
  LineChartOutlined,
  MoreOutlined,
  PlayCircleOutlined,
  PoweroffOutlined,
  ReloadOutlined,
  SettingOutlined,
  SyncOutlined,
} from "../../../../components/icons";
import { Pill } from "../../../../components/ui";
import type { ComposeProject, ContainerStats, ContainerSummary } from "../../../../types/docker";
import { formatBytes } from "../../../../types/docker";
import type { ServiceInfo } from "../model";
import { groupHealth, groupMetrics, hasOrphanContainers } from "./model";
import type { RunComposeOpts } from "./useGroupActions";

const GROUP_TABS = [
  {
    key: "logs",
    label: (
      <span>
        <FileTextOutlined /> Logs
      </span>
    ),
  },
  {
    key: "info",
    label: (
      <span>
        <InfoCircleOutlined /> Info
      </span>
    ),
  },
  {
    key: "env",
    label: (
      <span>
        <SettingOutlined /> Environment
      </span>
    ),
  },
  {
    key: "monitor",
    label: (
      <span>
        <LineChartOutlined /> Monitor
      </span>
    ),
  },
  {
    key: "config",
    label: (
      <span>
        <ApartmentOutlined /> Config
      </span>
    ),
  },
];

function buildMoreItems({
  project,
  config,
  hasOrphans,
  message,
  run,
  removeOrphans,
  down,
}: {
  project: string;
  config: ComposeProject | undefined;
  hasOrphans: boolean;
  message: ReturnType<typeof App.useApp>["message"];
  run: (action: string, opts?: RunComposeOpts) => void;
  removeOrphans: () => void;
  down: (volumes: boolean) => void;
}): NonNullable<MenuProps["items"]> {
  return [
    {
      key: "pull",
      icon: <CloudDownloadOutlined />,
      label: "Pull images",
      onClick: () => run("pull", { label: "docker compose pull" }),
    },
    {
      key: "build",
      icon: <BuildOutlined />,
      label: "Build",
      onClick: () => run("build", { label: "docker compose build" }),
    },
    {
      key: "recreate",
      icon: <SyncOutlined />,
      label: "Recreate outdated",
      onClick: () => run("up", { label: "docker compose up -d" }),
    },
    {
      key: "force",
      icon: <SyncOutlined />,
      label: "Force recreate all",
      onClick: () => run("force-recreate", { label: "docker compose up -d --force-recreate" }),
    },
    { type: "divider" },
    {
      key: "cpn",
      icon: <CopyOutlined />,
      label: "Copy project name",
      onClick: () =>
        void navigator.clipboard
          .writeText(config?.config.name ?? project)
          .then(() => message.success("Project name copied")),
    },
    {
      key: "cfg",
      icon: <FileTextOutlined />,
      label: "Copy resolved config",
      onClick: () =>
        config &&
        void navigator.clipboard
          .writeText(config.resolved)
          .then(() => message.success("Resolved config copied")),
    },
    { type: "divider" },
    {
      key: "orph",
      icon: <DisconnectOutlined />,
      disabled: !hasOrphans,
      label: "Remove orphans",
      onClick: removeOrphans,
    },
    { key: "down", icon: <DeleteOutlined />, danger: true, label: "Down", onClick: () => down(false) },
    {
      key: "downv",
      icon: <DeleteOutlined />,
      danger: true,
      label: "Down + delete volumes",
      onClick: () => down(true),
    },
  ];
}

function GroupStatsBar({
  containers,
  running,
  cpu,
  memory,
  top,
  volumeCount,
}: {
  containers: ContainerSummary[];
  running: number;
  cpu: number;
  memory: number;
  top: { name: string; memory: number } | null;
  volumeCount: number;
}) {
  return (
    <div className="stats">
      <div className="stat">
        <div className="k">Containers</div>
        <div className="v">
          {running}
          <small style={{ display: "inline", marginLeft: 5, marginTop: 0 }}>
            / {containers.length} running
          </small>
        </div>
        <div className="g-run-bar">
          {containers.map((ctr) => (
            <Tooltip key={ctr.id} title={`${(ctr.names[0] ?? "").replace(/^\//, "")} · ${ctr.state}`}>
              <span
                style={{
                  background: `var(--${ctr.state === "running" ? "green" : ctr.state === "paused" ? "amber" : ctr.state === "exited" ? "coral" : "fog"})`,
                }}
              />
            </Tooltip>
          ))}
        </div>
      </div>
      <div className="stat">
        <div className="k">CPU</div>
        <div className="v">
          {(cpu / 100).toFixed(2)} cpu<small>sum</small>
        </div>
      </div>
      <div className="stat">
        <div className="k">Memory</div>
        <div className="v">
          {memory > 0 ? formatBytes(memory, 1) : "0 B"}
          {top ? (
            <small>
              top: {top.name} {formatBytes(top.memory, 1)}
            </small>
          ) : null}
        </div>
      </div>
      <div className="stat">
        <div className="k">Volumes</div>
        <div className="v">{volumeCount}</div>
      </div>
    </div>
  );
}

export function GroupHeader({
  project,
  config,
  workdir,
  containers,
  services,
  activeProfiles,
  statsById,
  pending,
  tab,
  onBack,
  onTabChange,
  run,
  removeOrphans,
  down,
}: {
  project: string;
  config: ComposeProject | undefined;
  workdir: string | null;
  containers: ContainerSummary[];
  services: ServiceInfo[];
  activeProfiles: string[];
  statsById: Map<string, ContainerStats>;
  pending: boolean;
  tab: string;
  onBack: () => void;
  onTabChange: (key: string) => void;
  run: (action: string, opts?: RunComposeOpts) => void;
  removeOrphans: () => void;
  down: (volumes: boolean) => void;
}) {
  const { message } = App.useApp();
  const running = containers.filter((ctr) => ctr.state === "running").length;
  const active = containers.some((ctr) => ctr.state !== "exited");
  const allUp = running === containers.length;
  const health = groupHealth(running, containers.length);
  const { cpu, memory, top } = groupMetrics(containers, statsById);
  const moreItems = buildMoreItems({
    project,
    config,
    hasOrphans: hasOrphanContainers(containers, services),
    message,
    run,
    removeOrphans,
    down,
  });

  return (
    <div className="detail-head">
      <div className="detail-head-inner">
        <div className="crumbs">
          <Link to="/containers">Containers</Link>
          <span>/</span>
          <span style={{ color: "var(--fog)" }}>{config?.config.name ?? project}</span>
        </div>

        <div className="head-row">
          <Button type="text" icon={<ArrowLeftOutlined />} aria-label="Back to containers" onClick={onBack} />
          <div style={{ flex: 1, minWidth: 240 }}>
            <div className="detail-title">
              <FolderOpenOutlined style={{ color: "var(--fog)", fontSize: 18 }} />
              {config?.config.name ?? project}
              <Pill tone="teal">compose</Pill>
              <Pill tone={health[0]}>{health[1]}</Pill>
            </div>
            <div className="detail-sub">
              <span className="mono">{workdir ?? "—"}</span>
              <span className="dim">·</span>
              <span className="mono dim">
                {services.length} services · {containers.length} containers
              </span>
              {activeProfiles.length ? (
                <>
                  <span className="dim">·</span>
                  <span className="mono dim">profiles: {activeProfiles.join(", ")}</span>
                </>
              ) : null}
            </div>
          </div>

          <div className="toolbar">
            {!allUp ? (
              <Button
                type="primary"
                icon={<PlayCircleOutlined />}
                disabled={pending}
                onClick={() => run("up", { label: "docker compose up -d" })}
              >
                {running === 0 ? "Start" : `Start ${containers.length - running} stopped`}
              </Button>
            ) : null}
            <Button
              icon={<ReloadOutlined />}
              disabled={!active || pending}
              onClick={() => run("restart", { label: "docker compose restart" })}
            >
              Restart
            </Button>
            <Button
              danger
              icon={<PoweroffOutlined />}
              disabled={!active || pending}
              onClick={() => run("stop", { label: "docker compose stop" })}
            >
              Stop
            </Button>
            <Dropdown menu={{ items: moreItems }} trigger={["click"]} placement="bottomRight">
              <Button icon={<MoreOutlined />} aria-label="More actions" />
            </Dropdown>
          </div>
        </div>

        <GroupStatsBar
          containers={containers}
          running={running}
          cpu={cpu}
          memory={memory}
          top={top}
          volumeCount={Object.keys(config?.config.volumes ?? {}).length}
        />

        <Tabs activeKey={tab} onChange={onTabChange} items={GROUP_TABS} />
      </div>
    </div>
  );
}
