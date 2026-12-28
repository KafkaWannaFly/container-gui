import { Descriptions, type DescriptionsProps, Empty, Table } from "antd";
import { formatDistanceToNow } from "date-fns";
import type { ReactNode } from "react";
import { CopyOutlined } from "../../../components/icons";
import { Section, useSections } from "../../../components/Section";
import { Mono, Pill } from "../../../components/ui";
import { localTime } from "../../../lib/format";
import { formatBytes, type ImageInspect } from "../../../types/docker";
import { formatPlatform, parseEnvEntries, registryPath, resolveManifest } from "./imageDetailUtils";

const OVERVIEW_SECTIONS = ["image", "config", "env", "labels"] as const;

function Dim({ children }: { children: ReactNode }) {
  return <span className="dim">{children}</span>;
}

function argv(args: string[] | null | undefined) {
  return args?.length ? <Mono>{JSON.stringify(args)}</Mono> : <Dim>not set</Dim>;
}

function KeyValueTable({
  title,
  head,
  rows,
}: {
  title: string;
  head: [string, string];
  rows: [string, string][];
}) {
  return (
    <Table
      size="small"
      pagination={false}
      rowKey={(r) => r[0]}
      dataSource={rows}
      scroll={{ x: "max-content" }}
      locale={{ emptyText: <Empty description={`No ${title}`} /> }}
      columns={[
        { title: head[0], width: 260, render: (_, r) => <span className="mono">{r[0]}</span> },
        {
          title: head[1],
          render: (_, r) => (
            <span className="mono dim env-val truncate" title={r[1]}>
              {r[1]}
            </span>
          ),
        },
      ]}
    />
  );
}

function buildSummaryItems({
  image,
  repo,
  tag,
  layerCount,
  withContent,
  onCopy,
}: {
  image: ImageInspect;
  repo: string;
  tag: string;
  layerCount: number;
  withContent: number;
  onCopy: (text: string, what: string) => void;
}): NonNullable<DescriptionsProps["items"]> {
  const manifest = resolveManifest(image, repo);
  const pullRef = manifest ? `${repo}:${tag}@${manifest}` : "";
  const platform = formatPlatform(image);
  const created = image.Created ? new Date(image.Created) : null;

  const copyable = (text: string, shown: string, what: string) => (
    <button type="button" className="copyable mono" onClick={() => onCopy(text, what)}>
      {shown}
      <CopyOutlined />
    </button>
  );

  return [
    { key: "id", label: "Image ID", children: copyable(image.Id, image.Id.slice(0, 26), "Image ID") },
    {
      key: "digest",
      label: "Digest",
      children: pullRef ? (
        copyable(pullRef, pullRef.length > 60 ? `${pullRef.slice(0, 60)}…` : pullRef, "Digest")
      ) : (
        <Dim>none — never pushed to or pulled from a registry</Dim>
      ),
    },
    {
      key: "source",
      label: "Source",
      children: manifest ? (
        <span style={{ display: "inline-flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <Pill tone="teal">pulled</Pill>
          <Mono>
            {registryPath(repo)}:{tag}
          </Mono>
        </span>
      ) : (
        <span style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
          <Pill tone="lav">local build</Pill>
          <span className="dim" style={{ fontSize: 12 }}>
            the original Dockerfile lives in its build context, not in the image
          </span>
        </span>
      ),
    },
    {
      key: "created",
      label: "Created",
      children: (
        <span>
          <Mono>{localTime(image.Created)}</Mono>
          {created ? (
            <span className="dim" style={{ fontSize: 12 }}>
              {" "}
              · {formatDistanceToNow(created, { addSuffix: true })}
            </span>
          ) : null}
        </span>
      ),
    },
    {
      key: "size",
      label: "Size",
      children: (
        <span>
          <Mono>{image.Size ? formatBytes(image.Size) : "—"}</Mono>
          {layerCount ? (
            <span className="dim" style={{ fontSize: 12 }}>
              {" "}
              · {layerCount} layers, {withContent} with content
            </span>
          ) : null}
        </span>
      ),
    },
    { key: "platform", label: "Platform", children: <Mono>{platform}</Mono> },
  ];
}

function buildConfigItems(image: ImageInspect): NonNullable<DescriptionsProps["items"]> {
  const config = image.Config;
  const ports = Object.keys(config?.ExposedPorts ?? {});
  return [
    { key: "entry", label: "Entrypoint", children: argv(config?.Entrypoint) },
    { key: "cmd", label: "Command", children: argv(config?.Cmd) },
    {
      key: "wd",
      label: "Working dir",
      children: config?.WorkingDir ? <Mono>{config.WorkingDir}</Mono> : <Mono>/</Mono>,
    },
    {
      key: "user",
      label: "User",
      children: config?.User ? <Mono>{config.User}</Mono> : <Dim>not set · runs as root</Dim>,
    },
    { key: "shell", label: "Shell", children: argv(config?.Shell) },
    {
      key: "ports",
      label: "Exposed ports",
      children: ports.length ? <Mono>{ports.join(", ")}</Mono> : <Dim>none</Dim>,
    },
    {
      key: "signal",
      label: "Stop signal",
      children: config?.StopSignal ? <Mono>{config.StopSignal}</Mono> : <Mono>SIGTERM</Mono>,
    },
  ];
}

export default function OverviewTab({
  image,
  tag,
  repo,
  layerCount,
  withContent,
  onCopy,
}: {
  image: ImageInspect;
  tag: string;
  repo: string;
  layerCount: number;
  withContent: number;
  onCopy: (text: string, what: string) => void;
}) {
  const { section } = useSections("image-detail.overview", OVERVIEW_SECTIONS);
  const env = parseEnvEntries(image.Config?.Env);
  const labels = Object.entries(image.Config?.Labels ?? {});
  const summary = buildSummaryItems({ image, repo, tag, layerCount, withContent, onCopy });
  const configItems = buildConfigItems(image);

  return (
    <div className="tab-stack">
      <Section id="image" title="Image" {...section}>
        <Descriptions column={1} size="small" bordered items={summary} />
      </Section>
      <Section id="config" title="Configuration" {...section}>
        <Descriptions column={1} size="small" bordered items={configItems} />
      </Section>
      <Section
        id="env"
        title="Environment"
        {...section}
        extra={
          <span className="dim note">
            {env.length} variable{env.length === 1 ? "" : "s"}
          </span>
        }
      >
        <KeyValueTable title="variables" head={["Variable", "Value"]} rows={env} />
      </Section>
      <Section
        id="labels"
        title="Labels"
        {...section}
        extra={
          <span className="dim note">
            {labels.length} label{labels.length === 1 ? "" : "s"}
          </span>
        }
      >
        <KeyValueTable title="labels" head={["Key", "Value"]} rows={labels} />
      </Section>
    </div>
  );
}
