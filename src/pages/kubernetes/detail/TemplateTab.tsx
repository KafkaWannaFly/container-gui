import { Empty } from "antd";
import { useMemo } from "react";
import { CollapseAllButton, Section, useSections } from "../../../components/Section";
import { resolvePodTemplate } from "./template/format";
import { TemplateContainerCard } from "./template/TemplateContainerCard";
import { TemplateMetaDescriptions } from "./template/TemplateMetaSection";
import { asArray, asRecord, asString, type KubeDetailTabProps } from "./types";

export function TemplateTab({ detail, onNavigateObject }: KubeDetailTabProps) {
  const spec = useMemo(() => asRecord(detail.object.spec), [detail.object]);
  const isCronJob = detail.kind === "CronJob";

  const { jobSpec, template } = useMemo(() => resolvePodTemplate(spec, isCronJob), [isCronJob, spec]);

  const podSpec = useMemo(() => asRecord(template.spec), [template]);
  const podMeta = useMemo(() => asRecord(template.metadata), [template]);

  const initContainers = useMemo(() => asArray(podSpec.initContainers).map(asRecord), [podSpec]);
  const appContainers = useMemo(() => asArray(podSpec.containers).map(asRecord), [podSpec]);

  const sectionIds = useMemo(() => {
    const ids = ["tpl-meta"];
    if (initContainers.length) ids.push("tpl-init");
    if (appContainers.length) ids.push("tpl-app");
    return ids;
  }, [initContainers.length, appContainers.length]);

  const { section, allClosed, toggleAll } = useSections("k8s-detail.workload-template", sectionIds);

  if (!Object.keys(podSpec).length) {
    return (
      <div className="card">
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No Pod template specification found." />
      </div>
    );
  }

  return (
    <div className="tab-stack">
      <div className="toolbar">
        <span className="spacer" />
        <CollapseAllButton allClosed={allClosed} onClick={toggleAll} />
      </div>

      <Section id="tpl-meta" title={isCronJob ? "Job & Pod Template Spec" : "Pod Template Spec"} {...section}>
        <TemplateMetaDescriptions
          podSpec={podSpec}
          podMeta={podMeta}
          jobSpec={jobSpec}
          kind={detail.kind}
          isCronJob={isCronJob}
          namespace={detail.namespace}
          onNavigateObject={onNavigateObject}
        />
      </Section>

      {initContainers.length ? (
        <Section
          id="tpl-init"
          title="Init Containers"
          extra={<span className="note dim">{initContainers.length}</span>}
          {...section}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {initContainers.map((c) => (
              <TemplateContainerCard
                key={`init:${asString(c.name) || "(unnamed)"}`}
                container={c}
                isInit
                namespace={detail.namespace}
                onNavigateObject={onNavigateObject}
              />
            ))}
          </div>
        </Section>
      ) : null}

      {appContainers.length ? (
        <Section
          id="tpl-app"
          title="Containers"
          extra={<span className="note dim">{appContainers.length}</span>}
          {...section}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {appContainers.map((c) => (
              <TemplateContainerCard
                key={`app:${asString(c.name) || "(unnamed)"}`}
                container={c}
                isInit={false}
                namespace={detail.namespace}
                onNavigateObject={onNavigateObject}
              />
            ))}
          </div>
        </Section>
      ) : null}
    </div>
  );
}
