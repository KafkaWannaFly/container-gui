import { Alert, Button, Spin } from "antd";
import type { EnvironmentReport } from "../../types/docker";
import { ReloadOutlined } from "../icons";
import { Mono } from "../ui";

type CheckTone = "ok" | "warn" | "err" | "info";

function CheckRow({ tone, title, detail }: { tone: CheckTone; title: string; detail: string }) {
  const color =
    tone === "ok"
      ? "var(--green)"
      : tone === "warn"
        ? "var(--amber)"
        : tone === "err"
          ? "var(--coral)"
          : "var(--fog)";
  const mark = tone === "ok" ? "✓" : tone === "warn" ? "!" : tone === "err" ? "✕" : "·";
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "7px 0" }}>
      <span
        style={{
          width: 22,
          height: 22,
          flex: "0 0 auto",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          borderRadius: 6,
          fontSize: 12,
          color,
          background: `color-mix(in srgb, ${color} 14%, transparent)`,
        }}
      >
        {mark}
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "block", color: "var(--bone)", fontWeight: 500 }}>{title}</span>
        <span className="mono dim" style={{ display: "block", fontSize: 11.5 }}>
          {detail}
        </span>
      </span>
    </div>
  );
}

function CheckList({ report }: { report: EnvironmentReport | undefined }) {
  if (!report) return null;
  const virt = report.virtualization;
  const distros = report.wsl.distros;
  return (
    <div>
      <CheckRow
        tone={virt === false ? "err" : virt === true ? "ok" : "info"}
        title="Hardware virtualization"
        detail={
          virt === true ? "enabled in firmware" : virt === false ? "disabled — required for WSL2" : "unknown"
        }
      />
      <CheckRow
        tone={report.wsl.installed ? "ok" : "err"}
        title="WSL2"
        detail={
          report.wsl.installed
            ? `installed${report.wsl.defaultVersion ? ` · default version ${report.wsl.defaultVersion}` : ""}`
            : "not installed"
        }
      />
      <CheckRow
        tone="info"
        title="Existing distributions"
        detail={
          distros.length
            ? distros.map((d) => (d.hasDocker ? `${d.name} (docker installed)` : d.name)).join(", ")
            : "none"
        }
      />
      <CheckRow
        tone={report.dockerVersion ? "ok" : "info"}
        title="Docker engine"
        detail={report.dockerVersion ?? "not detected"}
      />
      <CheckRow
        tone={report.podmanVersion ? "ok" : "info"}
        title="Podman"
        detail={
          report.podmanVersion
            ? `${report.podmanVersion}${report.podmanMachines.length ? ` · ${report.podmanMachines.length} machine(s)` : ""}`
            : "not detected"
        }
      />
      {report.winget ? null : (
        <CheckRow tone="warn" title="winget" detail="not detected — Podman install may need a manual CLI" />
      )}
    </div>
  );
}

interface CheckSystemStepProps {
  report: EnvironmentReport | undefined;
  isLoading: boolean;
  error: Error | null;
  virtOk: boolean;
  wslOk: boolean;
  onRefetch: () => void;
}

export default function CheckSystemStep({
  report,
  isLoading,
  error,
  virtOk,
  wslOk,
  onRefetch,
}: CheckSystemStepProps) {
  return (
    <div>
      <p className="dim" style={{ marginTop: 0 }}>
        Checking what this machine already has. Nothing is installed yet.
      </p>
      {isLoading ? (
        <div style={{ display: "flex", justifyContent: "center", padding: 32 }}>
          <Spin />
        </div>
      ) : (
        <CheckList report={report} />
      )}
      {error ? (
        <Alert type="info" showIcon title={error.message} />
      ) : report && !virtOk ? (
        <Alert
          type="error"
          showIcon
          style={{ marginTop: 12 }}
          title="Virtualization is disabled"
          description="WSL2 requires hardware virtualization. Enable Intel VT-x or AMD SVM in your firmware (BIOS/UEFI), restart, then re-check. On managed devices, contact your IT administrator."
          action={
            <Button size="small" icon={<ReloadOutlined />} onClick={onRefetch}>
              Re-check
            </Button>
          }
        />
      ) : report && !wslOk ? (
        <Alert
          type="warning"
          showIcon
          style={{ marginTop: 12 }}
          title="WSL2 is required"
          description={
            <span>
              The engine runs inside a lightweight WSL2 Linux environment. Install it from an elevated
              terminal with <Mono>wsl --install --no-launch</Mono>, restart Windows, then re-check. Your files
              and apps are not affected.
            </span>
          }
          action={
            <Button size="small" icon={<ReloadOutlined />} onClick={onRefetch}>
              Re-check
            </Button>
          }
        />
      ) : null}
    </div>
  );
}
