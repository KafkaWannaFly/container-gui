import { Descriptions, type DescriptionsProps } from "antd";
import { Mono, Pill } from "../../../../components/ui";
import { KubeObjectLink as ObjectLink } from "../KubeObjectLink";
import { asArray, asRecord, asString, asStringRecord, type KubeDetailTabProps } from "../types";
import { formatJobPolicyBits, formatToleration } from "./format";

type OnNavigate = KubeDetailTabProps["onNavigateObject"];

function TemplateVolumesList({
  volumes,
  namespace,
  onNavigateObject,
}: {
  volumes: Record<string, unknown>[];
  namespace: string | null;
  onNavigateObject: OnNavigate;
}) {
  if (!volumes.length) {
    return <span className="dim">None</span>;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      {volumes.map((vol, idx) => {
        const vName = asString(vol.name) || `vol-${idx}`;
        if ("configMap" in vol && vol.configMap) {
          const cmName = asString(asRecord(vol.configMap).name);
          return (
            <span
              key={vName}
              style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}
            >
              <Mono>{vName}</Mono>
              <Pill tone="teal">ConfigMap</Pill>
              {cmName ? (
                <ObjectLink
                  kind="ConfigMap"
                  name={cmName}
                  onClick={() => onNavigateObject("ConfigMap", namespace, cmName)}
                />
              ) : null}
            </span>
          );
        }
        if ("secret" in vol && vol.secret) {
          const secName = asString(asRecord(vol.secret).secretName);
          return (
            <span
              key={vName}
              style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}
            >
              <Mono>{vName}</Mono>
              <Pill tone="coral">Secret</Pill>
              {secName ? (
                <ObjectLink
                  kind="Secret"
                  name={secName}
                  onClick={() => onNavigateObject("Secret", namespace, secName)}
                />
              ) : null}
            </span>
          );
        }
        if ("persistentVolumeClaim" in vol && vol.persistentVolumeClaim) {
          const claimName = asString(asRecord(vol.persistentVolumeClaim).claimName);
          return (
            <span
              key={vName}
              style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}
            >
              <Mono>{vName}</Mono>
              <Pill tone="amber">PVC</Pill>
              {claimName ? (
                <ObjectLink
                  kind="PVC"
                  name={claimName}
                  onClick={() => onNavigateObject("PVC", namespace, claimName)}
                />
              ) : null}
            </span>
          );
        }
        const other = Object.keys(vol).find((k) => k !== "name") ?? "volume";
        return (
          <span key={vName} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <Mono>{vName}</Mono>
            <Pill tone="neutral">{other}</Pill>
          </span>
        );
      })}
    </div>
  );
}

export function TemplateMetaDescriptions({
  podSpec,
  podMeta,
  jobSpec,
  kind,
  isCronJob,
  namespace,
  onNavigateObject,
}: {
  podSpec: Record<string, unknown>;
  podMeta: Record<string, unknown>;
  jobSpec: Record<string, unknown> | null;
  kind: string;
  isCronJob: boolean;
  namespace: string | null;
  onNavigateObject: OnNavigate;
}) {
  const saName = asString(podSpec.serviceAccountName) || asString(podSpec.serviceAccount);
  const restartPolicy = asString(podSpec.restartPolicy) || (isCronJob || kind === "Job" ? "Never" : "Always");
  const nodeSelector = asStringRecord(podSpec.nodeSelector);
  const tolerations = asArray(podSpec.tolerations).map(asRecord);
  const volumes = asArray(podSpec.volumes).map(asRecord);
  const pullSecrets = asArray(podSpec.imagePullSecrets)
    .map((s) => asString(asRecord(s).name))
    .filter(Boolean);
  const templateLabels = asStringRecord(podMeta.labels);

  const metaItems: DescriptionsProps["items"] = [
    {
      key: "sa",
      label: "ServiceAccount",
      children: saName ? (
        <ObjectLink
          kind="ServiceAccount"
          name={saName}
          onClick={() => onNavigateObject("ServiceAccount", namespace, saName)}
        />
      ) : (
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <ObjectLink
            kind="ServiceAccount"
            name="default"
            onClick={() => onNavigateObject("ServiceAccount", namespace, "default")}
          />
          <span className="dim" style={{ fontSize: 12 }}>
            (implicit)
          </span>
        </span>
      ),
    },
    {
      key: "restart",
      label: "Restart Policy",
      children: <Pill tone="neutral">{restartPolicy}</Pill>,
    },
  ];

  if (jobSpec) {
    const bits = formatJobPolicyBits(jobSpec);
    if (bits.length) {
      metaItems.push({
        key: "jobSpec",
        label: "Job Policy",
        children: <Mono>{bits.join(" · ")}</Mono>,
      });
    }
  }

  if (pullSecrets.length) {
    metaItems.push({
      key: "pullSecrets",
      label: "Image Pull Secrets",
      children: (
        <span style={{ display: "inline-flex", gap: 10, flexWrap: "wrap" }}>
          {pullSecrets.map((name) => (
            <ObjectLink
              key={name}
              kind="Secret"
              name={name}
              onClick={() => onNavigateObject("Secret", namespace, name)}
            />
          ))}
        </span>
      ),
    });
  }

  const nsEntries = Object.entries(nodeSelector);
  if (nsEntries.length) {
    metaItems.push({
      key: "nodeSelector",
      label: "Node Selector",
      children: (
        <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
          {nsEntries.map(([k, v]) => (
            <Pill key={k} tone="teal">
              <span className="mono">
                {k}={v}
              </span>
            </Pill>
          ))}
        </span>
      ),
    });
  }

  if (tolerations.length) {
    metaItems.push({
      key: "tolerations",
      label: "Tolerations",
      children: (
        <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
          {tolerations.map((tol, idx) => (
            <Mono key={idx}>{formatToleration(tol)}</Mono>
          ))}
        </div>
      ),
    });
  }

  const labelEntries = Object.entries(templateLabels);
  if (labelEntries.length) {
    metaItems.push({
      key: "labels",
      label: "Pod Labels",
      children: (
        <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
          {labelEntries.map(([k, v]) => (
            <Pill key={k} tone="neutral">
              <span className="mono">
                {k}={v}
              </span>
            </Pill>
          ))}
        </span>
      ),
    });
  }

  metaItems.push({
    key: "volumes",
    label: "Volumes",
    children: (
      <TemplateVolumesList volumes={volumes} namespace={namespace} onNavigateObject={onNavigateObject} />
    ),
  });

  return <Descriptions column={1} size="small" bordered items={metaItems} />;
}
