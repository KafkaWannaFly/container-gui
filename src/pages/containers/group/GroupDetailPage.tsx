import { App, Button, Result, Spin } from "antd";
import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ApartmentOutlined,
  ArrowLeftOutlined,
  BuildOutlined,
  CloudDownloadOutlined,
  CopyOutlined,
  DeleteOutlined,
  DisconnectOutlined,
  FileTextOutlined,
  InfoCircleOutlined,
  LineChartOutlined,
  PlayCircleOutlined,
  PoweroffOutlined,
  ReloadOutlined,
  SettingOutlined,
  SyncOutlined,
} from "../../../components/icons";
import TabTransition from "../../../components/TabTransition";
import { usePageCommands } from "../../../hooks/usePageCommands";
import ConfigTab from "./ConfigTab";
import { GroupHeader } from "./detail/GroupHeader";
import { hasOrphanContainers } from "./detail/model";
import { useGroupActions } from "./detail/useGroupActions";
import { useGroupData } from "./detail/useGroupData";
import EnvTab from "./EnvTab";
import InfoTab from "./InfoTab";
import LogsTab from "./LogsTab";
import MonitorTab from "./MonitorTab";

export default function GroupDetailPage() {
  const { project = "" } = useParams();
  const navigate = useNavigate();
  const { message } = App.useApp();
  const [tab, setTab] = useState("logs");
  const [logSolo, setLogSolo] = useState<string | null>(null);

  const data = useGroupData(project, tab);
  const actions = useGroupActions({
    workdir: data.workdir,
    files: data.files,
    containers: data.containers,
    services: data.services,
    activeProfiles: data.activeProfiles,
    states: data.states,
  });

  const running = data.containers.filter((ctr) => ctr.state === "running").length;
  const total = data.containers.length;
  const active = data.containers.some((ctr) => ctr.state !== "exited");
  const allUp = total > 0 && running === total;
  const hasOrphans = hasOrphanContainers(data.containers, data.services);
  const canRun = Boolean(data.workdir) && !actions.pending;
  const changeTab = (key: string) => {
    if (key === "logs") setLogSolo(null);
    setTab(key);
  };
  const tabMeta = [
    { key: "logs", icon: <FileTextOutlined />, label: "Logs" },
    { key: "info", icon: <InfoCircleOutlined />, label: "Info" },
    { key: "env", icon: <SettingOutlined />, label: "Environment" },
    { key: "monitor", icon: <LineChartOutlined />, label: "Monitor" },
    { key: "config", icon: <ApartmentOutlined />, label: "Config" },
  ];

  usePageCommands([
    {
      id: "group.back",
      group: "Group",
      label: "Back to containers",
      keywords: "back containers compose group",
      icon: <ArrowLeftOutlined />,
      action: () => void navigate("/containers"),
    },
    {
      id: "group.up",
      group: "Group",
      label: running === 0 ? "Start compose project" : "Start stopped compose services",
      keywords: "start up compose project group services",
      icon: <PlayCircleOutlined />,
      badge: `${running}/${total} running`,
      disabled: !canRun || allUp,
      action: () => actions.run("up", { label: "docker compose up -d" }),
    },
    {
      id: "group.restart",
      group: "Group",
      label: "Restart compose project",
      keywords: "restart reload compose project group",
      icon: <ReloadOutlined />,
      disabled: !canRun || !active,
      action: () => actions.run("restart", { label: "docker compose restart" }),
    },
    {
      id: "group.stop",
      group: "Group",
      label: "Stop compose project",
      keywords: "stop compose project group services",
      icon: <PoweroffOutlined />,
      danger: true,
      disabled: !canRun || !active,
      action: () => actions.run("stop", { label: "docker compose stop" }),
    },
    {
      id: "group.pull",
      group: "Group",
      label: "Pull compose images",
      keywords: "pull images compose group",
      icon: <CloudDownloadOutlined />,
      disabled: !canRun,
      action: () => actions.run("pull", { label: "docker compose pull" }),
    },
    {
      id: "group.build",
      group: "Group",
      label: "Build compose services",
      keywords: "build compose group services",
      icon: <BuildOutlined />,
      disabled: !canRun,
      action: () => actions.run("build", { label: "docker compose build" }),
    },
    {
      id: "group.recreate",
      group: "Group",
      label: "Recreate outdated compose services",
      keywords: "recreate up outdated compose group",
      icon: <SyncOutlined />,
      disabled: !canRun,
      action: () => actions.run("up", { label: "docker compose up -d" }),
    },
    {
      id: "group.force-recreate",
      group: "Group",
      label: "Force recreate all compose services",
      keywords: "force recreate compose group services",
      icon: <SyncOutlined />,
      disabled: !canRun,
      action: () => actions.run("force-recreate", { label: "docker compose up -d --force-recreate" }),
    },
    {
      id: "group.copy-name",
      group: "Group",
      label: "Copy compose project name",
      keywords: "copy project name compose group",
      icon: <CopyOutlined />,
      action: () => {
        void navigator.clipboard
          .writeText(data.config?.config.name ?? project)
          .then(() => message.success("Project name copied"));
      },
    },
    {
      id: "group.copy-config",
      group: "Group",
      label: "Copy resolved compose config",
      keywords: "copy resolved config compose group",
      icon: <CopyOutlined />,
      disabled: !data.config,
      action: () => {
        if (!data.config) return;
        void navigator.clipboard
          .writeText(data.config.resolved)
          .then(() => message.success("Resolved config copied"));
      },
    },
    {
      id: "group.remove-orphans",
      group: "Group",
      label: "Remove orphan containers",
      keywords: "remove orphans compose group",
      icon: <DisconnectOutlined />,
      disabled: !canRun || !hasOrphans,
      action: actions.removeOrphans,
    },
    {
      id: "group.down",
      group: "Group",
      label: "Take compose project down",
      keywords: "down stop remove compose project group",
      icon: <DeleteOutlined />,
      danger: true,
      disabled: !canRun,
      action: () => actions.down(false),
    },
    {
      id: "group.down-volumes",
      group: "Group",
      label: "Take compose project down and delete volumes",
      keywords: "down remove delete volumes compose project group",
      icon: <DeleteOutlined />,
      danger: true,
      disabled: !canRun,
      action: () => actions.down(true),
    },
    ...tabMeta.map((item) => ({
      id: `group.tab.${item.key}`,
      group: "Tabs",
      label: `Show ${item.label} tab`,
      keywords: `tab ${item.label} compose group`,
      icon: item.icon,
      badge: tab === item.key ? "current" : undefined,
      action: () => changeTab(item.key),
    })),
  ]);

  if (data.containersQuery.isLoading) {
    return (
      <div className="page" style={{ display: "flex", justifyContent: "center", paddingTop: 80 }}>
        <Spin />
      </div>
    );
  }

  if (!data.containers.length) {
    return (
      <Result
        status="404"
        title="Project not found"
        subTitle={`No containers are labelled with the compose project "${project}".`}
        extra={<Button onClick={() => void navigate("/containers")}>Back to containers</Button>}
      />
    );
  }

  const openContainer = (id: string, target: string) => {
    void navigate(`/containers/${id}?tab=${target}`);
  };

  const body =
    tab === "logs" ? (
      <LogsTab key={logSolo ?? "all"} containers={data.containers} states={data.states} solo={logSolo} />
    ) : tab === "env" ? (
      <EnvTab
        containers={data.containers}
        inspectById={data.inspectById}
        imageById={data.imageById}
        states={data.states}
        onOpenContainer={openContainer}
      />
    ) : tab === "monitor" ? (
      <MonitorTab containers={data.containers} states={data.states} />
    ) : !data.config ? (
      data.composeQuery.isError || !data.workdir || !data.files.length ? (
        <Result
          status="warning"
          title="Could not read the compose project"
          subTitle={
            data.composeQuery.error instanceof Error
              ? data.composeQuery.error.message
              : !data.workdir || !data.files.length
                ? "Compose working directory or config file labels are missing on these containers."
                : String(data.composeQuery.error)
          }
          extra={
            data.workdir && data.files.length ? (
              <Button onClick={() => void data.composeQuery.refetch()}>Retry</Button>
            ) : undefined
          }
        />
      ) : (
        <div style={{ display: "flex", justifyContent: "center", padding: 48 }}>
          <Spin />
        </div>
      )
    ) : tab === "info" ? (
      <InfoTab
        config={data.config}
        containers={data.containers}
        byService={data.byService}
        services={data.services}
        activeProfiles={data.activeProfiles}
        statsById={data.statsById}
        inspectById={data.inspectById}
        states={data.states}
        serviceStates={data.serviceStates}
        onOpenContainer={openContainer}
        onLogs={(id) => {
          setLogSolo(id);
          setTab("logs");
        }}
        onScale={actions.scale}
        onToggleProfile={actions.toggleProfile}
        act={actions.act}
        pause={actions.pause}
      />
    ) : (
      <ConfigTab config={data.config} />
    );

  return (
    <div>
      <GroupHeader
        project={project}
        config={data.config}
        workdir={data.workdir}
        containers={data.containers}
        services={data.services}
        activeProfiles={data.activeProfiles}
        statsById={data.statsById}
        pending={actions.pending}
        tab={tab}
        onBack={() => void navigate(-1)}
        onTabChange={changeTab}
        run={actions.run}
        removeOrphans={actions.removeOrphans}
        down={actions.down}
      />

      <div className="detail-body page" style={{ maxWidth: 1200, margin: "0 auto" }}>
        <TabTransition tabKey={tab}>{body}</TabTransition>
      </div>
    </div>
  );
}
