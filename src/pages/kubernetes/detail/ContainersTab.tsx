import { Button, Descriptions, type DescriptionsProps, Empty, Table, Tooltip } from "antd";
import { useMemo } from "react";
import { CodeOutlined, FileTextOutlined } from "../../../components/icons";
import { CollapseAllButton, Section, useSections } from "../../../components/Section";
import { CopyButton, Mono, Pill, StateDot } from "../../../components/ui";
import { localTime, shellJoin } from "../../../lib/format";
import { KubeKindIcon } from "../KubeKindIcon";
import { kindColor, relativeAge, stateColor } from "../model";
import {
  asArray,
  asBool,
  asNumber,
  asRecord,
  asString,
  asStringRecord,
  type KubeDetailTabProps,
} from "./types";

type ContainerRole = "init" | "app" | "ephemeral";

interface ProbeInfo {
  kind: "Startup" | "Readiness" | "Liveness";
  spec: string;
  timing: string;
  statusLabel: string;
  statusTone: string;
}

interface MountRow {
  key: string;
  volume: string;
  mountPath: string;
  subPath: string;
  mode: "ro" | "rw";
  sourceKind: string | null;
  sourceName: string | null;
  sourceSummary: string;
}

interface VolumeSourceMeta {
  type: string;
  linkKind: string | null;
  linkName: string | null;
  summary: string;
}

function stateTone(state: string | null | undefined): string {
  switch (state) {
    case "Running":
    case "Healthy":
    case "Ready":
    case "Active":
    case "Bound":
      return "green";
    case "Succeeded":
    case "Complete":
    case "Completed":
      return "teal";
    case "Pending":
    case "Degraded":
    case "Progressing":
    case "Waiting":
    case "ContainerCreating":
    case "PodInitializing":
      return "amber";
    case "Failed":
    case "Terminated":
    case "CrashLoopBackOff":
    case "Error":
    case "OOMKilled":
    case "ImagePullBackOff":
    case "ErrImagePull":
    case "InvalidImageName":
    case "CreateContainerConfigError":
    case "CreateContainerError":
    case "RunContainerError":
      return "coral";
    default:
      return "neutral";
  }
}

function describeVolumeSource(vol: Record<string, unknown>): VolumeSourceMeta {
  if ("configMap" in vol && vol.configMap) {
    const name = asString(asRecord(vol.configMap).name);
    return { type: "ConfigMap", linkKind: "ConfigMap", linkName: name || null, summary: name || "ConfigMap" };
  }
  if ("secret" in vol && vol.secret) {
    const name = asString(asRecord(vol.secret).secretName);
    return { type: "Secret", linkKind: "Secret", linkName: name || null, summary: name || "Secret" };
  }
  if ("persistentVolumeClaim" in vol && vol.persistentVolumeClaim) {
    const name = asString(asRecord(vol.persistentVolumeClaim).claimName);
    return { type: "PVC", linkKind: "PVC", linkName: name || null, summary: name || "PVC" };
  }
  if ("projected" in vol && vol.projected) {
    const sources = asArray(asRecord(vol.projected).sources).map(asRecord);
    const parts = sources.map((s) => {
      if ("serviceAccountToken" in s) return "serviceAccountToken";
      if ("configMap" in s) return `ConfigMap/${asString(asRecord(s.configMap).name)}`;
      if ("secret" in s) return `Secret/${asString(asRecord(s.secret).name)}`;
      if ("downwardAPI" in s) return "downwardAPI";
      return Object.keys(s)[0] ?? "source";
    });
    return {
      type: "Projected",
      linkKind: null,
      linkName: null,
      summary: parts.length ? `Projected (${parts.join(", ")})` : "Projected",
    };
  }
  if ("emptyDir" in vol && vol.emptyDir) {
    const ed = asRecord(vol.emptyDir);
    const medium = asString(ed.medium);
    return {
      type: "EmptyDir",
      linkKind: null,
      linkName: null,
      summary: medium ? `EmptyDir (${medium})` : "EmptyDir",
    };
  }
  if ("hostPath" in vol && vol.hostPath) {
    const hp = asRecord(vol.hostPath);
    return {
      type: "HostPath",
      linkKind: null,
      linkName: null,
      summary: `HostPath ${asString(hp.path)}`,
    };
  }
  if ("downwardAPI" in vol && vol.downwardAPI) {
    return { type: "DownwardAPI", linkKind: null, linkName: null, summary: "DownwardAPI" };
  }
  if ("csi" in vol && vol.csi) {
    return {
      type: "CSI",
      linkKind: null,
      linkName: null,
      summary: `CSI ${asString(asRecord(vol.csi).driver)}`,
    };
  }
  const otherKey = Object.keys(vol).find((k) => k !== "name");
  return {
    type: otherKey ?? "Volume",
    linkKind: null,
    linkName: null,
    summary: otherKey ?? "—",
  };
}

