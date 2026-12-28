import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Alert,
  App,
  Button,
  Dropdown,
  InputNumber,
  type MenuProps,
  Modal,
  Result,
  Spin,
  Tooltip,
} from "antd";
import { lazy, type ReactNode, Suspense, useCallback, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  ApartmentOutlined,
  ArrowLeftOutlined,
  BlockOutlined,
  CodeOutlined,
  CopyOutlined,
  DeleteOutlined,
  FileTextOutlined,
  HistoryOutlined,
  InfoCircleOutlined,
  LinkOutlined,
  LockOutlined,
  MoreOutlined,
  PauseCircleOutlined,
  PlayCircleOutlined,
  ReloadOutlined,
  SettingOutlined,
  WarningOutlined,
} from "../../../components/icons";
import TabTransition from "../../../components/TabTransition";
import { Mono, Pill, StateDot } from "../../../components/ui";
import { useClusterSwitcher } from "../../../hooks/useClusterSwitcher";
import { queryKeys } from "../../../lib/queryClient";
import { getKubeObjectDetail, kubeObjectAction, revealKubeSecret, toError } from "../../../services/tauriApi";
import type { KubeObjectAction, KubeObjectDetail } from "../../../types/kubernetes";
import { KubeKindIcon } from "../KubeKindIcon";
import {
  CLUSTER_SCOPE,
  isClusterScopedKind,
  kindColor,
  kindLabel,
  kubeDetailPath,
  normalizeKubeKind,
  relativeAge,
} from "../model";
import { ConfigMapDataTab, SecretDataTab, UsedByTab } from "./ConfigSecretTabs";
import { ContainersTab } from "./ContainersTab";
import { EnvVolumesTab } from "./EnvVolumesTab";
import EventsTab from "./EventsTab";
import { LogsTab } from "./LogsTab";
import {
  buildHeaderStats,
  formatManifest,
  type HeaderStat,
  type KubeTabDef,
  kubectlCommand,
  objectState,
  pluralKind,
  tabsForKind,
  toneColor,
} from "./model";
import {
  IngressRulesTab,
  IngressTlsTab,
  NetworkPolicyRulesTab,
  ServiceEndpointsTab,
  ServicePortsTab,
} from "./NetworkingTabs";
import OverviewTab from "./OverviewTab";
import { PodsTab } from "./PodsTab";
import {
  HpaBehaviorTab,
  HpaMetricsTab,
  LimitRangeTab,
  NamespaceQuotasTab,
  NamespaceResourcesTab,
  NodeCapacityTab,
  QuotasTab,
  RoleBindingsTab,
  RoleBindingSubjectsTab,
  RoleRulesTab,
  ServiceAccountRbacTab,
} from "./PolicyRbacTabs";
import RelationshipsTab from "./RelationshipsTab";
import { PvcBindingTab, PvSourceTab, StorageClassClaimsTab } from "./StorageTabs";
import {
  asArray,
  asBool,
  asNumber,
  asRecord,
  asString,
  type KubeClusterConn,
  type KubeDetailTabProps,
} from "./types";
import {
  CronJobHistoryTab,
  NodeCoverageTab,
  RolloutTab,
  StatefulStorageTab,
  TemplateTab,
} from "./WorkloadTabs";
import YamlTab from "./YamlTab";

// Heavy terminal tab loads only when opened.
const ExecTab = lazy(() => import("./ExecTab"));

function tabIcon(icon: string): ReactNode {
  switch (icon) {
    case "info":
      return <InfoCircleOutlined />;
    case "graph":
      return <ApartmentOutlined />;
    case "bell":
      return <WarningOutlined />;
    case "code":
      return <CodeOutlined />;
    case "logs":
      return <FileTextOutlined />;
    case "term":
      return <CodeOutlined />;
    case "layers":
      return <BlockOutlined />;
    case "history":
      return <HistoryOutlined />;
    case "link":
      return <LinkOutlined />;
    case "shield":
      return <LockOutlined />;
    default:
      return <SettingOutlined />;
  }
}

