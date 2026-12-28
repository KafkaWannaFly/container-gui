import { openUrl } from "@tauri-apps/plugin-opener";
import { Button, Dropdown, type MenuProps, Tooltip } from "antd";
import {
  MinusOutlined,
  MoreOutlined,
  PlayCircleOutlined,
  PlusOutlined,
  PoweroffOutlined,
} from "../../../../components/icons";
import { CopyButton, Pill, StateDot, type useColumnMaxChars } from "../../../../components/ui";
import { useSvcColor } from "../../../../hooks/useSvcColor";
import { compactDuration } from "../../../../lib/format";
import type { ContainerInspect, ContainerStats, ContainerSummary } from "../../../../types/docker";
import { formatBytes, formatRate, middleEllipsis, portUrl } from "../../../../types/docker";
import type { ServiceInfo } from "../model";
import { nameOf, publishedPorts } from "./model";

/** Two stacked rates, e.g. ↓ received over ↑ sent. */
function RatePair({ a, b, labels }: { a: number | null; b: number | null; labels: [string, string] }) {
  return (
    <span
      className="mono"
      style={{
        display: "inline-flex",
        flexDirection: "column",
        fontSize: 12,
        lineHeight: 1.4,
        whiteSpace: "nowrap",
      }}
    >
      <span>
        <span className="dim">{labels[0]}</span> {formatRate(a)}
      </span>
      <span>
        <span className="dim">{labels[1]}</span> {formatRate(b)}
      </span>
    </span>
  );
}

