import { Button } from "antd";
import type { InstallEngine } from "../../types/docker";
import { CloseOutlined, CloudDownloadOutlined, CodeSandboxOutlined } from "../icons";

interface WizardFooterProps {
  step: number;
  engine: InstallEngine;
  canContinue: boolean;
  dockerWithTarget: boolean;
  targetDistro: string | null;
  installing: boolean;
  error: string | null;
  onClose: () => void;
  onSetStep: (step: number) => void;
  onStop: () => void;
  onBeginInstall: () => void;
  onOpenContainers: () => void;
}

export default function WizardFooter({
  step,
  engine,
  canContinue,
  dockerWithTarget,
  targetDistro,
  installing,
  error,
  onClose,
  onSetStep,
  onStop,
  onBeginInstall,
  onOpenContainers,
}: WizardFooterProps) {
  if (step === 0) {
    return (
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <span className="dim" style={{ fontSize: 12 }}>
          Detection runs locally — nothing leaves your machine.
        </span>
        <span style={{ display: "inline-flex", gap: 8 }}>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="primary" disabled={!canContinue} onClick={() => onSetStep(1)}>
            Continue
          </Button>
        </span>
      </div>
    );
  }

  if (step === 1) {
    return (
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <span className="dim" style={{ fontSize: 12 }}>
          {engine === "podman"
            ? "Installs Podman CLI + a dedicated WSL machine. Your other distros are untouched."
            : dockerWithTarget
              ? `Installs the real Docker daemon into '${targetDistro}'. No GUI, no Docker Desktop license.`
              : "Installs a dedicated Alpine distro (auto-named, e.g. Alpine-3.22) with the real Docker daemon. No GUI, no license."}
        </span>
        <span style={{ display: "inline-flex", gap: 8 }}>
          <Button onClick={() => onSetStep(0)}>Back</Button>
          <Button type="primary" onClick={() => onSetStep(2)}>
            {engine === "podman" ? "Install Podman" : "Install Docker Engine"}
          </Button>
        </span>
      </div>
    );
  }

  if (step === 2) {
    return installing ? (
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <Button danger icon={<CloseOutlined />} onClick={onStop}>
          Cancel install
        </Button>
      </div>
    ) : (
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <Button onClick={() => onSetStep(1)}>Back</Button>
        <Button
          type="primary"
          icon={<CloudDownloadOutlined />}
          disabled={installing}
          onClick={onBeginInstall}
        >
          {error ? "Retry install" : "Begin install"}
        </Button>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
      <Button type="primary" icon={<CodeSandboxOutlined />} onClick={onOpenContainers}>
        Open Containers
      </Button>
    </div>
  );
}
