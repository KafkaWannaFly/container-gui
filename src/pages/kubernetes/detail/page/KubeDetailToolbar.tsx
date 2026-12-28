import { Button, Dropdown, type MenuProps } from "antd";
import type { ReactNode } from "react";
import {
  CodeOutlined,
  CopyOutlined,
  DeleteOutlined,
  FileTextOutlined,
  MoreOutlined,
  PauseCircleOutlined,
  PlayCircleOutlined,
  ReloadOutlined,
} from "../../../../components/icons";
import { Mono } from "../../../../components/ui";
import type { KubeObjectAction, KubeObjectDetail } from "../../../../types/kubernetes";
import { kubectlCommand } from "../model";
import { asBool, asNumber, asRecord, asString, type KubeClusterConn } from "../types";

type ConfirmActionFn = (title: string, content: ReactNode, okText: string, action: KubeObjectAction) => void;

function buildMoreMenuItems({
  detail,
  cluster,
  fullKindLabel,
  onCopy,
  onCopyManifest,
  onRefreshObject,
  onConfirmDelete,
}: {
  detail: KubeObjectDetail;
  cluster: KubeClusterConn;
  fullKindLabel: string;
  onCopy: (text: string, label: string) => void;
  onCopyManifest: () => void;
  onRefreshObject: () => void;
  onConfirmDelete: () => void;
}): NonNullable<MenuProps["items"]> {
  const kubectlCmd = kubectlCommand(cluster, [
    ...(detail.namespace ? ["-n", detail.namespace] : []),
    "get",
    detail.kind.toLowerCase(),
    detail.name,
    "-o",
    "yaml",
  ]);

  return [
    {
      key: "kubectl",
      icon: <CopyOutlined />,
      label: "Copy kubectl command",
      onClick: () => onCopy(kubectlCmd, "kubectl command"),
    },
    {
      key: "copy-yaml",
      icon: <CodeOutlined />,
      label: "Copy YAML manifest",
      onClick: onCopyManifest,
    },
    {
      key: "refresh",
      icon: <ReloadOutlined />,
      label: "Refresh object",
      onClick: onRefreshObject,
    },
    { type: "divider" },
    {
      key: "delete",
      icon: <DeleteOutlined />,
      danger: true,
      label: `Delete ${fullKindLabel}`,
      onClick: onConfirmDelete,
    },
  ];
}

function WorkloadActionButtons({
  normalizedKind,
  fullKindLabel,
  objectName,
  desiredReplicas,
  actionPendingKind,
  confirmAction,
  onOpenScale,
}: {
  normalizedKind: string;
  fullKindLabel: string;
  objectName: string;
  desiredReplicas: number;
  actionPendingKind: KubeObjectAction["kind"] | undefined;
  confirmAction: ConfirmActionFn;
  onOpenScale: (replicas: number) => void;
}) {
  if (
    normalizedKind === "Deployment" ||
    normalizedKind === "StatefulSet" ||
    normalizedKind === "ReplicaSet"
  ) {
    return (
      <>
        <Button
          type="primary"
          loading={actionPendingKind === "scale"}
          onClick={() => onOpenScale(desiredReplicas)}
        >
          Scale
        </Button>
        {normalizedKind !== "ReplicaSet" ? (
          <Button
            icon={<ReloadOutlined />}
            loading={actionPendingKind === "restart"}
            onClick={() =>
              confirmAction(
                `Restart ${fullKindLabel}?`,
                <span>
                  This triggers a rolling restart of all Pods managed by <Mono>{objectName}</Mono>.
                </span>,
                "Restart",
                { kind: "restart" },
              )
            }
          >
            Restart
          </Button>
        ) : null}
      </>
    );
  }
  if (normalizedKind === "DaemonSet") {
    return (
      <Button
        icon={<ReloadOutlined />}
        loading={actionPendingKind === "restart"}
        onClick={() =>
          confirmAction(
            "Restart DaemonSet?",
            <span>
              This triggers a rolling restart of every Pod managed by <Mono>{objectName}</Mono>.
            </span>,
            "Restart",
            { kind: "restart" },
          )
        }
      >
        Restart
      </Button>
    );
  }
  return null;
}

