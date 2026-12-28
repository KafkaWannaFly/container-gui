import { Alert, Descriptions, type DescriptionsProps } from "antd";
import { useMemo } from "react";
import { Section, useSections } from "../../../../components/Section";
import { Mono, Pill } from "../../../../components/ui";
import { KubeObjectLink as ObjectLink } from "../KubeObjectLink";
import type { KubeDetailTabProps } from "../types";
import { AccessModePills } from "./AccessModePills";
import { type ParsedPvcBinding, parsePvcBinding, phaseTone, reclaimTone } from "./helpers";

const PVC_SECTIONS = ["pvc-binding", "pvc-backend", "pvc-diag"] as const;

type SectionProps = ReturnType<typeof useSections>["section"];

function UnboundPvcDiagnostics({
  parsed,
  section,
  onNavigateObject,
}: {
  parsed: ParsedPvcBinding;
  section: SectionProps;
  onNavigateObject: KubeDetailTabProps["onNavigateObject"];
}) {
  const diagItems: DescriptionsProps["items"] = [
    {
      key: "phase",
      label: "Phase",
      children: <Pill tone={phaseTone(parsed.phase)}>{parsed.phase}</Pill>,
    },
    {
      key: "requested",
      label: "Requested Storage",
      children: <Mono>{parsed.requested || "—"}</Mono>,
    },
    {
      key: "sc",
      label: "Requested StorageClass",
      children: parsed.storageClassName ? (
        <ObjectLink
          kind="StorageClass"
          namespace={null}
          name={parsed.storageClassName}
          onNavigate={onNavigateObject}
        />
      ) : (
        <span className="dim">Cluster default StorageClass</span>
      ),
    },
    {
      key: "modes",
      label: "Access Modes",
      children: <AccessModePills modes={parsed.accessModes} />,
    },
    {
      key: "mode",
      label: "Volume Mode",
      children: <Mono>{parsed.volumeMode}</Mono>,
    },
    ...(parsed.latestWarning
      ? [
          {
            key: "warning",
            label: "Latest Warning Event",
            children: (
              <span className="mono" style={{ color: "var(--amber)" }}>
                {parsed.latestWarning.reason}: {parsed.latestWarning.message}
              </span>
            ),
          },
        ]
      : []),
  ];

  return (
    <div className="tab-stack">
      <Alert
        type={parsed.phase === "Lost" ? "error" : "warning"}
        showIcon
        title={`PersistentVolumeClaim is ${parsed.phase} (Unbound)`}
        description={
          parsed.latestWarning
            ? `${parsed.latestWarning.reason}: ${parsed.latestWarning.message}`
            : "This claim is not currently bound to a PersistentVolume. Verify the requested StorageClass exists and has available capacity."
        }
      />
      <Section id="pvc-diag" title="Binding Diagnostics" {...section}>
        <Descriptions column={1} size="small" bordered items={diagItems} />
      </Section>
    </div>
  );
}

function BoundPvcDetails({
  parsed,
  section,
  onNavigateObject,
}: {
  parsed: ParsedPvcBinding;
  section: SectionProps;
  onNavigateObject: KubeDetailTabProps["onNavigateObject"];
}) {
  const bindingItems: DescriptionsProps["items"] = [
    {
      key: "status",
      label: "Status",
      children: <Pill tone="green">Bound</Pill>,
    },
    {
      key: "pv",
      label: "PersistentVolume",
      children: (
        <ObjectLink kind="PV" namespace={null} name={parsed.volumeName} onNavigate={onNavigateObject} />
      ),
    },
    {
      key: "sc",
      label: "StorageClass",
      children: parsed.storageClassName ? (
        <ObjectLink
          kind="StorageClass"
          namespace={null}
          name={parsed.storageClassName}
          onNavigate={onNavigateObject}
        />
      ) : (
        <span className="dim">None (static binding)</span>
      ),
    },
    {
      key: "capacity",
      label: "Capacity (Allocated / Requested)",
      children: (
        <Mono>
          {parsed.allocated || parsed.requested || "—"} / {parsed.requested || "—"}
        </Mono>
      ),
    },
    {
      key: "modes",
      label: "Access Modes",
      children: <AccessModePills modes={parsed.accessModes} />,
    },
    {
      key: "volumeMode",
      label: "Volume Mode",
      children: <Mono>{parsed.volumeMode}</Mono>,
    },
    ...(parsed.reclaimPolicy
      ? [
          {
            key: "reclaim",
            label: "Reclaim Policy",
            children: <Pill tone={reclaimTone(parsed.reclaimPolicy)}>{parsed.reclaimPolicy}</Pill>,
          },
        ]
      : []),
    ...(parsed.provisioner
      ? [
          {
            key: "provisioner",
            label: "Provisioner",
            children: <Mono>{parsed.provisioner}</Mono>,
          },
        ]
      : []),
    ...(parsed.backend && parsed.backend.typeLabel !== "Unknown"
      ? [
          {
            key: "backend",
            label: "Backend Source",
            children: (
              <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <Pill tone="teal">{parsed.backend.typeLabel}</Pill>
                {parsed.backend.summary ? <Mono>{parsed.backend.summary}</Mono> : null}
              </span>
            ),
          },
        ]
      : []),
  ];

  return (
    <div className="tab-stack">
      <Section id="pvc-binding" title="Bound PersistentVolume Details" {...section}>
        <Descriptions column={1} size="small" bordered items={bindingItems} />
      </Section>

      {parsed.backend && parsed.backend.fields.length > 0 ? (
        <Section
          id="pvc-backend"
          title="Backing Storage Source"
          {...section}
          extra={<Pill tone="teal">{parsed.backend.typeLabel}</Pill>}
        >
          <Descriptions
            column={1}
            size="small"
            bordered
            items={parsed.backend.fields.map((f) => ({
              key: f.key,
              label: f.label,
              children: f.mono ? <Mono>{f.value}</Mono> : f.value,
            }))}
          />
        </Section>
      ) : null}
    </div>
  );
}

export function PvcBindingTab({ detail, onNavigateObject }: KubeDetailTabProps) {
  const { section } = useSections("k8s.pvc.binding", PVC_SECTIONS);

  const parsed = useMemo(
    () => parsePvcBinding(detail.object, detail.related.boundPv, detail.events),
    [detail.object, detail.related.boundPv, detail.events],
  );

  const isBound = parsed.phase === "Bound" && Boolean(parsed.volumeName);

  if (!isBound) {
    return <UnboundPvcDiagnostics parsed={parsed} section={section} onNavigateObject={onNavigateObject} />;
  }

  return <BoundPvcDetails parsed={parsed} section={section} onNavigateObject={onNavigateObject} />;
}
