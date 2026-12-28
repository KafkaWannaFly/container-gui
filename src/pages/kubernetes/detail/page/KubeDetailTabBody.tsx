import { Spin } from "antd";
import { lazy, Suspense } from "react";
import { ConfigMapDataTab, SecretDataTab, UsedByTab } from "../ConfigSecretTabs";
import { ContainersTab } from "../ContainersTab";
import { EnvVolumesTab } from "../EnvVolumesTab";
import EventsTab from "../EventsTab";
import { LogsTab } from "../LogsTab";
import {
  IngressRulesTab,
  IngressTlsTab,
  NetworkPolicyRulesTab,
  ServiceEndpointsTab,
  ServicePortsTab,
} from "../NetworkingTabs";
import OverviewTab from "../OverviewTab";
import { PodsTab } from "../PodsTab";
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
} from "../PolicyRbacTabs";
import RelationshipsTab from "../RelationshipsTab";
import { PvcBindingTab, PvSourceTab, StorageClassClaimsTab } from "../StorageTabs";
import type { KubeDetailTabProps } from "../types";
import {
  CronJobHistoryTab,
  NodeCoverageTab,
  RolloutTab,
  StatefulStorageTab,
  TemplateTab,
} from "../WorkloadTabs";
import YamlTab from "../YamlTab";

// Heavy terminal tab loads only when opened.
const ExecTab = lazy(() => import("../ExecTab"));

export function KubeDetailTabBody({ tab, tabProps }: { tab: string; tabProps: KubeDetailTabProps }) {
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
}
