import { Empty } from "antd";
import { useMemo } from "react";
import { CollapseAllButton, Section, useSections } from "../../../components/Section";
import { ContainerCard } from "./containers/ContainerCard";
import { describeVolumeSource, indexStatusesByName, type VolumeSourceMeta } from "./containers/helpers";
import { asArray, asRecord, asString, type KubeDetailTabProps } from "./types";

export function ContainersTab({ detail, onOpenTab, onNavigateObject }: KubeDetailTabProps) {
  const spec = useMemo(() => asRecord(detail.object.spec), [detail.object]);
  const status = useMemo(() => asRecord(detail.object.status), [detail.object]);

  const initSpecs = useMemo(() => asArray(spec.initContainers).map(asRecord), [spec]);
  const appSpecs = useMemo(() => asArray(spec.containers).map(asRecord), [spec]);
  const ephemeralSpecs = useMemo(() => asArray(spec.ephemeralContainers).map(asRecord), [spec]);

  const initStatusMap = useMemo(() => indexStatusesByName(status.initContainerStatuses), [status]);
  const appStatusMap = useMemo(() => indexStatusesByName(status.containerStatuses), [status]);
  const ephemeralStatusMap = useMemo(() => indexStatusesByName(status.ephemeralContainerStatuses), [status]);

  const volumeMap = useMemo(() => {
    const map = new Map<string, VolumeSourceMeta>();
    for (const vol of asArray(spec.volumes).map(asRecord)) {
      const name = asString(vol.name);
      if (name) map.set(name, describeVolumeSource(vol));
    }
    return map;
  }, [spec]);

  const sectionIds = useMemo(() => {
    const ids: string[] = [];
    if (initSpecs.length) ids.push("pod-init-containers");
    if (appSpecs.length) ids.push("pod-app-containers");
    if (ephemeralSpecs.length) ids.push("pod-ephemeral-containers");
    return ids;
  }, [initSpecs.length, appSpecs.length, ephemeralSpecs.length]);

  const { section, allClosed, toggleAll } = useSections("k8s-detail.pod-containers", sectionIds);

  if (sectionIds.length === 0) {
    return (
      <div className="card">
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No containers defined on this Pod." />
      </div>
    );
  }

  return (
    <div className="tab-stack">
      {sectionIds.length > 1 ? (
        <div className="toolbar">
          <span className="spacer" />
          <CollapseAllButton allClosed={allClosed} onClick={toggleAll} />
        </div>
      ) : null}

      {initSpecs.length ? (
        <Section
          id="pod-init-containers"
          title="Init Containers"
          extra={<span className="note dim">{initSpecs.length}</span>}
          {...section}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {initSpecs.map((c) => {
              const name = asString(c.name) || "(unnamed)";
              return (
                <ContainerCard
                  key={`init:${name}`}
                  cSpec={c}
                  cStatus={initStatusMap.get(asString(c.name))}
                  containerRole="init"
                  namespace={detail.namespace}
                  volumeMap={volumeMap}
                  onOpenTab={onOpenTab}
                  onNavigateObject={onNavigateObject}
                />
              );
            })}
          </div>
        </Section>
      ) : null}

      {appSpecs.length ? (
        <Section
          id="pod-app-containers"
          title="App Containers"
          extra={<span className="note dim">{appSpecs.length}</span>}
          {...section}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {appSpecs.map((c) => {
              const name = asString(c.name) || "(unnamed)";
              return (
                <ContainerCard
                  key={`app:${name}`}
                  cSpec={c}
                  cStatus={appStatusMap.get(asString(c.name))}
                  containerRole="app"
                  namespace={detail.namespace}
                  volumeMap={volumeMap}
                  onOpenTab={onOpenTab}
                  onNavigateObject={onNavigateObject}
                />
              );
            })}
          </div>
        </Section>
      ) : null}

      {ephemeralSpecs.length ? (
        <Section
          id="pod-ephemeral-containers"
          title="Ephemeral Containers"
          extra={<span className="note dim">{ephemeralSpecs.length}</span>}
          {...section}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {ephemeralSpecs.map((c) => {
              const name = asString(c.name) || "(unnamed)";
              return (
                <ContainerCard
                  key={`ephemeral:${name}`}
                  cSpec={c}
                  cStatus={ephemeralStatusMap.get(asString(c.name))}
                  containerRole="ephemeral"
                  namespace={detail.namespace}
                  volumeMap={volumeMap}
                  onOpenTab={onOpenTab}
                  onNavigateObject={onNavigateObject}
                />
              );
            })}
          </div>
        </Section>
      ) : null}
    </div>
  );
}

export default ContainersTab;