function formatProbeHandler(probe: Record<string, unknown>): string {
  if ("httpGet" in probe && probe.httpGet) {
    const http = asRecord(probe.httpGet);
    const scheme = (asString(http.scheme) || "HTTP").toUpperCase();
    const host = asString(http.host);
    const port = asString(http.port);
    const path = asString(http.path) || "/";
    return `${scheme} GET ${host}:${port}${path}`;
  }
  if ("tcpSocket" in probe && probe.tcpSocket) {
    const tcp = asRecord(probe.tcpSocket);
    const host = asString(tcp.host);
    const port = asString(tcp.port);
    return `TCP ${host}:${port}`;
  }
  if ("exec" in probe && probe.exec) {
    const cmd = asArray(asRecord(probe.exec).command).map((v) => asString(v));
    return `EXEC ${shellJoin(cmd) || "(empty)"}`;
  }
  if ("grpc" in probe && probe.grpc) {
    const grpc = asRecord(probe.grpc);
    const port = asString(grpc.port);
    const service = asString(grpc.service);
    return `gRPC :${port}${service ? `/${service}` : ""}`;
  }
  return "Custom probe";
}

function formatProbeTiming(probe: Record<string, unknown>): string {
  const parts: string[] = [];
  const delay = asNumber(probe.initialDelaySeconds);
  const period = asNumber(probe.periodSeconds) ?? 10;
  const timeout = asNumber(probe.timeoutSeconds) ?? 1;
  const success = asNumber(probe.successThreshold);
  const failure = asNumber(probe.failureThreshold) ?? 3;
  if (delay != null && delay > 0) parts.push(`delay ${delay}s`);
  parts.push(`every ${period}s`);
  parts.push(`timeout ${timeout}s`);
  if (success != null && success > 1) parts.push(`ok ${success}`);
  parts.push(`fail ${failure}`);
  return parts.join(" · ");
}

function extractProbes(
  spec: Record<string, unknown>,
  status: Record<string, unknown> | undefined,
  containerState: string,
): ProbeInfo[] {
  const out: ProbeInfo[] = [];
  const ready = status ? asBool(status.ready) : null;
  const started = status ? asBool(status.started) : null;

  const entries: [ProbeInfo["kind"], string][] = [
    ["Startup", "startupProbe"],
    ["Readiness", "readinessProbe"],
    ["Liveness", "livenessProbe"],
  ];
  for (const [kind, field] of entries) {
    const raw = spec[field];
    if (!raw || typeof raw !== "object") continue;
    const probe = asRecord(raw);
    let statusLabel = "Configured";
    let statusTone = "neutral";
    if (kind === "Readiness" && ready !== null) {
      if (ready) {
        statusLabel = "Passing";
        statusTone = "green";
      } else if (containerState === "Running") {
        statusLabel = "Failing";
        statusTone = "coral";
      } else {
        statusLabel = "Not Ready";
        statusTone = "amber";
      }
    } else if (kind === "Startup" && started !== null) {
      statusLabel = started ? "Started" : "Starting";
      statusTone = started ? "green" : "amber";
    } else if (kind === "Liveness" && containerState === "Running") {
      statusLabel = "Active";
      statusTone = "teal";
    }
    out.push({
      kind,
      spec: formatProbeHandler(probe),
      timing: formatProbeTiming(probe),
      statusLabel,
      statusTone,
    });
  }
  return out;
}

