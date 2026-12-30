import { Alert, Button, Result, Spin } from "antd";
import {
  ArrowLeftOutlined,
  CodeOutlined,
  CopyOutlined,
  DeleteOutlined,
  FileTextOutlined,
  PauseCircleOutlined,
  PlayCircleOutlined,
  ReloadOutlined,
  SettingOutlined,
  WarningOutlined,
} from "../../../components/icons";
import TabTransition from "../../../components/TabTransition";
import { Mono } from "../../../components/ui";
import { usePageCommands } from "../../../hooks/usePageCommands";
import { kindLabel, normalizeKubeKind } from "../model";
import { kubectlCommand } from "./model";
import { KubeDetailHeader } from "./page/KubeDetailHeader";
import { KubeDetailTabBody } from "./page/KubeDetailTabBody";
import { KubeDetailTabsBar } from "./page/KubeDetailTabsBar";
import { KubeDetailToolbar } from "./page/KubeDetailToolbar";
import { KubeScaleModal } from "./page/KubeScaleModal";
import { useKubeDetailData } from "./page/useKubeDetailData";
import { useKubeObjectActions } from "./page/useKubeObjectActions";
import { asBool, asNumber, asRecord, asString, type KubeDetailTabProps } from "./types";

function KubeDetailEmptyState({
  clusterConnected,
  isLoading,
  kind,
  name,
  errorMessage,
  onBack,
  onRetry,
}: {
  clusterConnected: boolean;
  isLoading: boolean;
  kind: string;
  name: string;
  errorMessage: string | undefined;
  onBack: () => void;
  onRetry: () => void;
}) {
  if (!clusterConnected) {
    return (
      <Result
        status="warning"
        title="No Kubernetes cluster connected"
        subTitle="Select and start a Kubernetes cluster in the status bar to inspect objects."
        extra={
          <Button icon={<ArrowLeftOutlined />} onClick={onBack}>
            Back to Kubernetes
          </Button>
        }
      />
    );
  }
  if (isLoading) {
    return (
      <div style={{ display: "flex", justifyContent: "center", paddingTop: 120 }}>
        <Spin />
      </div>
    );
  }
  return (
    <Result
      status="404"
      title={`${kindLabel(kind)} "${name}" unavailable`}
      subTitle={errorMessage ?? "The object may have been deleted or RBAC denied access."}
      extra={[
        <Button key="back" icon={<ArrowLeftOutlined />} onClick={onBack}>
          Back to Kubernetes
        </Button>,
        <Button key="retry" icon={<ReloadOutlined />} onClick={onRetry}>
          Retry
        </Button>,
      ]}
    />
  );
}

