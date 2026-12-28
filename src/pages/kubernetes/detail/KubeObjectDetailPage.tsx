import { Alert, Button, Result, Spin } from "antd";
import { ArrowLeftOutlined, ReloadOutlined, WarningOutlined } from "../../../components/icons";
import TabTransition from "../../../components/TabTransition";
import { kindLabel, normalizeKubeKind } from "../model";
import { KubeDetailHeader } from "./page/KubeDetailHeader";
import { KubeDetailTabBody } from "./page/KubeDetailTabBody";
import { KubeDetailTabsBar } from "./page/KubeDetailTabsBar";
import { KubeDetailToolbar } from "./page/KubeDetailToolbar";
import { KubeScaleModal } from "./page/KubeScaleModal";
import { useKubeDetailData } from "./page/useKubeDetailData";
import { useKubeObjectActions } from "./page/useKubeObjectActions";
import { asNumber, asRecord, type KubeDetailTabProps } from "./types";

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

  const { detail, cluster, detailQuery, tab, tabLayout, setTab, onCopy, onNavigateObject, refresh } = data;
  const normalizedKind = normalizeKubeKind(detail.kind);
  const fullKindLabel = kindLabel(normalizedKind);
  const desiredReplicas = asNumber(asRecord(detail.object.spec).replicas) ?? 1;

  const tabProps: KubeDetailTabProps = {
    detail,
    cluster,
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
        detail={detail}
        normalizedKind={normalizedKind}
        fullKindLabel={fullKindLabel}
        onBack={() => void data.navigate("/kubernetes")}
        onCopy={onCopy}
        onNavigateObject={onNavigateObject}
        toolbar={
          <KubeDetailToolbar
            detail={detail}
            cluster={cluster}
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
            onCopyManifest={() => actions.copyManifest(detail, cluster)}
            onRefreshObject={() => void detailQuery.refetch()}
            onConfirmDelete={() => actions.confirmDelete(detail, cluster, fullKindLabel)}
          />
        }
        tabsBar={
          <KubeDetailTabsBar
            detail={detail}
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
        {detail.related.warnings.length > 0 ? (
          <div className="k8s-detail-warn dim note">
            <WarningOutlined style={{ color: "var(--amber)" }} />
            <span>{detail.related.warnings.join(" · ")}</span>
          </div>
        ) : null}
        <TabTransition tabKey={`${detail.id}:${tab}`} className="tab-stack">
          <KubeDetailTabBody tab={tab} tabProps={tabProps} />
        </TabTransition>
      </div>

      <KubeScaleModal
        open={actions.scaleOpen}
        detail={detail}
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
