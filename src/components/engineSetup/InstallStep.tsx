import { Alert, Input, InputNumber, Progress, Segmented, Spin } from "antd";
import type { RefObject } from "react";
import type { InstallEngine, WslDistro } from "../../types/docker";
import { CheckOutlined } from "../icons";
import { Pill } from "../ui";
import { type DockerTargetKind, type EngineMeta, overallInstallPercent } from "./constants";
import type { InstallDownload, InstallLine } from "./useInstall";

function InstallProgress({
  phases,
  phaseIndex,
  phaseTotal,
  lines,
  download,
  consoleRef,
}: {
  phases: string[];
  phaseIndex: number;
  phaseTotal: number;
  lines: InstallLine[];
  download: InstallDownload | null;
  consoleRef: RefObject<HTMLDivElement | null>;
}) {
  const overall = overallInstallPercent(phaseIndex, phaseTotal);
  return (
    <div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 14 }}>
        {phases.map((name, index) => {
          const done = index < phaseIndex;
          const active = index === phaseIndex;
          return (
            <div key={name} style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span
                style={{
                  width: 18,
                  height: 18,
                  flex: "0 0 auto",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 11,
                  borderRadius: 99,
                  color: done ? "var(--green)" : active ? "var(--lime)" : "var(--ash)",
                  // The active step shows the bare spinner; no circle ring.
                  border: active ? "none" : `1px solid ${done ? "var(--green)" : "var(--graphite)"}`,
                }}
              >
                {done ? <CheckOutlined /> : active ? <Spin size="small" /> : index + 1}
              </span>
              <span style={{ color: done || active ? "var(--bone)" : "var(--ash)", fontSize: 13 }}>
                {name}
              </span>
            </div>
          );
        })}
      </div>
      <Progress percent={overall} size="small" status="active" showInfo={false} />
      {download ? (
        <div className="dim mono" style={{ fontSize: 11.5, margin: "6px 0" }}>
          Downloading… {(download.bytes / 1_000_000).toFixed(1)}
          {download.totalBytes ? ` / ${(download.totalBytes / 1_000_000).toFixed(1)} MB` : " MB"}
        </div>
      ) : null}
      <div
        ref={consoleRef}
        className="mono"
        style={{
          marginTop: 10,
          height: 220,
          overflow: "auto",
          background: "var(--void)",
          border: "1px solid var(--graphite)",
          borderRadius: 8,
          padding: 10,
          fontSize: 11.5,
          lineHeight: 1.6,
        }}
      >
        {lines.length === 0 ? (
          <span className="dim">Output appears here once the install starts.</span>
        ) : (
          lines.map((line, index) => (
            <div key={index} style={{ color: line.stream === "stderr" ? "var(--amber)" : "var(--mist)" }}>
              {line.text}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

interface InstallStepProps {
  engine: InstallEngine;
  meta: EngineMeta;
  install: {
    installing: boolean;
    error: string | null;
    phaseIndex: number;
    phaseTotal: number;
    lines: InstallLine[];
    download: InstallDownload | null;
    consoleRef: RefObject<HTMLDivElement | null>;
  };
  unitName: string;
  targetKind: DockerTargetKind;
  targetDistro: string | null;
  dockerWithTarget: boolean;
  localDistros: WslDistro[];
  rootless: boolean;
  cpus: number;
  memoryMib: number;
  diskGib: number;
  onUnitNameChange: (value: string) => void;
  onRootlessChange: (value: boolean) => void;
  onCpusChange: (value: number) => void;
  onMemoryMibChange: (value: number) => void;
  onDiskGibChange: (value: number) => void;
}

export default function InstallStep({
  engine,
  meta,
  install,
  unitName,
  targetKind,
  targetDistro,
  dockerWithTarget,
  localDistros,
  rootless,
  cpus,
  memoryMib,
  diskGib,
  onUnitNameChange,
  onRootlessChange,
  onCpusChange,
  onMemoryMibChange,
  onDiskGibChange,
}: InstallStepProps) {
  if (install.installing) {
    return (
      <InstallProgress
        phases={meta.phases}
        phaseIndex={install.phaseIndex}
        phaseTotal={install.phaseTotal}
        lines={install.lines}
        download={install.download}
        consoleRef={install.consoleRef}
      />
    );
  }

  return (
    <div>
      {install.error ? (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: 14 }}
          title="Install failed"
          description={install.error}
        />
      ) : null}
      <p className="dim" style={{ marginTop: 0 }}>
        Configure the {engine === "podman" ? "machine" : "distribution"}, then install. Everything runs
        locally.
      </p>
      <div style={{ display: "flex", gap: 16, flexWrap: "wrap", marginBottom: 14 }}>
        <div style={{ flex: 1, minWidth: 220 }}>
          <div className="label">
            {engine === "dockerWsl" ? "Target distribution" : `${meta.unitLabel} name`}
          </div>
          {engine === "dockerWsl" ? (
            <div
              className="mono"
              style={{
                border: "1px solid var(--graphite)",
                borderRadius: 6,
                background: "var(--void)",
                padding: "4px 11px",
                lineHeight: "22px",
                color: "var(--mist)",
                display: "flex",
                alignItems: "center",
                gap: 8,
                flexWrap: "wrap",
              }}
            >
              {targetDistro ?? "Alpine · latest stable"}
              {targetKind === "new" ? <Pill tone="green">auto-named Alpine-3.xx</Pill> : null}
              {targetKind === "install" ? <Pill tone="teal">registered via wsl --install</Pill> : null}
              {localDistros.some((d) => d.name === targetDistro && d.hasDocker) ? (
                <Pill tone="green">Docker already installed</Pill>
              ) : null}
            </div>
          ) : (
            <Input className="mono" value={unitName} onChange={(e) => onUnitNameChange(e.target.value)} />
          )}
        </div>
        <div>
          <div className="label">Mode</div>
          {engine === "podman" ? (
            <Segmented
              value={rootless ? "rootless" : "rootful"}
              onChange={(value) => onRootlessChange(value === "rootless")}
              options={[
                { label: "Rootless", value: "rootless" },
                { label: "Rootful", value: "rootful" },
              ]}
            />
          ) : (
            <Pill tone="teal">root in WSL · isolated</Pill>
          )}
        </div>
      </div>
      {engine === "podman" ? (
        <div style={{ display: "flex", gap: 16, flexWrap: "wrap", marginBottom: 14 }}>
          <div>
            <div className="label">CPUs</div>
            <InputNumber min={1} max={16} value={cpus} onChange={(v) => onCpusChange(v ?? 2)} />
          </div>
          <div>
            <div className="label">Memory (MiB)</div>
            <InputNumber
              min={512}
              step={512}
              value={memoryMib}
              onChange={(v) => onMemoryMibChange(v ?? 2048)}
            />
          </div>
          <div>
            <div className="label">Disk (GiB)</div>
            <InputNumber min={10} value={diskGib} onChange={(v) => onDiskGibChange(v ?? 100)} />
          </div>
        </div>
      ) : null}
      <div className="card subtle">
        <div className="label">What will happen</div>
        <span className="dim" style={{ fontSize: 12 }}>
          {dockerWithTarget
            ? `${targetKind === "install" ? `Register '${targetDistro}' with wsl --install, then install` : "Install"} the Docker daemon into '${targetDistro}' using its own package manager (apt on Ubuntu/Debian, apk on Alpine), expose it on loopback, and start it with the distro. Existing files and packages stay untouched.`
            : meta.happen}
        </span>
      </div>
      <p className="dim" style={{ fontSize: 12, marginBottom: 0 }}>
        {engine === "podman"
          ? rootless
            ? "Rootless: containers run as your user — safer default."
            : "Rootful: needed for ports below 1024 and some bind mounts."
          : dockerWithTarget
            ? `The daemon runs as root inside '${targetDistro}'; the API binds loopback only, so nothing is reachable from your network.`
            : "The daemon runs as root inside the dedicated Alpine distro; the Windows host stays clean."}
      </p>
    </div>
  );
}
