import { Select } from "antd";
import type { ReactNode } from "react";
import type { InstallEngine, WslDistro } from "../../types/docker";
import { Pill } from "../ui";

function EngineCard({
  selected,
  title,
  tags,
  desc,
  meta,
  onSelect,
  extra,
}: {
  selected: boolean;
  title: string;
  tags: ReactNode;
  desc: string;
  meta: string[];
  onSelect: () => void;
  /** Options shown inside the card once it is selected. */
  extra?: ReactNode;
}) {
  return (
    <label
      className="engine-card"
      style={{
        border: `1px solid ${selected ? "var(--lime)" : "var(--graphite)"}`,
        background: selected ? "color-mix(in srgb, var(--lime) 6%, var(--obsidian))" : "var(--obsidian)",
      }}
    >
      <input type="radio" name="engine-choice" checked={selected} onChange={onSelect} />
      <span className="engine-card-radio" aria-hidden="true">
        {selected ? <span className="engine-card-radio-dot" /> : null}
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span style={{ fontWeight: 600, color: "var(--bone)" }}>{title}</span>
          {tags}
        </span>
        <span className="dim" style={{ display: "block", fontSize: 12.5, margin: "5px 0 8px" }}>
          {desc}
        </span>
        <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {meta.map((m) => (
            <Pill key={m}>{m}</Pill>
          ))}
        </span>
        {selected && extra ? <div style={{ width: "100%" }}>{extra}</div> : null}
      </span>
    </label>
  );
}

function buildDistroOptions(localDistros: WslDistro[], popularDistros: string[]) {
  return [
    {
      label: "New distro",
      options: [
        {
          value: "new",
          label: (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <span>Alpine · latest stable</span>
              <Pill tone="green">Recommended</Pill>
              <span className="dim" style={{ fontSize: 12 }}>
                tiny import, named Alpine-3.xx
              </span>
            </span>
          ),
        },
        ...popularDistros.map((name) => ({
          value: `install:${name}`,
          label: (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <span>{name}</span>
              {name.endsWith(".04") ? <Pill tone="lav">LTS</Pill> : null}
            </span>
          ),
        })),
      ],
    },
    ...(localDistros.length
      ? [
          {
            label: "On this machine",
            options: localDistros.map((d) => ({
              value: `existing:${d.name}`,
              disabled: d.version < 2,
              label: (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                  <span>{d.name}</span>
                  <span className="dim" style={{ fontSize: 12 }}>
                    {d.state.toLowerCase()} · WSL{d.version}
                  </span>
                  {d.hasDocker ? <Pill tone="green">installed</Pill> : null}
                  {d.version < 2 ? <Pill tone="coral">WSL 1 · unsupported</Pill> : null}
                </span>
              ),
            })),
          },
        ]
      : []),
  ];
}

interface ChooseEngineStepProps {
  engine: InstallEngine;
  dockerTarget: string;
  localDistros: WslDistro[];
  popularDistros: string[];
  onSelectEngine: (next: InstallEngine) => void;
  onDockerTargetChange: (next: string) => void;
}

export default function ChooseEngineStep({
  engine,
  dockerTarget,
  localDistros,
  popularDistros,
  onSelectEngine,
  onDockerTargetChange,
}: ChooseEngineStepProps) {
  const distroOptions = buildDistroOptions(localDistros, popularDistros);

  return (
    <div>
      <p className="dim" style={{ marginTop: 0 }}>
        Pick the engine to install. Container GUI is your frontend — these options install only the backend.
        Podman is the easiest; Docker Engine gives you the real Docker daemon.
      </p>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <EngineCard
          selected={engine === "podman"}
          title="Podman"
          tags={
            <>
              <Pill tone="green">Recommended</Pill>
              <Pill tone="teal">Free · Apache-2.0</Pill>
            </>
          }
          desc="Open-source engine running in its own WSL2 machine. Rootless by default, Docker-compatible API on the standard named pipe."
          meta={["~250 MB download", "rootless", "no license limits"]}
          onSelect={() => onSelectEngine("podman")}
        />
        <EngineCard
          selected={engine === "dockerWsl"}
          title="Docker Engine (WSL)"
          tags={
            <>
              <Pill tone="teal">Backend-only</Pill>
              <Pill tone="green">Free · Apache-2.0</Pill>
            </>
          }
          desc="The real Docker daemon (moby) in a new or existing WSL distro, exposed on loopback. Full Docker API — no GUI, no Docker Desktop license."
          meta={["100% Docker API", "no GUI", "no license limits"]}
          onSelect={() => onSelectEngine("dockerWsl")}
          extra={
            <div style={{ marginTop: 10 }}>
              <div className="label">Install into</div>
              <Select
                style={{ width: "100%" }}
                value={dockerTarget}
                onChange={onDockerTargetChange}
                options={distroOptions}
              />
            </div>
          }
        />
      </div>
    </div>
  );
}