function JobPodNodeActionButtons({
  normalizedKind,
  objectName,
  cronSuspended,
  nodeUnschedulable,
  podPhase,
  actionPendingKind,
  confirmAction,
  setTab,
}: {
  normalizedKind: string;
  objectName: string;
  cronSuspended: boolean;
  nodeUnschedulable: boolean;
  podPhase: string;
  actionPendingKind: KubeObjectAction["kind"] | undefined;
  confirmAction: ConfirmActionFn;
  setTab: (key: string) => void;
}) {
  if (normalizedKind === "CronJob") {
    return (
      <>
        <Button
          type="primary"
          icon={<PlayCircleOutlined />}
          loading={actionPendingKind === "trigger"}
          onClick={() =>
            confirmAction(
              "Trigger CronJob now?",
              <span>
                This creates a one-off Job from <Mono>{objectName}</Mono> immediately.
              </span>,
              "Trigger",
              { kind: "trigger" },
            )
          }
        >
          Trigger now
        </Button>
        <Button
          icon={cronSuspended ? <PlayCircleOutlined /> : <PauseCircleOutlined />}
          loading={actionPendingKind === "suspend"}
          onClick={() =>
            confirmAction(
              cronSuspended ? "Resume CronJob?" : "Suspend CronJob?",
              <span>
                {cronSuspended
                  ? "Future scheduled runs will be re-enabled."
                  : "Future scheduled runs will be paused until resumed."}
              </span>,
              cronSuspended ? "Resume" : "Suspend",
              { kind: "suspend", suspend: !cronSuspended },
            )
          }
        >
          {cronSuspended ? "Resume" : "Suspend"}
        </Button>
      </>
    );
  }
  if (normalizedKind === "Job") {
    return (
      <Button
        type="primary"
        icon={<PlayCircleOutlined />}
        loading={actionPendingKind === "rerun"}
        onClick={() =>
          confirmAction(
            "Rerun Job?",
            <span>
              This creates a new Job by copying the spec of <Mono>{objectName}</Mono>.
            </span>,
            "Rerun",
            { kind: "rerun" },
          )
        }
      >
        Rerun
      </Button>
    );
  }
  if (normalizedKind === "Pod") {
    return (
      <>
        <Button icon={<FileTextOutlined />} onClick={() => setTab("logs")}>
          Logs
        </Button>
        <Button icon={<CodeOutlined />} disabled={podPhase !== "Running"} onClick={() => setTab("exec")}>
          Exec
        </Button>
      </>
    );
  }
  if (normalizedKind === "Node") {
    return (
      <Button
        loading={actionPendingKind === "cordon"}
        onClick={() =>
          confirmAction(
            nodeUnschedulable ? "Uncordon Node?" : "Cordon Node?",
            <span>
              {nodeUnschedulable
                ? "The node will become schedulable for new Pods."
                : "New Pods will no longer be scheduled on this node."}
            </span>,
            nodeUnschedulable ? "Uncordon" : "Cordon",
            { kind: "cordon", unschedulable: !nodeUnschedulable },
          )
        }
      >
        {nodeUnschedulable ? "Uncordon" : "Cordon"}
      </Button>
    );
  }
  return null;
}

export function KubeDetailToolbar({
  detail,
  cluster,
  normalizedKind,
  fullKindLabel,
  actionPendingKind,
  confirmAction,
  onOpenScale,
  setTab,
  onCopy,
  onCopyManifest,
  onRefreshObject,
  onConfirmDelete,
}: {
  detail: KubeObjectDetail;
  cluster: KubeClusterConn;
  normalizedKind: string;
  fullKindLabel: string;
  actionPendingKind: KubeObjectAction["kind"] | undefined;
  confirmAction: ConfirmActionFn;
  onOpenScale: (replicas: number) => void;
  setTab: (key: string) => void;
  onCopy: (text: string, label: string) => void;
  onCopyManifest: () => void;
  onRefreshObject: () => void;
  onConfirmDelete: () => void;
}) {
  const spec = asRecord(detail.object.spec);
  const desiredReplicas = asNumber(spec.replicas) ?? 1;
  const cronSuspended = asBool(spec.suspend) === true;
  const nodeUnschedulable = asBool(spec.unschedulable) === true;
  const podPhase = asString(asRecord(detail.object.status).phase);

  const moreItems = buildMoreMenuItems({
    detail,
    cluster,
    fullKindLabel,
    onCopy,
    onCopyManifest,
    onRefreshObject,
    onConfirmDelete,
  });

  return (
    <div className="toolbar">
      <WorkloadActionButtons
        normalizedKind={normalizedKind}
        fullKindLabel={fullKindLabel}
        objectName={detail.name}
        desiredReplicas={desiredReplicas}
        actionPendingKind={actionPendingKind}
        confirmAction={confirmAction}
        onOpenScale={onOpenScale}
      />
      <JobPodNodeActionButtons
        normalizedKind={normalizedKind}
        objectName={detail.name}
        cronSuspended={cronSuspended}
        nodeUnschedulable={nodeUnschedulable}
        podPhase={podPhase}
        actionPendingKind={actionPendingKind}
        confirmAction={confirmAction}
        setTab={setTab}
      />
      <Dropdown menu={{ items: moreItems }} trigger={["click"]} placement="bottomRight">
        <Button icon={<MoreOutlined />} aria-label="More actions" />
      </Dropdown>
    </div>
  );
}
