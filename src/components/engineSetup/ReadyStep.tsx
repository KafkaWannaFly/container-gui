import type { InstallEngine } from "../../types/docker";
import { CheckOutlined } from "../icons";
import type { EngineMeta } from "./constants";

interface ReadyStepProps {
  engine: InstallEngine;
  meta: EngineMeta;
  unitName: string;
}

export default function ReadyStep({ engine, meta, unitName }: ReadyStepProps) {
  return (
    <div>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", padding: "8px 0 18px" }}>
        <span
          style={{
            width: 48,
            height: 48,
            borderRadius: 99,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 24,
            color: "var(--green)",
            background: "color-mix(in srgb, var(--green) 15%, transparent)",
            marginBottom: 12,
          }}
        >
          <CheckOutlined />
        </span>
        <div style={{ fontSize: 17, fontWeight: 600, color: "var(--bone)" }}>Engine ready</div>
        <span className="dim">{meta.readyLine}</span>
      </div>
      <div className="card subtle">
        <div className="mono dim" style={{ display: "flex", gap: 24, flexWrap: "wrap", fontSize: 12 }}>
          <span>
            {meta.unitLabel}: {unitName}
          </span>
          <span>WSL2</span>
          <span>{engine === "podman" ? "npipe:////./pipe/docker_engine" : "tcp://127.0.0.1:2375"}</span>
        </div>
      </div>
      <p className="dim" style={{ fontSize: 12 }}>
        Manage it later in Settings. The Docker CLI works against the same endpoint — no DOCKER_HOST needed.
      </p>
    </div>
  );
}