export default function KubeObjectDetailPage() {
  const data = useKubeDetailData();
  const actions = useKubeObjectActions({
    cluster: data.cluster,
    detail: data.detail,
    kind: data.kind,
    apiVersionParam: data.apiVersionParam,
    namespace: data.namespace,
    name: data.name,
    refresh: data.refresh,
    onCopy: data.onCopy,
  });

  const detail = data.detail;
  const cluster = data.cluster;
  const normalizedKind = normalizeKubeKind(detail?.kind ?? data.kind);
  const fullKindLabel = kindLabel(normalizedKind);
  const spec = asRecord(detail?.object.spec);
  const desiredReplicas = asNumber(spec.replicas) ?? 1;
  const cronSuspended = asBool(spec.suspend) === true;
  const nodeUnschedulable = asBool(spec.unschedulable) === true;
  const podPhase = asString(asRecord(detail?.object.status).phase);
  const uid = asString(asRecord(detail?.object.metadata).uid);

  const openScale = () => {
    if (!detail || !cluster) return;
    actions.setScaleValue(desiredReplicas);
    actions.setScaleOpen(true);
  };
  const restartObject = () => {
    if (!detail) return;
    actions.confirmAction(
      `Restart ${fullKindLabel}?`,
      <span>
        This triggers a rolling restart of all Pods managed by <Mono>{detail.name}</Mono>.
      </span>,
      "Restart",
      { kind: "restart" },
    );
  };
  const triggerCronJob = () => {
    if (!detail) return;
    actions.confirmAction(
      "Trigger CronJob now?",
      <span>
        This creates a one-off Job from <Mono>{detail.name}</Mono> immediately.
      </span>,
      "Trigger",
      { kind: "trigger" },
    );
  };
  const toggleSuspendCronJob = () => {
    if (!detail) return;
    actions.confirmAction(
      cronSuspended ? "Resume CronJob?" : "Suspend CronJob?",
      <span>
        {cronSuspended
          ? "Future scheduled runs will be re-enabled."
          : "Future scheduled runs will be paused until resumed."}
      </span>,
      cronSuspended ? "Resume" : "Suspend",
      { kind: "suspend", suspend: !cronSuspended },
    );
  };
  const rerunJob = () => {
    if (!detail) return;
    actions.confirmAction(
      "Rerun Job?",
      <span>
        This creates a new Job by copying the spec of <Mono>{detail.name}</Mono>.
      </span>,
      "Rerun",
      { kind: "rerun" },
    );
  };
  const toggleCordonNode = () => {
    if (!detail) return;
    actions.confirmAction(
      nodeUnschedulable ? "Uncordon Node?" : "Cordon Node?",
      <span>
        {nodeUnschedulable
          ? "The node will become schedulable for new Pods."
          : "New Pods will no longer be scheduled on this node."}
      </span>,
      nodeUnschedulable ? "Uncordon" : "Cordon",
      { kind: "cordon", unschedulable: !nodeUnschedulable },
    );
  };

  const kindCommands = [
    ...(normalizedKind === "Deployment" || normalizedKind === "StatefulSet" || normalizedKind === "ReplicaSet"
      ? [
          {
            id: "kube.detail.scale",
            group: "Actions",
            label: `Scale ${fullKindLabel}`,
            keywords: `scale replicas ${fullKindLabel.toLowerCase()} kubernetes`,
            icon: <SettingOutlined />,
            badge: `${desiredReplicas} replicas`,
            disabled: !detail || !cluster || actions.actionPending,
            action: openScale,
          },
          ...(normalizedKind !== "ReplicaSet"
            ? [
                {
                  id: "kube.detail.restart",
                  group: "Actions",
                  label: `Restart ${fullKindLabel}`,
                  keywords: `restart rollout ${fullKindLabel.toLowerCase()} kubernetes`,
                  icon: <ReloadOutlined />,
                  disabled: !detail || !cluster || actions.actionPending,
                  action: restartObject,
                },
              ]
            : []),
        ]
      : []),
    ...(normalizedKind === "DaemonSet"
      ? [
          {
            id: "kube.detail.restart",
            group: "Actions",
            label: "Restart DaemonSet",
            keywords: "restart rollout daemonset kubernetes",
            icon: <ReloadOutlined />,
            disabled: !detail || !cluster || actions.actionPending,
            action: restartObject,
          },
        ]
      : []),
    ...(normalizedKind === "CronJob"
      ? [
          {
            id: "kube.detail.trigger",
            group: "Actions",
            label: "Trigger CronJob now",
            keywords: "trigger run cronjob job kubernetes",
            icon: <PlayCircleOutlined />,
            disabled: !detail || !cluster || actions.actionPending,
            action: triggerCronJob,
          },
          {
            id: "kube.detail.suspend",
            group: "Actions",
            label: cronSuspended ? "Resume CronJob" : "Suspend CronJob",
            keywords: "suspend resume cronjob kubernetes",
            icon: cronSuspended ? <PlayCircleOutlined /> : <PauseCircleOutlined />,
            badge: cronSuspended ? "suspended" : "active",
            disabled: !detail || !cluster || actions.actionPending,
            action: toggleSuspendCronJob,
          },
        ]
      : []),
    ...(normalizedKind === "Job"
      ? [
          {
            id: "kube.detail.rerun",
            group: "Actions",
            label: "Rerun Job",
            keywords: "rerun retry job kubernetes",
            icon: <PlayCircleOutlined />,
            disabled: !detail || !cluster || actions.actionPending,
            action: rerunJob,
          },
        ]
      : []),
    ...(normalizedKind === "Pod"
      ? [
          {
            id: "kube.detail.pod.logs",
            group: "Actions",
            label: "View Pod logs",
            keywords: "logs pod containers kubernetes",
            icon: <FileTextOutlined />,
            disabled: !detail,
            action: () => data.setTab("logs"),
          },
          {
            id: "kube.detail.pod.exec",
            group: "Actions",
            label: "Open Pod exec",
            keywords: "exec shell terminal pod kubernetes",
            icon: <CodeOutlined />,
            badge: podPhase || undefined,
            disabled: !detail || podPhase !== "Running",
            action: () => data.setTab("exec"),
          },
        ]
      : []),
    ...(normalizedKind === "Node"
      ? [
          {
            id: "kube.detail.cordon",
            group: "Actions",
            label: nodeUnschedulable ? "Uncordon Node" : "Cordon Node",
            keywords: "cordon uncordon schedulable node kubernetes",
            icon: <WarningOutlined />,
            badge: nodeUnschedulable ? "unschedulable" : "schedulable",
            disabled: !detail || !cluster || actions.actionPending,
            action: toggleCordonNode,
          },
        ]
      : []),
  ];

  usePageCommands([
    {
      id: "kube.detail.back",
      group: "Kubernetes",
      label: "Back to Kubernetes workspace",
      keywords: "back kubernetes workspace navigation",
      icon: <ArrowLeftOutlined />,
      action: () => void data.navigate("/kubernetes"),
    },
    {
      id: "kube.detail.refresh",
      group: "Kubernetes",
      label: "Refresh object",
      keywords: "refresh reload object kubernetes",
      icon: <ReloadOutlined />,
      disabled: !detail || !cluster || data.detailQuery.isFetching,
      action: () => void data.detailQuery.refetch(),
    },
    {
      id: "kube.detail.copy-kubectl",
      group: "Kubernetes",
      label: "Copy kubectl command",
      keywords: "copy kubectl yaml command kubernetes",
      icon: <CopyOutlined />,
      disabled: !detail || !cluster,
      action: () => {
        if (!detail || !cluster) return;
        const command = kubectlCommand(cluster, [
          ...(detail.namespace ? ["-n", detail.namespace] : []),
          "get",
          detail.kind.toLowerCase(),
          detail.name,
          "-o",
          "yaml",
        ]);
        data.onCopy(command, "kubectl command");
      },
    },
    {
      id: "kube.detail.copy-manifest",
      group: "Kubernetes",
      label: "Copy YAML manifest",
      keywords: "copy yaml manifest kubernetes",
      icon: <CodeOutlined />,
      disabled: !detail || !cluster,
      action: () => {
        if (detail && cluster) actions.copyManifest(detail, cluster);
      },
    },
    {
      id: "kube.detail.copy-uid",
      group: "Kubernetes",
      label: "Copy object UID",
      keywords: "copy uid object kubernetes",
      icon: <CopyOutlined />,
      disabled: !detail || !uid,
      action: () => {
        if (uid) data.onCopy(uid, "UID");
      },
    },
    ...kindCommands,
    {
      id: "kube.detail.delete",
      group: "Kubernetes",
      label: `Delete ${fullKindLabel}`,
      keywords: `delete remove ${fullKindLabel.toLowerCase()} kubernetes`,
      icon: <DeleteOutlined />,
      danger: true,
      badge: detail?.name,
      disabled: !detail || !cluster || actions.actionPending,
      action: () => {
        if (detail && cluster) actions.confirmDelete(detail, cluster, fullKindLabel);
      },
    },
    ...data.tabLayout.all.map((tabDef) => ({
      id: `kube.detail.tab.${tabDef.key}`,
      group: "Tabs",
      label: `Show ${tabDef.label} tab`,
      keywords: `tab ${tabDef.label} kubernetes`,
      icon: <FileTextOutlined />,
      badge: data.tab === tabDef.key ? "current" : undefined,
      disabled: !detail,
      action: () => data.setTab(tabDef.key),
    })),
  ]);

  if (!data.cluster || !data.cluster.endpoint || !data.detail) {
    return (
      <KubeDetailEmptyState
        clusterConnected={Boolean(data.cluster && data.cluster.endpoint)}
        isLoading={data.detailQuery.isLoading}
        kind={data.kind}
        name={data.name}
        errorMessage={data.detailQuery.error?.message}
        onBack={() => void data.navigate("/kubernetes")}
        onRetry={() => void data.detailQuery.refetch()}
      />
    );
  }

  const loadedDetail = data.detail;
  const loadedCluster = data.cluster;
  const { detailQuery, tab, tabLayout, setTab, onCopy, onNavigateObject, refresh } = data;

  const tabProps: KubeDetailTabProps = {
    detail: loadedDetail,
    cluster: loadedCluster,
    onCopy,
    onOpenTab: setTab,
    onNavigateObject,
    onAction: (action) => actions.runAction(action).then(() => undefined),
    actionPending: actions.actionPending,
    onRefresh: refresh,
    initialContainer: data.containerParam,
  };

  return (
    <div>
      <KubeDetailHeader
        detail={loadedDetail}
        normalizedKind={normalizedKind}
        fullKindLabel={fullKindLabel}
        onBack={() => void data.navigate("/kubernetes")}
        onCopy={onCopy}
        onNavigateObject={onNavigateObject}
        toolbar={
          <KubeDetailToolbar
            detail={loadedDetail}
            cluster={loadedCluster}
            normalizedKind={normalizedKind}
            fullKindLabel={fullKindLabel}
            actionPendingKind={actions.actionPendingKind}
            confirmAction={actions.confirmAction}
            onOpenScale={(replicas) => {
              actions.setScaleValue(replicas);
              actions.setScaleOpen(true);
            }}
            setTab={setTab}
            onCopy={onCopy}
            onCopyManifest={() => actions.copyManifest(loadedDetail, loadedCluster)}
            onRefreshObject={() => void detailQuery.refetch()}
            onConfirmDelete={() => actions.confirmDelete(loadedDetail, loadedCluster, fullKindLabel)}
          />
        }
        tabsBar={
          <KubeDetailTabsBar
            detail={loadedDetail}
            fullKindLabel={fullKindLabel}
            tab={tab}
            tabLayout={tabLayout}
            setTab={setTab}
          />
        }
      />

      <div
        id={`k8s-tabpanel-${tab}`}
        role="tabpanel"
        aria-labelledby={`k8s-tab-${tab}`}
        tabIndex={0}
        className="page detail-body"
      >
        {detailQuery.isError ? (
          <Alert
            type="warning"
            showIcon
            style={{ marginBottom: 12 }}
            title="Could not refresh this object"
            description={
              detailQuery.error?.message ??
              "Showing the last loaded data. Retry when the cluster is reachable."
            }
            action={
              <Button size="small" icon={<ReloadOutlined />} onClick={() => void detailQuery.refetch()}>
                Retry
              </Button>
            }
          />
        ) : null}
        {loadedDetail.related.warnings.length > 0 ? (
          <div className="k8s-detail-warn dim note">
            <WarningOutlined style={{ color: "var(--amber)" }} />
            <span>{loadedDetail.related.warnings.join(" · ")}</span>
          </div>
        ) : null}
        <TabTransition tabKey={`${loadedDetail.id}:${tab}`} className="tab-stack">
          <KubeDetailTabBody tab={tab} tabProps={tabProps} />
        </TabTransition>
      </div>

      <KubeScaleModal
        open={actions.scaleOpen}
        detail={loadedDetail}
        fullKindLabel={fullKindLabel}
        desiredReplicas={desiredReplicas}
        scaleValue={actions.scaleValue}
        setScaleValue={actions.setScaleValue}
        confirmLoading={actions.actionPendingKind === "scale"}
        onClose={() => actions.setScaleOpen(false)}
        runAction={actions.runAction}
      />
    </div>
  );
}
