import type { MenuProps } from "antd";
import {
  CodeOutlined,
  FileTextOutlined,
  FolderOutlined,
  InfoCircleOutlined,
  PauseCircleOutlined,
  PlayCircleOutlined,
  PoweroffOutlined,
  ReloadOutlined,
} from "../../../../components/icons";
import type { ContainerSummary } from "../../../../types/docker";

export function createServiceRowMenuGroups({
  serviceNameSet,
  states,
  onLogs,
  onOpenContainer,
  act,
  pause,
}: {
  serviceNameSet: Set<string>;
  states: Map<string, string>;
  onLogs: (id: string) => void;
  onOpenContainer: (id: string, tab: string) => void;
  act: (ctr: ContainerSummary, verb: "start" | "stop" | "restart") => void;
  pause: (ctr: ContainerSummary) => void;
}) {
  return (ctr: ContainerSummary): MenuProps["items"][] => {
    if (!serviceNameSet.has(ctr.composeService ?? "")) return [];
    const state = states.get(ctr.id) ?? ctr.state;
    return [
      [
        { key: "lg", icon: <FileTextOutlined />, label: "Logs", onClick: () => onLogs(ctr.id) },
        {
          key: "fs",
          icon: <FolderOutlined />,
          label: "Files",
          onClick: () => onOpenContainer(ctr.id, "files"),
        },
        {
          key: "ex",
          icon: <CodeOutlined />,
          label: "Exec",
          disabled: state !== "running",
          onClick: () => onOpenContainer(ctr.id, "exec"),
        },
      ],
      [
        state === "running"
          ? {
              key: "stop",
              icon: <PoweroffOutlined />,
              label: "Stop",
              danger: true,
              onClick: () => act(ctr, "stop"),
            }
          : {
              key: "start",
              icon: <PlayCircleOutlined />,
              label: "Start",
              disabled: state !== "exited" && state !== "created" && state !== "dead",
              onClick: () => act(ctr, "start"),
            },
        {
          key: "rs",
          icon: <ReloadOutlined />,
          label: "Restart",
          disabled: state !== "running",
          onClick: () => act(ctr, "restart"),
        },
        state === "paused"
          ? { key: "unpause", icon: <PlayCircleOutlined />, label: "Resume", onClick: () => pause(ctr) }
          : {
              key: "pause",
              icon: <PauseCircleOutlined />,
              label: "Pause",
              disabled: state !== "running",
              onClick: () => pause(ctr),
            },
        {
          key: "op",
          icon: <InfoCircleOutlined />,
          label: "Open container",
          onClick: () => onOpenContainer(ctr.id, "info"),
        },
      ],
    ];
  };
}