function tabCountBadge(detail: KubeObjectDetail, key: string): ReactNode {
  if (key === "events") {
    const all = [...detail.events, ...detail.childEvents];
    const warns = all.filter((ev) => ev.type === "Warning").length;
    if (warns > 0) return <span className="k8s-tab-cnt warn">{warns} warn</span>;
    return all.length ? <span className="k8s-tab-cnt">{all.length}</span> : null;
  }
  if (key === "relationships") {
    const n = detail.related.graphEdges.length;
    return n ? <span className="k8s-tab-cnt">{n}</span> : null;
  }
  if (key === "pods") {
    return <span className="k8s-tab-cnt">{detail.related.pods.length}</span>;
  }
  if (key === "containers") {
    const spec = asRecord(detail.object.spec);
    const total =
      asArray(spec.initContainers).length +
      asArray(spec.containers).length +
      asArray(spec.ephemeralContainers).length;
    return <span className="k8s-tab-cnt">{total}</span>;
  }
  if (key === "rollout") {
    return <span className="k8s-tab-cnt">{detail.related.replicaSets.length}</span>;
  }
  if (key === "cj-history") {
    return <span className="k8s-tab-cnt">{detail.related.jobs.length}</span>;
  }
  if (key === "cm-data") {
    const count =
      Object.keys(asRecord(detail.object.data)).length +
      Object.keys(asRecord(detail.object.binaryData)).length;
    return <span className="k8s-tab-cnt">{count}</span>;
  }
  if (key === "sec-data") {
    const count = Object.keys(asRecord(detail.object.data)).length;
    return <span className="k8s-tab-cnt">{count}</span>;
  }
  if (key === "used-by") {
    return <span className="k8s-tab-cnt">{detail.related.consumers.length}</span>;
  }
  if (key === "svc-endpoints") {
    const specType = asString(asRecord(detail.object.spec).type, "ClusterIP");
    if (specType === "ExternalName") return null;
    const ready = detail.related.endpoints.filter((ep) => ep.ready).length;
    const total = detail.related.endpoints.length;
    return (
      <span className={ready === 0 ? "k8s-tab-cnt warn" : "k8s-tab-cnt"}>
        {ready}/{total}
      </span>
    );
  }
  if (key === "ing-rules") {
    const broken = detail.related.backendHealth.filter((b) => !b.exists).length;
    if (broken > 0) return <span className="k8s-tab-cnt err">{broken} missing</span>;
    const paths = asArray(asRecord(detail.object.spec).rules).reduce<number>(
      (sum, rule) => sum + asArray(asRecord(asRecord(rule).http).paths).length,
      0,
    );
    return paths ? <span className="k8s-tab-cnt">{paths}</span> : null;
  }
  return null;
}

function HeaderStatsRow({ stats }: { stats: HeaderStat[] }) {
  return (
    <div className="stats">
      {stats.map((cell) => {
        const inner = (
          <div className="stat" key={cell.k}>
            <div className="k">{cell.k}</div>
            <div className="v" style={cell.color ? { color: cell.color } : undefined}>
              {cell.v}
              {cell.small ? <small>{cell.small}</small> : null}
            </div>
            {cell.bar?.length ? (
              <div className="g-run-bar">
                {cell.bar.map((tone, idx) => (
                  <span key={idx} style={{ background: `var(--${tone})` }} />
                ))}
              </div>
            ) : null}
          </div>
        );
        return cell.tip ? (
          <Tooltip key={cell.k} title={cell.tip} mouseEnterDelay={0.3}>
            {inner}
          </Tooltip>
        ) : (
          inner
        );
      })}
    </div>
  );
}

