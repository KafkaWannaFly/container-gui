import { Pill } from "../../../../components/ui";
import type { ProbeInfo } from "./helpers";

export function ContainerProbes({ probes }: { probes: ProbeInfo[] }) {
  if (!probes.length) return null;
  return (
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
            <div className="mono" style={{ color: "var(--teal)", fontSize: 11.5, overflowWrap: "anywhere" }}>
              {probe.spec}
            </div>
            <div className="dim" style={{ fontSize: 11, marginTop: 2 }}>
              {probe.timing}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