function formatResources(resources: Record<string, unknown>): { req: string; lim: string } {
  const formatMap = (map: Record<string, string>) => {
    const entries = Object.entries(map);
    if (!entries.length) return "none";
    return entries.map(([k, v]) => `${k}: ${v}`).join(" · ");
  };
  return {
    req: formatMap(asStringRecord(resources.requests)),
    lim: formatMap(asStringRecord(resources.limits)),
  };
}

function formatSecurityContext(sc: Record<string, unknown>): string {
  const parts: string[] = [];
  const privileged = asBool(sc.privileged);
  const runAsNonRoot = asBool(sc.runAsNonRoot);
  const runAsUser = asNumber(sc.runAsUser);
  const runAsGroup = asNumber(sc.runAsGroup);
  const roRoot = asBool(sc.readOnlyRootFilesystem);
  const allowPrivEsc = asBool(sc.allowPrivilegeEscalation);
  const procMount = asString(sc.procMount);
  const caps = asRecord(sc.capabilities);
  const addCaps = asArray(caps.add)
    .map((v) => asString(v))
    .filter(Boolean);
  const dropCaps = asArray(caps.drop)
    .map((v) => asString(v))
    .filter(Boolean);
  const seccompType = asString(asRecord(sc.seccompProfile).type);

  if (privileged !== null) parts.push(`privileged: ${String(privileged)}`);
  if (runAsNonRoot !== null) parts.push(`runAsNonRoot: ${String(runAsNonRoot)}`);
  if (runAsUser !== null) parts.push(`uid: ${runAsUser}`);
  if (runAsGroup !== null) parts.push(`gid: ${runAsGroup}`);
  if (roRoot !== null) parts.push(`readOnlyRootFilesystem: ${String(roRoot)}`);
  if (allowPrivEsc !== null) parts.push(`allowPrivilegeEscalation: ${String(allowPrivEsc)}`);
  if (procMount) parts.push(`procMount: ${procMount}`);
  if (addCaps.length) parts.push(`add: [${addCaps.join(", ")}]`);
  if (dropCaps.length) parts.push(`drop: [${dropCaps.join(", ")}]`);
  if (seccompType) parts.push(`seccomp: ${seccompType}`);
  return parts.join(" · ");
}

function deriveContainerStatus(status: Record<string, unknown> | undefined) {
  const stateObj = asRecord(status?.state);
  const lastStateObj = asRecord(status?.lastState);
  const running = "running" in stateObj && stateObj.running ? asRecord(stateObj.running) : null;
  const waiting = "waiting" in stateObj && stateObj.waiting ? asRecord(stateObj.waiting) : null;
  const terminated = "terminated" in stateObj && stateObj.terminated ? asRecord(stateObj.terminated) : null;
  const lastTerminated =
    "terminated" in lastStateObj && lastStateObj.terminated ? asRecord(lastStateObj.terminated) : null;

  let state = "Waiting";
  if (running) {
    state = "Running";
  } else if (waiting) {
    state = asString(waiting.reason) || "Waiting";
  } else if (terminated) {
    const exitCode = asNumber(terminated.exitCode);
    const reason = asString(terminated.reason);
    if (reason === "Completed" || exitCode === 0) state = "Succeeded";
    else state = reason || "Terminated";
  }

  return {
    state,
    ready: status ? Boolean(asBool(status.ready)) : false,
    restarts: status ? (asNumber(status.restartCount) ?? 0) : 0,
    running,
    waiting,
    terminated,
    lastTerminated,
  };
}

