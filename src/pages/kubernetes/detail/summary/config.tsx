import { Mono, Pill } from "../../../../components/ui";
import { KubeObjectLink as ObjectRefLink } from "../KubeObjectLink";
import { asBool, asRecord, asString } from "../types";
import type { SummaryBuilder, SummaryContext } from "./types";

function buildConfigMapSummary({ detail, obj, onNavigate, push }: SummaryContext): void {
  const dataKeys = Object.keys(asRecord(obj.data));
  const binKeys = Object.keys(asRecord(obj.binaryData));
  const immutable = asBool(obj.immutable) === true;
  const consumers = detail.related.consumers;
  push(
    "keys",
    "Data Keys",
    `${dataKeys.length} text key${dataKeys.length === 1 ? "" : "s"}${binKeys.length ? ` + ${binKeys.length} binary key${binKeys.length === 1 ? "" : "s"}` : ""}`,
  );
  push("immutable", "Immutable", <Pill tone={immutable ? "violet" : "neutral"}>{String(immutable)}</Pill>);
  push(
    "consumers",
    "Consumers",
    consumers.length ? (
      <span style={{ display: "inline-flex", gap: 10, flexWrap: "wrap" }}>
        {consumers.slice(0, 6).map((c, idx) => (
          <ObjectRefLink
            key={`${c.kind}-${c.name}-${idx}`}
            kind={c.kind}
            namespace={c.namespace}
            name={c.name}
            label={`${c.kind}/${c.name}`}
            onNavigate={onNavigate}
          />
        ))}
        {consumers.length > 6 ? <span className="dim">+{consumers.length - 6} more</span> : null}
      </span>
    ) : (
      <span className="dim">Not referenced by any workload or Pod</span>
    ),
  );
}

function buildSecretSummary({ detail, obj, onNavigate, push }: SummaryContext): void {
  const secType = asString(obj.type, "Opaque");
  const immutable = asBool(obj.immutable) === true;
  const keys = [...Object.keys(asRecord(obj.data)), ...Object.keys(asRecord(obj.stringData))];
  const consumers = detail.related.consumers;
  push("type", "Secret Type", <Pill tone="coral">{secType}</Pill>);
  push("immutable", "Immutable", <Pill tone={immutable ? "violet" : "neutral"}>{String(immutable)}</Pill>);
  push("keys", "Keys", keys.length ? <Mono>{keys.join(", ")}</Mono> : <span className="dim">None</span>);
  push(
    "usedBy",
    "Used By",
    consumers.length ? (
      <span style={{ display: "inline-flex", gap: 10, flexWrap: "wrap" }}>
        {consumers.slice(0, 6).map((c, idx) => (
          <ObjectRefLink
            key={`${c.kind}-${c.name}-${idx}`}
            kind={c.kind}
            namespace={c.namespace}
            name={c.name}
            label={`${c.kind}/${c.name}`}
            onNavigate={onNavigate}
          />
        ))}
        {consumers.length > 6 ? <span className="dim">+{consumers.length - 6} more</span> : null}
      </span>
    ) : (
      <span className="dim">Not referenced</span>
    ),
  );
}

export const CONFIG_SUMMARY_BUILDERS: Record<string, SummaryBuilder> = {
  ConfigMap: buildConfigMapSummary,
  Secret: buildSecretSummary,
};
