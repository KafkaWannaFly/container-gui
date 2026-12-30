import type { App, MenuProps } from "antd";
import type { NavigateFunction } from "react-router-dom";
import {
  DeleteOutlined,
  ExpandAltOutlined,
  FileTextOutlined,
  InfoCircleOutlined,
  MinusCircleOutlined,
  PauseCircleOutlined,
  PlayCircleOutlined,
  ReloadOutlined,
  ShrinkOutlined,
  StopOutlined,
  SyncOutlined,
} from "../../../components/icons";
import { Mono } from "../../../components/ui";
import { usePageCommands } from "../../../hooks/usePageCommands";
import { shortId } from "../../../types/docker";
import {
  actionApplies,
  type ActionKind,
  type ComposeGroupRow,
  type ContainerRow,
  groupEligibleIds,
  type Row,
} from "./model";

type MenuDeps = {
  modal: ReturnType<typeof App.useApp>["modal"];
  navigate: NavigateFunction;
  runAction: (id: string, action: ActionKind) => void;
  runGroupBatch: (children: ContainerRow[], action: ActionKind) => void;
};

function groupMenuGroups(
  row: ComposeGroupRow,
  { modal, navigate, runGroupBatch }: MenuDeps,
): MenuProps["items"][] {
  return [
    [
      {
        key: "start",
        label: "Start all",
        icon: <PlayCircleOutlined />,
        disabled: !groupEligibleIds(row.children, "start").length,
        onClick: () => runGroupBatch(row.children, "start"),
      },
      {
        key: "stop",
        label: "Stop all",
        icon: <MinusCircleOutlined />,
        disabled: !groupEligibleIds(row.children, "stop").length,
        onClick: () => runGroupBatch(row.children, "stop"),
      },
      {
        key: "restart",
        label: "Restart all",
        icon: <ReloadOutlined />,
        disabled: !groupEligibleIds(row.children, "restart").length,
        onClick: () => runGroupBatch(row.children, "restart"),
      },
      {
        key: "kill",
        label: "Terminate all",
        icon: <StopOutlined />,
        danger: true,
        disabled: !groupEligibleIds(row.children, "kill").length,
        onClick: () => {
          modal.confirm({
            title: "Terminate all containers in group?",
            centered: true,
            okText: "Terminate",
            okType: "danger",
            content: (
              <span>
                Running containers in <Mono>{row.project}</Mono> will be immediately terminated (SIGKILL).
              </span>
            ),
            onOk: () => runGroupBatch(row.children, "kill"),
          });
        },
      },
      {
        key: "pause",
        label: "Pause all",
        icon: <PauseCircleOutlined />,
        disabled: !groupEligibleIds(row.children, "pause").length,
        onClick: () => runGroupBatch(row.children, "pause"),
      },
      {
        key: "unpause",
        label: "Resume all",
        icon: <PlayCircleOutlined />,
        disabled: !groupEligibleIds(row.children, "unpause").length,
        onClick: () => runGroupBatch(row.children, "unpause"),
      },
    ],
    [
      {
        key: "details",
        label: "Group details",
        icon: <InfoCircleOutlined />,
        onClick: () => void navigate(`/containers/group/${encodeURIComponent(row.project)}`),
      },
    ],
    [
      {
        key: "remove",
        label: "Remove all",
        icon: <DeleteOutlined />,
        danger: true,
        onClick: () => {
          modal.confirm({
            title: "Remove compose group?",
            centered: true,
            okText: "Remove",
            okType: "danger",
            content: (
              <span>
                <Mono>{row.project}</Mono> and its {row.children.length} container
                {row.children.length === 1 ? "" : "s"} will be stopped and deleted.
              </span>
            ),
            onOk: () => runGroupBatch(row.children, "remove"),
          });
        },
      },
    ],
  ];
}

