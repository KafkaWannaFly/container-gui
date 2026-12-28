import { Tooltip } from "antd";
import type { ReactNode } from "react";
import { type ContainerSummary, formatBytes, type ImageInspect } from "../../../types/docker";

export default function HeaderStats({
  image,
  platform,
  layerCount,
  withContent,
  historyLoading,
  containers,
  tags,
  tag,
  ports,
}: {
  image: ImageInspect;
  platform: string;
  layerCount: number;
  withContent: number;
  historyLoading: boolean;
  containers: ContainerSummary[];
  tags: string[];
  tag: string | undefined;
  ports: string[];
}) {
  const runningCount = containers.filter((c) => c.state === "running").length;
  const cells: { k: string; v: ReactNode; small?: ReactNode; tip: string }[] = [
    {
      k: "Size",
      v: image.Size ? formatBytes(image.Size) : "—",
      tip: "Total uncompressed disk space used by this image's layers.",
    },
    {
      k: "Layers",
      v: historyLoading ? "—" : layerCount,
      small: withContent ? `${withContent} with content` : null,
      tip: "Total build steps in image history, and how many layers add filesystem content.",
    },
    {
      k: "Platform",
      v: platform,
      tip: "Target operating system and CPU architecture.",
    },
    {
      k: "Containers",
      v: containers.length,
      small: containers.length ? `${runningCount} running` : "unused",
      tip: "Containers created from this image, and how many are currently running.",
    },
    {
      k: "Tags",
      v: (
        <>
          {tags.length}
          <small style={{ display: "inline", marginLeft: 5, marginTop: 0 }}>
            {tag ? `:${tag}` : "dangling"}
          </small>
        </>
      ),
      tip: "Repository tags pointing to this image ID.",
    },
    {
      k: "Exposed Ports",
      v: ports.length ? ports.join(", ") : "—",
      tip: "Ports declared with EXPOSE in the image configuration.",
    },
  ];
  return (
    <div className="stats">
      {cells.map((cell) => (
        <Tooltip key={cell.k} title={cell.tip} mouseEnterDelay={0.3}>
          <div className="stat">
            <div className="k">{cell.k}</div>
            <div className="v">
              {cell.v}
              {cell.small ? <small>{cell.small}</small> : null}
            </div>
          </div>
        </Tooltip>
      ))}
    </div>
  );
}