function ServiceNameCell({
  ctr,
  services,
  byService,
  serviceNameSet,
  serviceCol,
  onScale,
}: {
  ctr: ContainerSummary;
  services: ServiceInfo[];
  byService: Map<string, ContainerSummary[]>;
  serviceNameSet: Set<string>;
  serviceCol: ReturnType<typeof useColumnMaxChars>;
  onScale: (service: string, replicas: number) => void;
}) {
  const svcColor = useSvcColor();
  const service = ctr.composeService ?? "";
  const info = services.find((svc) => svc.name === service);
  const isFirst = byService.get(service)?.[0]?.id === ctr.id;
  const orphan = !serviceNameSet.has(service);
  const count = byService.get(service)?.length ?? 0;
  const ordinal = (byService.get(service)?.indexOf(ctr) ?? -1) + 1;
  const full = nameOf(ctr);
  const short = middleEllipsis(full, serviceCol.maxChars(16, 7.8));
  const image = middleEllipsis(ctr.image, serviceCol.maxChars(16, 7.8));
  return (
    <div
      className="col-ellipsis-box"
      style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 2 }}
    >
      <span style={{ display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap" }}>
        <span style={{ width: 3, height: 12, borderRadius: 2, background: svcColor(service) }} />
        <span style={{ color: orphan ? "var(--fog)" : "var(--paper)" }}>{service || "—"}</span>
        {count > 1 ? <span className="mono dim">#{ordinal}</span> : null}
        {info?.scalable && isFirst ? (
          <span className="g-stepper">
            <Button
              type="text"
              size="small"
              icon={<MinusOutlined />}
              disabled={count <= 1}
              onClick={(event) => {
                event.stopPropagation();
                onScale(service, count - 1);
              }}
            />
            <span className="mono">×{count}</span>
            <Button
              type="text"
              size="small"
              icon={<PlusOutlined />}
              disabled={count >= 6}
              onClick={(event) => {
                event.stopPropagation();
                onScale(service, count + 1);
              }}
            />
          </span>
        ) : null}
        {info?.profiles.length ? <Pill tone="neutral">profile: {info.profiles.join(",")}</Pill> : null}
        {orphan ? (
          <Tooltip title="Not defined in any compose file anymore">
            <span>
              <Pill tone="neutral">orphan</Pill>
            </span>
          </Tooltip>
        ) : null}
      </span>
      <Tooltip title={short !== full ? full : undefined}>
        <span className="mono dim" style={{ whiteSpace: "nowrap" }}>
          {short}
        </span>
      </Tooltip>
      <Tooltip title={image !== ctr.image ? ctr.image : undefined}>
        <span className="mono" style={{ whiteSpace: "nowrap" }}>
          {image}
        </span>
      </Tooltip>
    </div>
  );
}

function ServicePortsCell({ ctr }: { ctr: ContainerSummary }) {
  const published = publishedPorts(ctr.ports);
  if (!published.length) return <span className="dim">—</span>;
  return (
    <div style={{ display: "flex", flexDirection: "column", whiteSpace: "nowrap" }}>
      {published.map((port) => {
        const url = portUrl(port.publicPort ?? 0, port.privatePort);
        return (
          <span key={`${port.publicPort}->${port.privatePort}/${port.type}`} className="mono dim port-row">
            <Tooltip title={`Open ${url} in the browser`}>
              <button type="button" className="port-link" onClick={() => void openUrl(url)}>
                localhost:{port.publicPort}
              </button>
            </Tooltip>
            {" → "}
            {port.privatePort}/{port.type}
            <CopyButton text={url} what="URL" />
          </span>
        );
      })}
    </div>
  );
}

function renderServiceStatus(
  ctr: ContainerSummary,
  states: Map<string, string>,
  inspectById: Map<string, ContainerInspect>,
) {
  const state = states.get(ctr.id) ?? ctr.state;
  const inspect = inspectById.get(ctr.id);
  const started = inspect?.State?.StartedAt;
  const exit = inspect?.State?.ExitCode;
  return (
    <span
      className="fs12"
      style={{
        whiteSpace: "nowrap",
        ...(state === "exited" ? { color: "var(--coral)" } : { color: "var(--fog)" }),
      }}
    >
      {state === "running" && started && !started.startsWith("0001")
        ? `up ${compactDuration(Date.now() - new Date(started).getTime())}`
        : state === "paused"
          ? "paused"
          : state === "exited"
            ? `exited${exit != null ? ` (${exit})` : ""}`
            : state}
      {inspect?.RestartCount ? <span className="dim"> · {inspect.RestartCount}↻</span> : null}
    </span>
  );
}

function ServiceActionsCell({
  ctr,
  states,
  groups,
  act,
}: {
  ctr: ContainerSummary;
  states: Map<string, string>;
  groups: MenuProps["items"][];
  act: (ctr: ContainerSummary, verb: "start" | "stop" | "restart") => void;
}) {
  if (!groups.length) return null;
  const state = states.get(ctr.id) ?? ctr.state;
  const items: MenuProps["items"] = groups.flatMap((group, i) => [
    ...(i > 0 && group?.length ? [{ type: "divider" as const }] : []),
    ...(group ?? []),
  ]);
  return (
    <span className="row-act" style={{ display: "inline-flex", alignItems: "center", gap: 0 }}>
      {state === "running" ? (
        <Tooltip title="Stop">
          <Button
            color="danger"
            variant="text"
            size="small"
            aria-label="Stop"
            icon={<PoweroffOutlined />}
            onClick={(event) => {
              event.stopPropagation();
              act(ctr, "stop");
            }}
          />
        </Tooltip>
      ) : state === "exited" || state === "created" || state === "dead" ? (
        <Tooltip title="Start">
          <Button
            color="primary"
            variant="text"
            size="small"
            aria-label="Start"
            icon={<PlayCircleOutlined />}
            onClick={(event) => {
              event.stopPropagation();
              act(ctr, "start");
            }}
          />
        </Tooltip>
      ) : null}
      <Dropdown
        trigger={["click"]}
        placement="bottomRight"
        menu={{ items, onClick: ({ domEvent }) => domEvent.stopPropagation() }}
      >
        <Button
          type="text"
          size="small"
          icon={<MoreOutlined />}
          aria-label="More"
          onClick={(event) => event.stopPropagation()}
        />
      </Dropdown>
    </span>
  );
}

export function createServiceColumns({
  services,
  byService,
  serviceNameSet,
  serviceCol,
  statsById,
  inspectById,
  states,
  rowMenuGroups,
  onScale,
  act,
}: {
  services: ServiceInfo[];
  byService: Map<string, ContainerSummary[]>;
  serviceNameSet: Set<string>;
  serviceCol: ReturnType<typeof useColumnMaxChars>;
  statsById: Map<string, ContainerStats>;
  inspectById: Map<string, ContainerInspect>;
  states: Map<string, string>;
  rowMenuGroups: (ctr: ContainerSummary) => MenuProps["items"][];
  onScale: (service: string, replicas: number) => void;
  act: (ctr: ContainerSummary, verb: "start" | "stop" | "restart") => void;
}) {
  const running = (ctr: ContainerSummary) => states.get(ctr.id) === "running";
  return [
    {
      title: "",
      key: "dot",
      width: 30,
      render: (_: unknown, ctr: ContainerSummary) => <StateDot state={states.get(ctr.id) ?? ctr.state} />,
    },
    {
      title: serviceCol.title("Service"),
      key: "service",
      render: (_: unknown, ctr: ContainerSummary) => (
        <ServiceNameCell
          ctr={ctr}
          services={services}
          byService={byService}
          serviceNameSet={serviceNameSet}
          serviceCol={serviceCol}
          onScale={onScale}
        />
      ),
    },
    {
      title: "Ports",
      key: "ports",
      render: (_: unknown, ctr: ContainerSummary) => <ServicePortsCell ctr={ctr} />,
    },
    {
      title: "CPU",
      key: "cpu",
      width: 84,
      render: (_: unknown, ctr: ContainerSummary) => {
        const stat = running(ctr) ? statsById.get(ctr.id) : undefined;
        return (
          <span className="mono" style={{ whiteSpace: "nowrap" }}>
            {stat?.cpuPercent != null ? `${(stat.cpuPercent / 100).toFixed(2)} cpu` : "—"}
          </span>
        );
      },
    },
    {
      title: "Memory",
      key: "mem",
      width: 96,
      render: (_: unknown, ctr: ContainerSummary) => {
        const stats = running(ctr) ? statsById.get(ctr.id) : undefined;
        return (
          <span className="mono" style={{ whiteSpace: "nowrap" }}>
            {stats ? formatBytes(stats.memoryUsage, 1) : "—"}
          </span>
        );
      },
    },
    {
      title: "Network I/O",
      key: "net",
      width: 132,
      render: (_: unknown, ctr: ContainerSummary) => {
        const stats = running(ctr) ? statsById.get(ctr.id) : undefined;
        if (!stats) return <span className="dim">—</span>;
        return <RatePair a={stats.netRxRate} b={stats.netTxRate} labels={["↓", "↑"]} />;
      },
    },
    {
      title: "Block I/O",
      key: "block",
      width: 120,
      render: (_: unknown, ctr: ContainerSummary) => {
        const stats = running(ctr) ? statsById.get(ctr.id) : undefined;
        if (!stats) return <span className="dim">—</span>;
        return <RatePair a={stats.blockReadRate} b={stats.blockWriteRate} labels={["R", "W"]} />;
      },
    },
    {
      title: "Status",
      key: "status",
      width: 150,
      render: (_: unknown, ctr: ContainerSummary) => renderServiceStatus(ctr, states, inspectById),
    },
    {
      title: "",
      key: "act",
      width: 96,
      align: "right" as const,
      render: (_: unknown, ctr: ContainerSummary) => (
        <ServiceActionsCell ctr={ctr} states={states} groups={rowMenuGroups(ctr)} act={act} />
      ),
    },
  ];
}
