import { useState } from "react";
import EngineSetupWizard from "../../components/EngineSetupWizard";
import { useEndpointSwitcher } from "../../hooks/useEndpointSwitcher";
import AboutSection from "./sections/AboutSection";
import AppearanceSection from "./sections/AppearanceSection";
import DockerConnectionSection from "./sections/DockerConnectionSection";
import KubernetesSection from "./sections/KubernetesSection";
import LogsSection from "./sections/LogsSection";
import SystemSection from "./sections/SystemSection";

export default function SettingsPage() {
  // Shared with the status bar drop-up: both follow the same stored pick.
  const switcher = useEndpointSwitcher();
  const [setupOpen, setSetupOpen] = useState(false);

  return (
    <div className="page">
      <EngineSetupWizard open={setupOpen} onClose={() => setSetupOpen(false)} />
      <DockerConnectionSection switcher={switcher} onOpenSetup={() => setSetupOpen(true)} />
      <KubernetesSection />
      <AppearanceSection />
      <LogsSection />
      <SystemSection />
      <AboutSection engineVersion={switcher.status.data?.engineVersion} />
    </div>
  );
}
