import { Button, Descriptions, type DescriptionsProps, Tooltip } from "antd";
import { CodeOutlined, FileTextOutlined } from "../../../../components/icons";
import { CopyButton, Mono, Pill, StateDot } from "../../../../components/ui";
import { localTime, shellJoin } from "../../../../lib/format";
import { relativeAge, stateColor } from "../../model";
import { stateTone } from "../model";
import { asArray, asNumber, asRecord, asString, type KubeDetailTabProps } from "../types";
import { ContainerMountsTable } from "./ContainerMountsTable";
import { ContainerProbes } from "./ContainerProbes";
import {
  buildMountRows,
  type ContainerRole,
  type ContainerStatusInfo,
  deriveContainerStatus,
  extractProbes,
  formatResources,
  formatSecurityContext,
  formatTermination,
  type VolumeSourceMeta,
} from "./helpers";

function buildStateDescItems(info: ContainerStatusInfo): NonNullable<DescriptionsProps["items"]> {
  const items: NonNullable<DescriptionsProps["items"]> = [];

  if (info.running) {
    const startedAt = asString(info.running.startedAt);
    items.push({
      key: "started",
      label: "Started",
      children: startedAt ? (
        <span>
          <Mono>{localTime(startedAt)}</Mono> <span className="dim">({relativeAge(startedAt)} ago)</span>
        </span>
      ) : (
        <span className="dim">Running</span>
      ),
    });
  } else if (info.waiting) {
    const reason = asString(info.waiting.reason) || "Waiting";
    const message = asString(info.waiting.message);
    items.push({
      key: "waiting",
      label: "Current State",
      children: (
        <span>
          <Pill tone={stateTone(reason)}>{reason}</Pill>
          {message ? (
            <span className="muted" style={{ marginLeft: 8 }}>
              {message}
            </span>
          ) : null}
        </span>
      ),
    });
  } else if (info.terminated) {
    items.push({
      key: "terminated",
      label: "Terminated",
      children: <Mono>{formatTermination(info.terminated)}</Mono>,
    });
  } else {
    items.push({
      key: "started",
      label: "Started",
      children: <span className="dim">Waiting to start</span>,
    });
  }

  if (info.lastTerminated) {
    items.push({
      key: "lastTerminated",
      label: "Last Termination",
      children: (
        <span style={{ color: "var(--coral)" }} className="mono">
          {formatTermination(info.lastTerminated)}
        </span>
      ),
    });
  }

  return items;
}

function buildContainerDescItems(
  cSpec: Record<string, unknown>,
  info: ContainerStatusInfo,
): NonNullable<DescriptionsProps["items"]> {
  const image = asString(cSpec.image) || "—";
  const pullPolicy = asString(cSpec.imagePullPolicy) || "IfNotPresent";
  const command = asArray(cSpec.command).map((v) => asString(v));
  const args = asArray(cSpec.args).map((v) => asString(v));
  const ports = asArray(cSpec.ports).map(asRecord);
  const resources = formatResources(asRecord(cSpec.resources));
  const security = formatSecurityContext(asRecord(cSpec.securityContext));

  const descItems: DescriptionsProps["items"] = [
    {
      key: "image",
      label: "Image",
      children: (
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <Mono>{image}</Mono>
          <Pill tone="neutral">{pullPolicy}</Pill>
          <CopyButton text={image} what="Image" />
        </span>
      ),
    },
    {
      key: "cmd",
      label: "Command / Args",
      children:
        command.length || args.length ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {command.length ? (
              <span>
                <span className="dim" style={{ marginRight: 6 }}>
                  cmd:
                </span>
                <Mono>{shellJoin(command)}</Mono>
              </span>
            ) : null}
            {args.length ? (
              <span>
                <span className="dim" style={{ marginRight: 6 }}>
                  args:
                </span>
                <Mono>{shellJoin(args)}</Mono>
              </span>
            ) : null}
          </div>
        ) : (
          <span className="dim">(image entrypoint)</span>
        ),
    },
    {
      key: "resources",
      label: "Resources",
      children: (
        <span className="mono">
          <span className="dim">Requests:</span> {resources.req} <span className="dim">· Limits:</span>{" "}
          {resources.lim}
        </span>
      ),
    },
  ];

  if (ports.length) {
    descItems.push({
      key: "ports",
      label: "Ports",
      children: (
        <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
          {ports.map((p, idx) => {
            const portName = asString(p.name);
            const containerPort = asNumber(p.containerPort);
            const protocol = asString(p.protocol) || "TCP";
            const hostPort = asNumber(p.hostPort);
            const text = `${portName ? `${portName} · ` : ""}${hostPort ? `${hostPort}→` : ""}${containerPort ?? "?"}/${protocol}`;
            return (
              <Pill key={`${portName}-${containerPort}-${idx}`} tone="teal">
                <span className="mono">{text}</span>
              </Pill>
            );
          })}
        </span>
      ),
    });
  }

  if (security) {
    descItems.push({
      key: "security",
      label: "Security Context",
      children: <Mono>{security}</Mono>,
    });
  }

  descItems.push(...buildStateDescItems(info));
  return descItems;
}

