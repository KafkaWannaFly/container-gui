import { Button, Tabs } from "antd";
import { formatDistanceToNow } from "date-fns";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeftOutlined,
  BlockOutlined,
  CopyOutlined,
  DeleteOutlined,
  HistoryOutlined,
  InfoCircleOutlined,
} from "../../../components/icons";
import { Mono, Pill, StateDot } from "../../../components/ui";
import { type ContainerSummary, type ImageInspect, shortId } from "../../../types/docker";
import HeaderStats from "./HeaderStats";
import { formatPlatform, registryPath, resolveManifest } from "./imageDetailUtils";

export const TAB_KEYS = ["overview", "build", "containers"] as const;
export type TabKey = (typeof TAB_KEYS)[number];

interface ImageDetailHeaderProps {
  image: ImageInspect;
  title: string;
  repo: string;
  tag: string | undefined;
  tags: string[];
  sortedTags: string[];
  usedTags: Set<string>;
  containers: ContainerSummary[];
  layerCount: number;
  withContent: number;
  historyLoading: boolean;
  tab: TabKey;
  deleting: boolean;
  onBack: () => void;
  onDelete: () => void;
  onTabChange: (key: string) => void;
  onCopy: (text: string, what: string) => void;
}

export default function ImageDetailHeader({
  image,
  title,
  repo,
  tag,
  tags,
  sortedTags,
  usedTags,
  containers,
  layerCount,
  withContent,
  historyLoading,
  tab,
  deleting,
  onBack,
  onDelete,
  onTabChange,
  onCopy,
}: ImageDetailHeaderProps) {
  const manifest = resolveManifest(image, repo);
  const platform = formatPlatform(image);
  const ports = Object.keys(image.Config?.ExposedPorts ?? {});
  const created = image.Created ? new Date(image.Created) : null;
  const runningContainers = containers.filter((c) => c.state === "running").length;

  const tabItems: { key: TabKey; icon: ReactNode; label: string; count?: number }[] = [
    { key: "overview", icon: <InfoCircleOutlined />, label: "Overview" },
    { key: "build", icon: <HistoryOutlined />, label: "Build", count: layerCount },
    { key: "containers", icon: <BlockOutlined />, label: "Containers", count: containers.length },
  ];

  return (
    <div className="detail-head">
      <div className="detail-head-inner">
        <div className="crumbs">
          <Link to="/images">Images</Link>
          <span>/</span>
          <span style={{ color: "var(--fog)" }}>{title}</span>
        </div>

        <div className="head-row">
          <Button
            type="text"
            icon={<ArrowLeftOutlined />}
            aria-label="Back to images"
            onClick={onBack}
            style={{ marginTop: 2 }}
          />
          <div style={{ flex: 1, minWidth: 240 }}>
            <div className="detail-title">
              {runningContainers > 0 ? (
                <StateDot
                  state="running"
                  size={9}
                  label={`In use by ${runningContainers} running container(s)`}
                />
              ) : containers.length > 0 ? (
                <StateDot
                  state="in-use"
                  size={9}
                  color="var(--amber)"
                  label={`Used by ${containers.length} stopped container(s)`}
                />
              ) : (
                <StateDot state="unused" size={9} label="Unused" />
              )}
              {title}
              <Pill tone={manifest ? "teal" : "lav"}>{manifest ? "pulled" : "local build"}</Pill>
              <Pill tone={runningContainers > 0 ? "green" : containers.length > 0 ? "amber" : "neutral"}>
                {containers.length > 0 ? "in use" : "unused"}
              </Pill>
            </div>
            <div className="detail-sub">
              <Mono>{manifest && tag ? `${registryPath(repo)}:${tag}` : repo}</Mono>
              <span className="dim">·</span>
              <button type="button" className="copyable mono" onClick={() => onCopy(image.Id, "Image ID")}>
                {shortId(image.Id)}
                <CopyOutlined />
              </button>
              <span className="dim">·</span>
              <span className="mono dim">
                {created ? `created ${formatDistanceToNow(created, { addSuffix: true })}` : "created unknown"}
              </span>
            </div>
          </div>

          <div className="toolbar">
            <Button danger icon={<DeleteOutlined />} loading={deleting} onClick={onDelete}>
              Delete image
            </Button>
          </div>
        </div>

        {sortedTags.length ? (
          <div className="tag-row" style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 12 }}>
            {sortedTags.map((t) => (
              <button
                key={t}
                type="button"
                className="tag-pill"
                title={`Copy ${repo}:${t}`}
                aria-label={`Copy ${repo}:${t}`}
                onClick={() => onCopy(`${repo}:${t}`, "Image reference")}
              >
                <Pill tone={usedTags.has(t) ? "green" : "neutral"}>
                  {t}
                  <CopyOutlined className="tag-pill-icon" />
                </Pill>
              </button>
            ))}
          </div>
        ) : null}

        <HeaderStats
          image={image}
          platform={platform}
          layerCount={layerCount}
          withContent={withContent}
          historyLoading={historyLoading}
          containers={containers}
          tags={tags}
          tag={tag}
          ports={ports}
        />

        <Tabs
          activeKey={tab}
          onChange={onTabChange}
          items={tabItems.map((t) => ({
            key: t.key,
            label: (
              <span>
                {t.icon} {t.label}
                {t.count !== undefined ? <span className="dim"> {t.count}</span> : null}
              </span>
            ),
          }))}
        />
      </div>
    </div>
  );
}
