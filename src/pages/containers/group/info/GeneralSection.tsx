import { Button, Descriptions } from "antd";
import { PlayCircleOutlined, PoweroffOutlined } from "../../../../components/icons";
import { CopyButton, Mono, Pill } from "../../../../components/ui";
import { usePageCommands } from "../../../../hooks/usePageCommands";
import type { ComposeProject } from "../../../../types/docker";
import type { ServiceInfo } from "../model";

export function GeneralSection({
  config,
  services,
  activeProfiles,
  created,
  onToggleProfile,
}: {
  config: ComposeProject;
  services: ServiceInfo[];
  activeProfiles: string[];
  created: number | undefined;
  onToggleProfile: (name: string) => void;
}) {
  const profiles = services
    .flatMap((svc) => svc.profiles)
    .filter((profile, index, all) => all.indexOf(profile) === index);

  usePageCommands(
    profiles.map((profile) => {
      const enabled = activeProfiles.includes(profile);
      return {
        id: `group.profile.${profile}`,
        group: "Profiles",
        label: enabled ? `Disable profile ${profile}` : `Enable profile ${profile}`,
        keywords: `profile ${profile} enable disable compose`,
        icon: enabled ? <PoweroffOutlined /> : <PlayCircleOutlined />,
        badge: enabled ? "active" : "inactive",
        action: () => onToggleProfile(profile),
      };
    }),
  );

  const general = [
    {
      key: "project",
      label: "Project",
      children: (
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
          <Pill tone="teal">{config.config.name ?? config.project}</Pill>
          <span className="dim" style={{ fontSize: 12 }}>
            from <Mono>name:</Mono> in compose.yaml
          </span>
        </span>
      ),
    },
    {
      key: "workdir",
      label: "Working directory",
      children: (
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
          <span className="mono">{config.workdir}</span>
          <CopyButton text={config.workdir} what="Path" />
        </span>
      ),
    },
    {
      key: "files",
      label: "Compose files",
      children: (
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          {config.files
            .filter((file) => file.name !== ".env")
            .map((file, i) => (
              <span key={file.path} style={{ display: "inline-flex", gap: 6 }}>
                {i > 0 ? <span className="dim">+</span> : null}
                <span className="mono" style={{ color: "var(--mist)" }}>
                  {file.name}
                </span>
              </span>
            ))}
          <span className="dim" style={{ fontSize: 12 }}>
            merged in this order
          </span>
        </span>
      ),
    },
    {
      key: "env",
      label: "Env file",
      children: config.files.some((file) => file.name === ".env") ? (
        <span style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
          <Mono>.env</Mono>
          <span className="dim" style={{ fontSize: 12 }}>
            used for interpolation
          </span>
        </span>
      ) : (
        <span className="dim">—</span>
      ),
    },
    {
      key: "profiles",
      label: "Profiles",
      children: (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {services
            .flatMap((svc) => svc.profiles)
            .filter((profile, i, all) => all.indexOf(profile) === i)
            .map((profile) => (
              <span key={profile} style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                <Button
                  size="small"
                  type={activeProfiles.includes(profile) ? "primary" : "default"}
                  icon={activeProfiles.includes(profile) ? <PoweroffOutlined /> : <PlayCircleOutlined />}
                  onClick={() => onToggleProfile(profile)}
                >
                  {activeProfiles.includes(profile) ? `Disable ${profile}` : `Enable ${profile}`}
                </Button>
                <Mono>{profile}</Mono>
                <span className="dim" style={{ fontSize: 12 }}>
                  {services
                    .filter((svc) => svc.profiles.includes(profile))
                    .map((svc) => svc.name)
                    .join(", ")}
                </span>
              </span>
            ))}
          {services.some((svc) => svc.profiles.length) ? (
            <span className="dim" style={{ fontSize: 12 }}>
              Services without a profile always run.
            </span>
          ) : (
            <span className="dim">—</span>
          )}
        </div>
      ),
    },
    {
      key: "created",
      label: "Created",
      children: (
        <span>
          <Mono>{created ? new Date(created * 1000).toLocaleString() : "—"}</Mono>
        </span>
      ),
    },
    {
      key: "compose",
      label: "Compose",
      children: (
        <span style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
          <Mono>docker compose {config.composeVersion}</Mono>
          <span className="dim" style={{ fontSize: 12 }}>
            config hash <span className="mono">{config.configHash}</span>
          </span>
        </span>
      ),
    },
  ];

  return <Descriptions column={1} size="small" bordered items={general} />;
}
