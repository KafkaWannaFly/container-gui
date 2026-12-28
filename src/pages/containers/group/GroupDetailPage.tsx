import { Button, Result, Spin } from "antd";
import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import TabTransition from "../../../components/TabTransition";
import ConfigTab from "./ConfigTab";
import { GroupHeader } from "./detail/GroupHeader";
import { useGroupActions } from "./detail/useGroupActions";
import { useGroupData } from "./detail/useGroupData";
import EnvTab from "./EnvTab";
import InfoTab from "./InfoTab";
import LogsTab from "./LogsTab";
import MonitorTab from "./MonitorTab";

export default function GroupDetailPage() {
  const { project = "" } = useParams();
  const navigate = useNavigate();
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
        onTabChange={(key) => {
          if (key === "logs") setLogSolo(null);
          setTab(key);
        }}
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