function containerMenuGroups(
  row: ContainerRow,
  { modal, navigate, runAction }: MenuDeps,
): MenuProps["items"][] {
  const paused = row.state === "paused";
  return [
    [
      {
        key: "start",
        label: "Start",
        icon: <PlayCircleOutlined />,
        disabled: !actionApplies("start", row.state),
        onClick: () => runAction(row.id, "start"),
      },
      {
        key: "stop",
        label: "Stop",
        icon: <MinusCircleOutlined />,
        disabled: !actionApplies("stop", row.state),
        onClick: () => runAction(row.id, "stop"),
      },
      {
        key: "restart",
        label: "Restart",
        icon: <ReloadOutlined />,
        disabled: !actionApplies("restart", row.state),
        onClick: () => runAction(row.id, "restart"),
      },
      {
        key: "kill",
        label: "Terminate",
        icon: <StopOutlined />,
        danger: true,
        disabled: !actionApplies("kill", row.state),
        onClick: () => {
          modal.confirm({
            title: "Terminate container?",
            centered: true,
            okText: "Terminate",
            okType: "danger",
            content: (
              <span>
                <Mono>{row.names[0] ?? shortId(row.id)}</Mono> will be immediately terminated (SIGKILL).
              </span>
            ),
            onOk: () => runAction(row.id, "kill"),
          });
        },
      },
      {
        key: paused ? "unpause" : "pause",
        label: paused ? "Resume" : "Pause",
        icon: paused ? <PlayCircleOutlined /> : <PauseCircleOutlined />,
        disabled: !actionApplies(paused ? "unpause" : "pause", row.state),
        onClick: () => runAction(row.id, paused ? "unpause" : "pause"),
      },
    ],
    [
      {
        key: "logs",
        label: "View logs",
        icon: <FileTextOutlined />,
        onClick: () => void navigate(`/containers/${row.id}?tab=logs`),
      },
      {
        key: "inspect",
        label: "Details",
        icon: <InfoCircleOutlined />,
        onClick: () => void navigate(`/containers/${row.id}`),
      },
    ],
    [
      {
        key: "remove",
        label: "Remove",
        icon: <DeleteOutlined />,
        danger: true,
        onClick: () => {
          modal.confirm({
            title: "Remove container?",
            centered: true,
            okText: "Remove",
            okType: "danger",
            content: (
              <span>
                <Mono>{row.names[0] ?? shortId(row.id)}</Mono> will be stopped and deleted.
              </span>
            ),
            onOk: () => runAction(row.id, "remove"),
          });
        },
      },
    ],
  ];
}

export function createRowMenuGroups(deps: MenuDeps) {
  return (row: Row): MenuProps["items"][] =>
    row.kind === "group" ? groupMenuGroups(row, deps) : containerMenuGroups(row, deps);
}

export function useContainerPageCommands({
  modal,
  selectedIds,
  eligibleIds,
  runBatch,
  onRefresh,
  allExpanded,
  hasGroups,
  onToggleAll,
}: {
  modal: ReturnType<typeof App.useApp>["modal"];
  selectedIds: string[];
  eligibleIds: (action: ActionKind) => string[];
  runBatch: (action: ActionKind) => void;
  onRefresh: () => void;
  allExpanded: boolean;
  hasGroups: boolean;
  onToggleAll: () => void;
}) {
  const startEligibleCount = eligibleIds("start").length;
  const stopEligibleCount = eligibleIds("stop").length;
  const pauseEligibleCount = eligibleIds("pause").length;
  const restartEligibleCount = eligibleIds("restart").length;

  usePageCommands([
    {
      id: "containers.refresh",
      group: "Containers",
      label: "Refresh containers",
      keywords: "refresh reload containers",
      icon: <SyncOutlined />,
      action: onRefresh,
    },
    {
      id: "containers.toggle-groups",
      group: "Containers",
      label: allExpanded ? "Collapse all compose groups" : "Expand all compose groups",
      keywords: "expand collapse groups compose tree",
      icon: allExpanded ? <ShrinkOutlined /> : <ExpandAltOutlined />,
      badge: allExpanded ? "expanded" : "collapsed",
      disabled: !hasGroups,
      action: onToggleAll,
    },
    {
      id: "containers.start-selected",
      group: "Selected",
      label: "Start selected containers",
      keywords: "start selected containers",
      icon: <PlayCircleOutlined />,
      badge: `${startEligibleCount} eligible`,
      disabled: !startEligibleCount,
      action: () => runBatch("start"),
    },
    {
      id: "containers.stop-selected",
      group: "Selected",
      label: "Stop selected containers",
      keywords: "stop selected containers",
      icon: <MinusCircleOutlined />,
      badge: `${stopEligibleCount} eligible`,
      disabled: !stopEligibleCount,
      action: () => runBatch("stop"),
    },
    {
      id: "containers.pause-selected",
      group: "Selected",
      label: "Pause selected containers",
      keywords: "pause selected containers",
      icon: <PauseCircleOutlined />,
      badge: `${pauseEligibleCount} eligible`,
      disabled: !pauseEligibleCount,
      action: () => runBatch("pause"),
    },
    {
      id: "containers.restart-selected",
      group: "Selected",
      label: "Restart selected containers",
      keywords: "restart selected containers",
      icon: <ReloadOutlined />,
      badge: `${restartEligibleCount} eligible`,
      disabled: !restartEligibleCount,
      action: () => runBatch("restart"),
    },
    {
      id: "containers.delete-selected",
      group: "Selected",
      label: "Delete selected containers",
      keywords: "delete remove selected containers",
      icon: <DeleteOutlined />,
      danger: true,
      badge: `${selectedIds.length} selected`,
      disabled: !selectedIds.length,
      action: () => {
        modal.confirm({
          title: `Remove ${selectedIds.length} selected container(s)?`,
          centered: true,
          okText: "Remove",
          okType: "danger",
          content: "Selected containers will be stopped and deleted. Named volumes are kept.",
          onOk: () => runBatch("remove"),
        });
      },
    },
  ]);
}