export default function KubeObjectDetailPage() {
  const { kind: rawKind = "", namespace: rawNs = "", name: rawName = "" } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { modal, message } = App.useApp();
  const [params, setParams] = useSearchParams();
  const [scaleOpen, setScaleOpen] = useState(false);
  const [scaleValue, setScaleValue] = useState<number | null>(1);

  const kind = normalizeKubeKind(decodeURIComponent(rawKind));
  const decodedNs = decodeURIComponent(rawNs);
  const namespace = !decodedNs || decodedNs === CLUSTER_SCOPE || isClusterScopedKind(kind) ? null : decodedNs;
  const name = decodeURIComponent(rawName);
  const apiVersionParam = params.get("apiVersion");
  const containerParam = params.get("container");

  const { selected: pickedCluster } = useClusterSwitcher();
  const cluster: KubeClusterConn | null = useMemo(() => {
    if (!pickedCluster) return null;
    const custom = pickedCluster.value.startsWith("custom:");
    return {
      id: pickedCluster.value,
      name: pickedCluster.name,
      endpoint: pickedCluster.endpoint,
      context: custom ? null : pickedCluster.name,
      distro: custom ? null : (pickedCluster.cluster?.distro ?? null),
    };
  }, [pickedCluster]);

  const detailQuery = useQuery({
    queryKey: queryKeys.kubeObjectDetail(cluster?.id ?? "", kind, namespace, name, apiVersionParam),
    queryFn: () =>
      getKubeObjectDetail({
        endpoint: cluster?.endpoint ?? "",
        context: cluster?.context ?? null,
        distro: cluster?.distro ?? null,
        kind,
        apiVersion: apiVersionParam,
        namespace,
        name,
      }),
    enabled: Boolean(cluster?.endpoint && kind && name),
    retry: false,
    staleTime: 10_000,
  });

  const detail = detailQuery.data;
  const tabLayout = useMemo(() => tabsForKind(detail?.kind ?? kind), [detail?.kind, kind]);
  const tabParam = params.get("tab");
  const tab = tabLayout.all.some((t) => t.key === tabParam) ? (tabParam as string) : "overview";

  const setTab = useCallback(
    (key: string, extra?: { container?: string }) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set("tab", key);
          if (extra?.container) next.set("container", extra.container);
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  const onCopy = useCallback(
    (text: string, label: string) => {
      void navigator.clipboard.writeText(text).then(
        () => message.success(`${label} copied`),
        () => message.error("Clipboard unavailable"),
      );
    },
    [message],
  );

  const onNavigateObject = useCallback(
    (
      targetKind: string,
      targetNs: string | null | undefined,
      targetName: string,
      opts?: { tab?: string; apiVersion?: string | null; container?: string | null },
    ) => {
      navigate(kubeDetailPath(targetKind, targetNs, targetName, opts));
    },
    [navigate],
  );

  const refresh = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.kubeObjectDetail().slice(0, 1) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.kubeSnapshot().slice(0, 1) });
  }, [queryClient]);

  const actionMutation = useMutation({
    mutationFn: (action: KubeObjectAction) => {
      if (!cluster) return Promise.reject(new Error("No Kubernetes cluster selected"));
      return kubeObjectAction({
        endpoint: cluster.endpoint,
        context: cluster.context,
        distro: cluster.distro,
        kind: detail?.kind ?? kind,
        apiVersion: detail?.apiVersion ?? apiVersionParam,
        namespace: detail?.namespace ?? namespace,
        name: detail?.name ?? name,
        action,
      });
    },
    onSuccess: (summary, action) => {
      message.success(summary);
      refresh();
      if (action.kind === "delete") {
        navigate("/kubernetes");
      }
    },
    onError: (err: Error) => message.error(err.message),
  });

  const runAction = useCallback(
    async (action: KubeObjectAction): Promise<boolean> => {
      try {
        await actionMutation.mutateAsync(action);
        return true;
      } catch {
        // onError already surfaces the message; callers treat rejection as failure.
        return false;
      }
    },
    [actionMutation],
  );

  const actionPendingKind = actionMutation.isPending ? actionMutation.variables?.kind : undefined;
  const confirmAction = useCallback(
    (title: string, content: ReactNode, okText: string, action: KubeObjectAction) => {
      modal.confirm({
        title,
        centered: true,
        okText,
        content,
        onOk: async () => {
          await runAction(action);
        },
      });
    },
    [modal, runAction],
  );

  if (!cluster || !cluster.endpoint) {
    return (
      <Result
        status="warning"
        title="No Kubernetes cluster connected"
        subTitle="Select and start a Kubernetes cluster in the status bar to inspect objects."
        extra={
          <Button icon={<ArrowLeftOutlined />} onClick={() => navigate("/kubernetes")}>
            Back to Kubernetes
          </Button>
        }
      />
    );
  }

  if (detailQuery.isLoading && !detail) {
    return (
      <div style={{ display: "flex", justifyContent: "center", paddingTop: 120 }}>
        <Spin />
      </div>
    );
  }

  if (!detail) {
    return (
      <Result
        status="404"
        title={`${kindLabel(kind)} "${name}" unavailable`}
        subTitle={detailQuery.error?.message ?? "The object may have been deleted or RBAC denied access."}
        extra={[
          <Button key="back" icon={<ArrowLeftOutlined />} onClick={() => navigate("/kubernetes")}>
            Back to Kubernetes
          </Button>,
          <Button key="retry" icon={<ReloadOutlined />} onClick={() => void detailQuery.refetch()}>
            Retry
          </Button>,
        ]}
      />
    );
  }

  const normalizedKind = normalizeKubeKind(detail.kind);
  const fullKindLabel = kindLabel(normalizedKind);
  const meta = asRecord(detail.object.metadata);
  const spec = asRecord(detail.object.spec);
  const uid = asString(meta.uid);
  const rv = asString(meta.resourceVersion);
  const createdAt = asString(meta.creationTimestamp) || null;
  const owners = asArray(meta.ownerReferences).map((o) => asRecord(o));
  const controllerOwner = owners.find((o) => asBool(o.controller) === true) ?? owners[0] ?? null;
  const headline = objectState(detail);
  const headerStats = buildHeaderStats(detail);
  const desiredReplicas = asNumber(spec.replicas) ?? 1;
  const cronSuspended = asBool(spec.suspend) === true;
  const nodeUnschedulable = asBool(spec.unschedulable) === true;
  const podPhase = asString(asRecord(detail.object.status).phase);

  const confirmDelete = () =>
    modal.confirm({
      title: `Delete ${fullKindLabel}?`,
      centered: true,
      okText: "Delete",
      okType: "danger",
      content: (
        <span>
          <Mono>{detail.namespace ? `${detail.namespace}/${detail.name}` : detail.name}</Mono> will be deleted
          from cluster <Mono>{cluster.name}</Mono>.
        </span>
      ),
      onOk: async () => {
        await runAction({ kind: "delete" });
      },
    });

  const kubectlCmd = kubectlCommand(cluster, [
    ...(detail.namespace ? ["-n", detail.namespace] : []),
    "get",
    detail.kind.toLowerCase(),
    detail.name,
    "-o",
    "yaml",
  ]);

  const copyManifest = () => {
    if (detail.kind !== "Secret") {
      onCopy(
        formatManifest(detail.object, "yaml", { hideStatus: false, hideManaged: true }),
        "YAML manifest",
      );
      return;
    }
    modal.confirm({
      title: "Reveal and copy Secret manifest?",
      centered: true,
      okText: "Reveal & copy",
      content: "The copied YAML will contain unmasked Secret values from the cluster.",
      onOk: async () => {
        if (!cluster) return;
        try {
          const full = await revealKubeSecret({
            endpoint: cluster.endpoint,
            context: cluster.context,
            distro: cluster.distro,
            kind: detail.kind,
            apiVersion: detail.apiVersion,
            namespace: detail.namespace,
            name: detail.name,
          });
          onCopy(formatManifest(full, "yaml", { hideStatus: false, hideManaged: true }), "YAML manifest");
        } catch (err) {
          message.error(toError(err).message);
        }
      },
    });
  };

  const moreItems: MenuProps["items"] = [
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
      onClick: copyManifest,
    },
    {
      key: "refresh",
      icon: <ReloadOutlined />,
      label: "Refresh object",
      onClick: () => void detailQuery.refetch(),
    },
    { type: "divider" },
    {
      key: "delete",
      icon: <DeleteOutlined />,
      danger: true,
      label: `Delete ${fullKindLabel}`,
      onClick: confirmDelete,
    },
  ];

  const tabProps: KubeDetailTabProps = {
    detail,
    cluster,
    onCopy,
    onOpenTab: setTab,
    onNavigateObject,
    onAction: (action) => runAction(action).then(() => undefined),
    actionPending: actionMutation.isPending,
    onRefresh: refresh,
    initialContainer: containerParam,
  };

  const renderTabBody = (): ReactNode => {
    switch (tab) {
      case "overview":
        return <OverviewTab {...tabProps} />;
      case "relationships":
        return <RelationshipsTab {...tabProps} />;
      case "events":
        return <EventsTab {...tabProps} />;
      case "yaml":
        return <YamlTab {...tabProps} />;
      case "containers":
        return <ContainersTab {...tabProps} />;
      case "env-volumes":
        return <EnvVolumesTab {...tabProps} />;
      case "logs":
        return <LogsTab {...tabProps} />;
      case "exec":
        return (
          <Suspense fallback={<Spin style={{ marginTop: 40 }} />}>
            <ExecTab {...tabProps} />
          </Suspense>
        );
      case "pods":
        return <PodsTab {...tabProps} />;
      case "rollout":
        return <RolloutTab {...tabProps} />;
      case "template":
        return <TemplateTab {...tabProps} />;
      case "sts-storage":
        return <StatefulStorageTab {...tabProps} />;
      case "ds-nodes":
        return <NodeCoverageTab {...tabProps} />;
      case "cj-history":
        return <CronJobHistoryTab {...tabProps} />;
      case "ing-rules":
        return <IngressRulesTab {...tabProps} />;
      case "ing-tls":
        return <IngressTlsTab {...tabProps} />;
      case "svc-ports":
        return <ServicePortsTab {...tabProps} />;
      case "svc-endpoints":
        return <ServiceEndpointsTab {...tabProps} />;
      case "np-rules":
        return <NetworkPolicyRulesTab {...tabProps} />;
      case "cm-data":
        return <ConfigMapDataTab {...tabProps} />;
      case "sec-data":
        return <SecretDataTab {...tabProps} />;
      case "used-by":
        return <UsedByTab {...tabProps} />;
      case "pvc-binding":
        return <PvcBindingTab {...tabProps} />;
      case "pv-source":
        return <PvSourceTab {...tabProps} />;
      case "sc-claims":
        return <StorageClassClaimsTab {...tabProps} />;
      case "hpa-metrics":
        return <HpaMetricsTab {...tabProps} />;
      case "hpa-behavior":
        return <HpaBehaviorTab {...tabProps} />;
      case "rq-quotas":
        return <QuotasTab {...tabProps} />;
      case "lr-limits":
        return <LimitRangeTab {...tabProps} />;
      case "sa-rbac":
        return <ServiceAccountRbacTab {...tabProps} />;
      case "rbac-rules":
        return <RoleRulesTab {...tabProps} />;
      case "rbac-bindings":
        return <RoleBindingsTab {...tabProps} />;
      case "rb-subjects":
        return <RoleBindingSubjectsTab {...tabProps} />;
      case "ns-resources":
        return <NamespaceResourcesTab {...tabProps} />;
      case "ns-quotas":
        return <NamespaceQuotasTab {...tabProps} />;
      case "node-capacity":
        return <NodeCapacityTab {...tabProps} />;
      default:
        return <OverviewTab {...tabProps} />;
    }
  };

  const allTabs = tabLayout.all;
  const onTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, currentKey: string) => {
    if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const index = allTabs.findIndex((item) => item.key === currentKey);
    if (index < 0 || allTabs.length === 0) return;
    let next = index;
    if (event.key === "ArrowRight") next = (index + 1) % allTabs.length;
    else if (event.key === "ArrowLeft") next = (index - 1 + allTabs.length) % allTabs.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = allTabs.length - 1;
    const nextKey = allTabs[next].key;
    setTab(nextKey);
    requestAnimationFrame(() => document.getElementById(`k8s-tab-${nextKey}`)?.focus());
  };

  const renderTabButton = (t: KubeTabDef) => (
    <button
      key={t.key}
      id={`k8s-tab-${t.key}`}
      type="button"
      role="tab"
      aria-selected={tab === t.key}
      aria-controls={`k8s-tabpanel-${t.key}`}
      tabIndex={tab === t.key ? 0 : -1}
      className={tab === t.key ? "k8s-tab active" : "k8s-tab"}
      title={t.scope === "shared" ? "Shared tab (all Kubernetes kinds)" : `${fullKindLabel}-specific tab`}
      onClick={() => setTab(t.key)}
      onKeyDown={(event) => onTabKeyDown(event, t.key)}
    >
      {tabIcon(t.icon)}
      <span>{t.label}</span>
      {tabCountBadge(detail, t.key)}
    </button>
  );

  return (
    <div>
      <div className="detail-head">
        <div className="detail-head-inner">
          <div className="crumbs">
            <Link to="/kubernetes">Kubernetes</Link>
            <span>/</span>
            {detail.namespace ? (
              <>
                <Link to={kubeDetailPath("Namespace", null, detail.namespace)}>{detail.namespace}</Link>
                <span>/</span>
              </>
            ) : (
              <>
                <span>cluster</span>
                <span>/</span>
              </>
            )}
            <span>{pluralKind(fullKindLabel)}</span>
            <span>/</span>
            <span style={{ color: "var(--fog)" }}>{detail.name}</span>
          </div>

          <div className="head-row">
            <Button
              type="text"
              icon={<ArrowLeftOutlined />}
              aria-label="Back to Kubernetes workspace"
              onClick={() => navigate("/kubernetes")}
              style={{ marginTop: 2 }}
            />
            <div style={{ flex: 1, minWidth: 240 }}>
              <div className="detail-title">
                <KubeKindIcon kind={normalizedKind} size={18} color={kindColor(normalizedKind)} />
                <StateDot
                  state={headline.label}
                  color={toneColor(headline.tone)}
                  size={9}
                  label={headline.label}
                />
                <span>{detail.name}</span>
                <Pill tone="neutral">{fullKindLabel}</Pill>
                <Pill tone={headline.tone}>{headline.label}</Pill>
              </div>
              <div className="detail-sub">
                <Mono>{detail.apiVersion}</Mono>
                <span className="dim">·</span>
                <span className="mono dim">
                  {detail.namespace ? `ns: ${detail.namespace}` : "cluster-scoped"}
                </span>
                {uid ? (
                  <>
                    <span className="dim">·</span>
                    <button
                      type="button"
                      className="copyable mono"
                      title="Copy full UID"
                      onClick={() => onCopy(uid, "UID")}
                    >
                      {uid.slice(0, 8)}…
                      <CopyOutlined />
                    </button>
                  </>
                ) : null}
                {rv ? (
                  <>
                    <span className="dim">·</span>
                    <span className="mono dim">rv {rv}</span>
                  </>
                ) : null}
                <span className="dim">·</span>
                <span className="mono dim">age {relativeAge(createdAt)}</span>
                {controllerOwner ? (
                  <>
                    <span className="dim">·</span>
                    <span className="dim">owned by</span>
                    <button
                      type="button"
                      className="row-link mono"
                      style={{ background: "none", border: 0, padding: 0, cursor: "pointer" }}
                      onClick={() =>
                        onNavigateObject(
                          asString(controllerOwner.kind),
                          detail.namespace,
                          asString(controllerOwner.name),
                        )
                      }
                    >
                      {asString(controllerOwner.kind)}/{asString(controllerOwner.name)}
                    </button>
                  </>
                ) : null}
              </div>
            </div>

            <div className="toolbar">
              {normalizedKind === "Deployment" ||
              normalizedKind === "StatefulSet" ||
              normalizedKind === "ReplicaSet" ? (
                <>
                  <Button
                    type="primary"
                    loading={actionPendingKind === "scale"}
                    onClick={() => {
                      setScaleValue(desiredReplicas);
                      setScaleOpen(true);
                    }}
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
                            This triggers a rolling restart of all Pods managed by <Mono>{detail.name}</Mono>.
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
              ) : null}
              {normalizedKind === "DaemonSet" ? (
                <Button
                  icon={<ReloadOutlined />}
                  loading={actionPendingKind === "restart"}
                  onClick={() =>
                    confirmAction(
                      "Restart DaemonSet?",
                      <span>
                        This triggers a rolling restart of every Pod managed by <Mono>{detail.name}</Mono>.
                      </span>,
                      "Restart",
                      { kind: "restart" },
                    )
                  }
                >
                  Restart
                </Button>
              ) : null}
              {normalizedKind === "CronJob" ? (
                <>
                  <Button
                    type="primary"
                    icon={<PlayCircleOutlined />}
                    loading={actionPendingKind === "trigger"}
                    onClick={() =>
                      confirmAction(
                        "Trigger CronJob now?",
                        <span>
                          This creates a one-off Job from <Mono>{detail.name}</Mono> immediately.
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
              ) : null}
              {normalizedKind === "Job" ? (
                <Button
                  type="primary"
                  icon={<PlayCircleOutlined />}
                  loading={actionPendingKind === "rerun"}
                  onClick={() =>
                    confirmAction(
                      "Rerun Job?",
                      <span>
                        This creates a new Job by copying the spec of <Mono>{detail.name}</Mono>.
                      </span>,
                      "Rerun",
                      { kind: "rerun" },
                    )
                  }
                >
                  Rerun
                </Button>
              ) : null}
              {normalizedKind === "Pod" ? (
                <>
                  <Button icon={<FileTextOutlined />} onClick={() => setTab("logs")}>
                    Logs
                  </Button>
                  <Button
                    icon={<CodeOutlined />}
                    disabled={podPhase !== "Running"}
                    onClick={() => setTab("exec")}
                  >
                    Exec
                  </Button>
                </>
              ) : null}
              {normalizedKind === "Node" ? (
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
              ) : null}
              <Dropdown menu={{ items: moreItems }} trigger={["click"]} placement="bottomRight">
                <Button icon={<MoreOutlined />} aria-label="More actions" />
              </Dropdown>
            </div>
          </div>

          <HeaderStatsRow stats={headerStats} />

          <div className="k8s-tabs-bar" role="tablist" aria-label="Kubernetes object tabs">
            {tabLayout.before.map(renderTabButton)}
            {tabLayout.specific.length > 0 ? (
              <>
                <span className="k8s-tab-sep" aria-hidden="true" />
                {tabLayout.specific.map(renderTabButton)}
              </>
            ) : null}
            <span className="k8s-tab-sep" aria-hidden="true" />
            {tabLayout.after.map(renderTabButton)}
          </div>
        </div>
      </div>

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
          {renderTabBody()}
        </TabTransition>
      </div>

      <Modal
        open={scaleOpen}
        centered
        title={`Scale ${fullKindLabel} / ${detail.name}`}
        okText="Apply scale"
        okButtonProps={{ disabled: scaleValue == null }}
        confirmLoading={actionPendingKind === "scale"}
        onCancel={() => setScaleOpen(false)}
        onOk={async () => {
          if (scaleValue == null) return;
          const ok = await runAction({ kind: "scale", replicas: scaleValue });
          if (ok) setScaleOpen(false);
        }}
      >
        <p className="muted" style={{ marginTop: 0 }}>
          Set desired replicas for{" "}
          <Mono>{detail.namespace ? `${detail.namespace}/${detail.name}` : detail.name}</Mono>.
        </p>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <span>Replicas</span>
          <InputNumber
            min={0}
            max={200}
            value={scaleValue}
            onChange={(val) => setScaleValue(typeof val === "number" ? val : null)}
          />
          <span className="dim">Current spec: {desiredReplicas}</span>
        </div>
        {scaleValue === 0 ? (
          <Alert
            type="warning"
            showIcon
            style={{ marginTop: 12 }}
            title="Scaling to 0 will stop all Pods managed by this workload."
          />
        ) : null}
      </Modal>
    </div>
  );
}