function formatTermination(term: Record<string, unknown>): string {
  const reason = asString(term.reason) || "Terminated";
  const exitCode = asNumber(term.exitCode);
  const signal = asNumber(term.signal);
  const startedAt = asString(term.startedAt);
  const finishedAt = asString(term.finishedAt);
  const message = asString(term.message);

  const bits: string[] = [reason];
  if (exitCode !== null) bits.push(`exit code ${exitCode}`);
  if (signal !== null && signal > 0) bits.push(`signal ${signal}`);
  let line = bits.join(" · ");
  if (startedAt || finishedAt) {
    line += ` (${startedAt ? localTime(startedAt) : "—"} → ${finishedAt ? localTime(finishedAt) : "—"})`;
  }
  if (message) line += ` — ${message}`;
  return line;
}

export function ContainersTab({ detail, onOpenTab, onNavigateObject }: KubeDetailTabProps) {
  const spec = useMemo(() => asRecord(detail.object.spec), [detail.object]);
  const status = useMemo(() => asRecord(detail.object.status), [detail.object]);

  const initSpecs = useMemo(() => asArray(spec.initContainers).map(asRecord), [spec]);
  const appSpecs = useMemo(() => asArray(spec.containers).map(asRecord), [spec]);
  const ephemeralSpecs = useMemo(() => asArray(spec.ephemeralContainers).map(asRecord), [spec]);

  const initStatusMap = useMemo(() => {
    const map = new Map<string, Record<string, unknown>>();
    for (const item of asArray(status.initContainerStatuses).map(asRecord)) {
      const name = asString(item.name);
      if (name) map.set(name, item);
    }
    return map;
  }, [status]);

  const appStatusMap = useMemo(() => {
    const map = new Map<string, Record<string, unknown>>();
    for (const item of asArray(status.containerStatuses).map(asRecord)) {
      const name = asString(item.name);
      if (name) map.set(name, item);
    }
    return map;
  }, [status]);

  const ephemeralStatusMap = useMemo(() => {
    const map = new Map<string, Record<string, unknown>>();
    for (const item of asArray(status.ephemeralContainerStatuses).map(asRecord)) {
      const name = asString(item.name);
      if (name) map.set(name, item);
    }
    return map;
  }, [status]);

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

  const renderContainerCard = (
    cSpec: Record<string, unknown>,
    cStatus: Record<string, unknown> | undefined,
    role: ContainerRole,
  ) => {
    const name = asString(cSpec.name) || "(unnamed)";
    const image = asString(cSpec.image) || "—";
    const pullPolicy = asString(cSpec.imagePullPolicy) || "IfNotPresent";
    const command = asArray(cSpec.command).map((v) => asString(v));
    const args = asArray(cSpec.args).map((v) => asString(v));
    const ports = asArray(cSpec.ports).map(asRecord);
    const resources = formatResources(asRecord(cSpec.resources));
    const security = formatSecurityContext(asRecord(cSpec.securityContext));
    const info = deriveContainerStatus(cStatus);
    const probes = extractProbes(cSpec, cStatus, info.state);
    const mounts: MountRow[] = asArray(cSpec.volumeMounts).map((raw, idx) => {
      const m = asRecord(raw);
      const volName = asString(m.name);
      const mountPath = asString(m.mountPath);
      const subPath = asString(m.subPath);
      const meta = volumeMap.get(volName);
      return {
        key: `${volName}:${mountPath}:${subPath}:${idx}`,
        volume: volName,
        mountPath,
        subPath,
        mode: asBool(m.readOnly) ? "ro" : "rw",
        sourceKind: meta?.linkKind ?? null,
        sourceName: meta?.linkName ?? null,
        sourceSummary: meta?.summary ?? "—",
      };
    });

    const rolePill =
      role === "init" ? (
        <Pill tone="violet">init container</Pill>
      ) : role === "ephemeral" ? (
        <Pill tone="lav">ephemeral</Pill>
      ) : (
        <Pill tone="neutral">app container</Pill>
      );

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

    if (info.running) {
      const startedAt = asString(info.running.startedAt);
      descItems.push({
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
      descItems.push({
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
      descItems.push({
        key: "terminated",
        label: "Terminated",
        children: <Mono>{formatTermination(info.terminated)}</Mono>,
      });
    } else {
      descItems.push({
        key: "started",
        label: "Started",
        children: <span className="dim">Waiting to start</span>,
      });
    }

    if (info.lastTerminated) {
      descItems.push({
        key: "lastTerminated",
        label: "Last Termination",
        children: (
          <span style={{ color: "var(--coral)" }} className="mono">
            {formatTermination(info.lastTerminated)}
          </span>
        ),
      });
    }

    return (
      <div
        key={`${role}:${name}`}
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
          {role !== "init" ? (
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

        {probes.length ? (
          <div>
            <div className="section-title" style={{ marginBottom: 8, fontSize: 11.5 }}>
              Probes
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                gap: 8,
              }}
            >
              {probes.map((probe) => (
                <div
                  key={probe.kind}
                  style={{
                    border: "1px solid var(--graphite)",
                    borderRadius: 6,
                    padding: "8px 10px",
                    background: "var(--void)",
                    fontSize: 12,
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      marginBottom: 4,
                      gap: 8,
                    }}
                  >
                    <span style={{ color: "var(--paper)", fontWeight: 510 }}>{probe.kind}</span>
                    <Pill tone={probe.statusTone}>{probe.statusLabel}</Pill>
                  </div>
                  <div
                    className="mono"
                    style={{ color: "var(--teal)", fontSize: 11.5, overflowWrap: "anywhere" }}
                  >
                    {probe.spec}
                  </div>
                  <div className="dim" style={{ fontSize: 11, marginTop: 2 }}>
                    {probe.timing}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {mounts.length ? (
          <div>
            <div className="section-title" style={{ marginBottom: 8, fontSize: 11.5 }}>
              Volume Mounts
            </div>
            <Table<MountRow>
              size="small"
              rowKey="key"
              pagination={false}
              dataSource={mounts}
              scroll={{ x: "max-content" }}
              columns={[
                {
                  title: "Volume",
                  dataIndex: "volume",
                  width: 180,
                  render: (v: string) => <Mono>{v}</Mono>,
                },
                {
                  title: "Mount Path",
                  dataIndex: "mountPath",
                  render: (v: string) => (
                    <span className="mono" style={{ color: "var(--paper)" }}>
                      {v}
                    </span>
                  ),
                },
                {
                  title: "SubPath",
                  dataIndex: "subPath",
                  width: 150,
                  render: (v: string) => (v ? <Mono>{v}</Mono> : <span className="dim">—</span>),
                },
                {
                  title: "Mode",
                  dataIndex: "mode",
                  width: 72,
                  render: (v: "ro" | "rw") => <Pill tone={v === "ro" ? "neutral" : "green"}>{v}</Pill>,
                },
                {
                  title: "Source",
                  key: "source",
                  render: (_, row) =>
                    row.sourceKind && row.sourceName ? (
                      <button
                        type="button"
                        className="row-link"
                        onClick={() => onNavigateObject(row.sourceKind!, detail.namespace, row.sourceName!)}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 6,
                          background: "none",
                          border: 0,
                          padding: 0,
                          font: "inherit",
                          cursor: "pointer",
                        }}
                      >
                        <KubeKindIcon kind={row.sourceKind} size={13} color={kindColor(row.sourceKind)} />
                        <span className="mono">
                          {row.sourceKind} / {row.sourceName}
                        </span>
                      </button>
                    ) : (
                      <span className="muted">{row.sourceSummary}</span>
                    ),
                },
              ]}
            />
          </div>
        ) : null}
      </div>
    );
  };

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
            {initSpecs.map((c) => renderContainerCard(c, initStatusMap.get(asString(c.name)), "init"))}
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
            {appSpecs.map((c) => renderContainerCard(c, appStatusMap.get(asString(c.name)), "app"))}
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
            {ephemeralSpecs.map((c) =>
              renderContainerCard(c, ephemeralStatusMap.get(asString(c.name)), "ephemeral"),
            )}
          </div>
        </Section>
      ) : null}
    </div>
  );
}

export default ContainersTab;
