import { Descriptions, type DescriptionsProps } from "antd";
import { useMemo } from "react";
import { Section, useSections } from "../../../../components/Section";
import { Mono, Pill } from "../../../../components/ui";
import { KubeObjectLink as ObjectLink } from "../KubeObjectLink";
import type { KubeDetailTabProps } from "../types";
import { AccessModePills } from "./AccessModePills";
import { type ParsedPvSource, parsePvSource, reclaimTone } from "./helpers";

const PV_SECTIONS = ["pv-source", "pv-binding", "pv-affinity"] as const;

function buildBackendItems(parsed: ParsedPvSource): NonNullable<DescriptionsProps["items"]> {
  return [
    {
      key: "driver",
      label: "Backend Type",
      children: (
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <Pill tone="teal">{parsed.backend.typeLabel}</Pill>
          {parsed.provisioner ? <span className="mono dim">({parsed.provisioner})</span> : null}
        </span>
      ),
    },
    ...parsed.backend.fields.map((f) => ({
      key: f.key,
      label: f.label,
      children: f.mono ? <Mono>{f.value}</Mono> : f.value,
    })),
    {
      key: "mountOptions",
      label: "Mount Options",
      children:
        parsed.mountOptions.length > 0 ? (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {parsed.mountOptions.map((opt) => (
              <Pill key={opt} tone="neutral">
                <Mono>{opt}</Mono>
              </Pill>
            ))}
          </div>
        ) : (
          <span className="dim">None</span>
        ),
    },
  ];
}

function buildBindingItems(
  parsed: ParsedPvSource,
  onNavigateObject: KubeDetailTabProps["onNavigateObject"],
): NonNullable<DescriptionsProps["items"]> {
  return [
    {
      key: "claimRef",
      label: "Claim Ref (PVC)",
      children: parsed.claimName ? (
        <ObjectLink
          kind="PVC"
          namespace={parsed.claimNamespace || null}
          name={parsed.claimName}
          label={parsed.claimNamespace ? `${parsed.claimNamespace} / ${parsed.claimName}` : parsed.claimName}
          onNavigate={onNavigateObject}
        />
      ) : (
        <span className="dim">Unbound (no claimRef)</span>
      ),
    },
    {
      key: "storageClass",
      label: "StorageClass",
      children: parsed.storageClassName ? (
        <ObjectLink
          kind="StorageClass"
          namespace={null}
          name={parsed.storageClassName}
          onNavigate={onNavigateObject}
        />
      ) : (
        <span className="dim">None</span>
      ),
    },
    {
      key: "capacity",
      label: "Capacity",
      children: <Mono>{parsed.capacity || "—"}</Mono>,
    },
    {
      key: "accessModes",
      label: "Access Modes",
      children: <AccessModePills modes={parsed.accessModes} />,
    },
    {
      key: "volumeMode",
      label: "Volume Mode",
      children: <Mono>{parsed.volumeMode}</Mono>,
    },
    {
      key: "reclaim",
      label: "Reclaim Policy",
      children: parsed.reclaimPolicy ? (
        <Pill tone={reclaimTone(parsed.reclaimPolicy)}>{parsed.reclaimPolicy}</Pill>
      ) : (
        <span className="dim">—</span>
      ),
    },
  ];
}

export function PvSourceTab({ detail, onNavigateObject }: KubeDetailTabProps) {
  const { section } = useSections("k8s.pv.source", PV_SECTIONS);
  const parsed = useMemo(() => parsePvSource(detail.object), [detail.object]);

  const backendItems = buildBackendItems(parsed);
  const bindingItems = buildBindingItems(parsed, onNavigateObject);

  return (
    <div className="tab-stack">
      <Section id="pv-source" title="Storage Backend Source" {...section}>
        <Descriptions column={1} size="small" bordered items={backendItems} />
      </Section>

      <Section id="pv-binding" title="Claim & StorageClass" {...section}>
        <Descriptions column={1} size="small" bordered items={bindingItems} />
      </Section>

      <Section
        id="pv-affinity"
        title="Node Affinity"
        {...section}
        extra={
          <span className="dim note">
            {parsed.nodeAffinityTerms.length} term{parsed.nodeAffinityTerms.length === 1 ? "" : "s"}
          </span>
        }
      >
        {parsed.nodeAffinityTerms.length === 0 ? (
          <span className="dim">None — volume can be attached from any eligible node.</span>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {parsed.nodeAffinityTerms.map((term, ti) => (
              <div
                key={ti}
                className="card subtle"
                style={{ padding: 10, display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}
              >
                <span className="dim mono" style={{ fontSize: 11 }}>
                  TERM #{ti + 1}
                </span>
                {term.map((expr) => (
                  <Pill key={expr} tone="teal">
                    <Mono>{expr}</Mono>
                  </Pill>
                ))}
              </div>
            ))}
          </div>
        )}
      </Section>
    </div>
  );
}
