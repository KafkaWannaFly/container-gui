import { useQuery } from "@tanstack/react-query";
import { App, Modal, Steps } from "antd";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { queryKeys } from "../lib/queryClient";
import { getEnvironmentReport } from "../services/tauriApi";
import type { InstallEngine } from "../types/docker";
import CheckSystemStep from "./engineSetup/CheckSystemStep";
import ChooseEngineStep from "./engineSetup/ChooseEngineStep";
import { ENGINE_META, filterWslDistros, parseDockerTarget, STEPS } from "./engineSetup/constants";
import InstallStep from "./engineSetup/InstallStep";
import ReadyStep from "./engineSetup/ReadyStep";
import { useInstall } from "./engineSetup/useInstall";
import WizardFooter from "./engineSetup/WizardFooter";

interface Props {
  open: boolean;
  onClose: () => void;
}

export default function EngineSetupWizard({ open, onClose }: Props) {
  // Mount on open only: every fresh open starts from the system check with
  // clean state, and closing unmounts (useUnmount cancels a running install).
  return open ? <Wizard onClose={onClose} /> : null;
}

function Wizard({ onClose }: { onClose: () => void }) {
  const { modal } = App.useApp();
  const navigate = useNavigate();

  const [step, setStep] = useState(0);
  const [engine, setEngine] = useState<InstallEngine>("podman");
  const [dockerTarget, setDockerTarget] = useState("new");
  const [config, setConfig] = useState({
    unitName: ENGINE_META.podman.defaultUnit,
    rootless: true,
    cpus: 2,
    memoryMib: 2048,
    diskGib: 100,
  });
  const patchConfig = (patch: Partial<typeof config>) => setConfig((prev) => ({ ...prev, ...patch }));

  const install = useInstall();
  const { targetKind, targetDistro } = parseDockerTarget(dockerTarget);

  const env = useQuery({
    queryKey: queryKeys.environment(),
    queryFn: getEnvironmentReport,
    staleTime: 0,
  });

  const handleClose = () => {
    install.stop();
    onClose();
  };

  // Closing mid-install cancels it, so ask first.
  const requestClose = () => {
    if (!install.installing) {
      handleClose();
      return;
    }
    modal.confirm({
      title: "Cancel the install?",
      content: "Closing stops the install that is in progress.",
      okText: "Stop install",
      okButtonProps: { danger: true },
      cancelText: "Keep installing",
      onOk: handleClose,
    });
  };

  const selectEngine = (next: InstallEngine) => {
    setEngine(next);
    patchConfig({ unitName: ENGINE_META[next].defaultUnit });
    install.setError(null);
  };

  const handleBeginInstall = () => {
    install.beginInstall({
      engine,
      ...config,
      targetKind,
      targetDistro,
      onUnitNameResolved: (unitName) => patchConfig({ unitName }),
      onComplete: (resolvedUnitName) => {
        if (resolvedUnitName) patchConfig({ unitName: resolvedUnitName });
        setStep(3);
      },
    });
  };

  const report = env.data;
  const virtOk = report?.virtualization !== false;
  const wslOk = report?.wsl.installed === true;
  const { localDistros, popularDistros } = filterWslDistros(report);
  const dockerWithTarget = engine === "dockerWsl" && targetDistro !== null;
  const meta = ENGINE_META[engine];

  const stepBody =
    step === 0 ? (
      <CheckSystemStep
        report={report}
        isLoading={env.isLoading}
        error={env.error}
        virtOk={virtOk}
        wslOk={wslOk}
        onRefetch={() => void env.refetch()}
      />
    ) : step === 1 ? (
      <ChooseEngineStep
        engine={engine}
        dockerTarget={dockerTarget}
        localDistros={localDistros}
        popularDistros={popularDistros}
        onSelectEngine={selectEngine}
        onDockerTargetChange={setDockerTarget}
      />
    ) : step === 2 ? (
      <InstallStep
        engine={engine}
        meta={meta}
        install={install}
        {...config}
        targetKind={targetKind}
        targetDistro={targetDistro}
        dockerWithTarget={dockerWithTarget}
        localDistros={localDistros}
        onUnitNameChange={(unitName) => patchConfig({ unitName })}
        onRootlessChange={(rootless) => patchConfig({ rootless })}
        onCpusChange={(cpus) => patchConfig({ cpus })}
        onMemoryMibChange={(memoryMib) => patchConfig({ memoryMib })}
        onDiskGibChange={(diskGib) => patchConfig({ diskGib })}
      />
    ) : (
      <ReadyStep engine={engine} meta={meta} unitName={config.unitName} />
    );

  return (
    <Modal
      open
      onCancel={requestClose}
      title="Set up container engine"
      width={680}
      footer={
        <WizardFooter
          step={step}
          engine={engine}
          canContinue={virtOk && wslOk}
          dockerWithTarget={dockerWithTarget}
          targetDistro={targetDistro}
          installing={install.installing}
          error={install.error}
          onClose={handleClose}
          onSetStep={setStep}
          onStop={install.stop}
          onBeginInstall={handleBeginInstall}
          onOpenContainers={() => {
            handleClose();
            void navigate("/containers");
          }}
        />
      }
      mask={{ closable: false }}
      keyboard={!install.installing}
      destroyOnHidden
    >
      <Steps
        current={step}
        size="small"
        style={{ marginBottom: 20 }}
        items={STEPS.map((title) => ({ title }))}
      />
      {stepBody}
    </Modal>
  );
}