export function ContainerCard({
  cSpec,
  cStatus,
  containerRole,
  namespace,
  volumeMap,
  onOpenTab,
  onNavigateObject,
}: {
  cSpec: Record<string, unknown>;
  cStatus: Record<string, unknown> | undefined;
  containerRole: ContainerRole;
  namespace: string | null;
  volumeMap: Map<string, VolumeSourceMeta>;
  onOpenTab: KubeDetailTabProps["onOpenTab"];
  onNavigateObject: KubeDetailTabProps["onNavigateObject"];
}) {
  const name = asString(cSpec.name) || "(unnamed)";
  const info = deriveContainerStatus(cStatus);
  const probes = extractProbes(cSpec, cStatus, info.state);
  const mounts = buildMountRows(cSpec.volumeMounts, volumeMap);
  const isNativeSidecar = containerRole === "init" && asString(cSpec.restartPolicy) === "Always";
  const rolePill =
    containerRole === "init" ? (
      <Pill tone="violet">{isNativeSidecar ? "sidecar init container" : "init container"}</Pill>
    ) : containerRole === "ephemeral" ? (
      <Pill tone="lav">ephemeral</Pill>
    ) : (
      <Pill tone="neutral">app container</Pill>
    );

  const descItems = buildContainerDescItems(cSpec, info);

  return (
    <div
      style={{
        border: "1px solid var(--graphite)",
        borderRadius: 8,
        background: "color-mix(in srgb, var(--paper) 1.5%, transparent)",
        padding: 14,
        display: "flex",
        flexDirection: "column",
        gap: 12,
      }}
    >
      <div className="toolbar">
        <StateDot state={info.state} color={stateColor(info.state)} label={info.state} size={9} />
        <span className="mono" style={{ color: "var(--paper)", fontSize: 14, fontWeight: 510 }}>
          {name}
        </span>
        {rolePill}
        <Pill tone={stateTone(info.state)}>{info.state}</Pill>
        {info.restarts > 0 ? (
          <Pill tone="coral">
            ↻ {info.restarts} restart{info.restarts === 1 ? "" : "s"}
          </Pill>
        ) : null}
        <span className="spacer" />
        <Button
          size="small"
          icon={<FileTextOutlined />}
          onClick={() => onOpenTab("logs", { container: name })}
        >
          Logs
        </Button>
        {containerRole !== "init" || isNativeSidecar ? (
          <Tooltip title={info.state === "Running" ? "Open interactive shell" : "Container is not running"}>
            <Button
              size="small"
              icon={<CodeOutlined />}
              disabled={info.state !== "Running"}
              onClick={() => onOpenTab("exec", { container: name })}
            >
              Exec
            </Button>
          </Tooltip>
        ) : null}
      </div>

      <Descriptions column={1} size="small" bordered items={descItems} />
      <ContainerProbes probes={probes} />
      <ContainerMountsTable mounts={mounts} namespace={namespace} onNavigateObject={onNavigateObject} />
    </div>
  );
}
