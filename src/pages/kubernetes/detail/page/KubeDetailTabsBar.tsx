import { Button } from "antd";
import type { KeyboardEvent, ReactNode } from "react";
import {
  ApartmentOutlined,
  BlockOutlined,
  CodeOutlined,
  FileTextOutlined,
  HistoryOutlined,
  InfoCircleOutlined,
  LinkOutlined,
  LockOutlined,
  SettingOutlined,
  WarningOutlined,
} from "../../../../components/icons";
import type { KubeObjectDetail } from "../../../../types/kubernetes";
import type { KubeTabDef } from "../model";
import { asArray, asRecord, asString } from "../types";
import { nextTabKey } from "./tabNav";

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

export function KubeDetailTabsBar({
  detail,
  fullKindLabel,
  tab,
  tabLayout,
  setTab,
}: {
  detail: KubeObjectDetail;
  fullKindLabel: string;
  tab: string;
  tabLayout: {
    before: KubeTabDef[];
    specific: KubeTabDef[];
    after: KubeTabDef[];
    all: KubeTabDef[];
  };
  setTab: (key: string) => void;
}) {
  const onTabKeyDown = (event: KeyboardEvent<HTMLElement>, currentKey: string) => {
    const nextKey = nextTabKey(tabLayout.all, currentKey, event.key);
    if (!nextKey) return;
    event.preventDefault();
    setTab(nextKey);
    requestAnimationFrame(() => document.getElementById(`k8s-tab-${nextKey}`)?.focus());
  };

  const renderTabButton = (t: KubeTabDef) => (
    <Button
      key={t.key}
      id={`k8s-tab-${t.key}`}
      type="text"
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
    </Button>
  );

  return (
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
  );
}
