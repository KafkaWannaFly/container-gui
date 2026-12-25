import { Alert } from "antd";
import { useMemo } from "react";
import { Section, useSections } from "../../../components/Section";
import { Mono, Pill } from "../../../components/ui";
import { asArray, asNumber, asRecord, asString, asStringRecord, type KubeDetailTabProps } from "./types";

/* ------------------------------------------------------------------ *
 * NetworkPolicyRulesTab
 * ------------------------------------------------------------------ */

interface SelectorSummary {
  isEmpty: boolean;
  terms: string[];
}

function summarizeLabelSelector(raw: unknown): SelectorSummary {
  const rec = asRecord(raw);
  const terms: string[] = [];
  for (const [k, v] of Object.entries(asStringRecord(rec.matchLabels))) {
    terms.push(`${k}=${v}`);
  }
  for (const exprRaw of asArray(rec.matchExpressions)) {
    const expr = asRecord(exprRaw);
    const key = asString(expr.key);
    const op = asString(expr.operator);
    const vals = asArray(expr.values)
      .map((v) => asString(v))
      .filter(Boolean);
    if (key && op) {
      terms.push(vals.length > 0 ? `${key} ${op} [${vals.join(", ")}]` : `${key} ${op}`);
    }
  }
  return { isEmpty: terms.length === 0, terms };
}

interface ParsedPeerPart {
  kind: "Pod Selector" | "Namespace Selector" | "IP Block";
  tone: string;
  expr: string;
  except?: string[];
}

interface ParsedNpRule {
  key: string;
  peers: ParsedPeerPart[][];
  ports: string[];
}

function parseNpRules(rawRules: unknown[], direction: "Ingress" | "Egress"): ParsedNpRule[] {
  const peerField = direction === "Ingress" ? "from" : "to";
  return rawRules.map((rawRule, ri) => {
    const rule = asRecord(rawRule);
    const peers: ParsedPeerPart[][] = asArray(rule[peerField]).map((rawPeer) => {
      const peer = asRecord(rawPeer);
      const parts: ParsedPeerPart[] = [];
      if (peer.namespaceSelector !== undefined) {
        const nsSel = summarizeLabelSelector(peer.namespaceSelector);
        parts.push({
          kind: "Namespace Selector",
          tone: "violet",
          expr: nsSel.isEmpty ? "{} (All Namespaces)" : nsSel.terms.join(" · "),
        });
      }
      if (peer.podSelector !== undefined) {
        const podSel = summarizeLabelSelector(peer.podSelector);
        parts.push({
          kind: "Pod Selector",
          tone: "teal",
          expr: podSel.isEmpty
            ? peer.namespaceSelector !== undefined
              ? "{} (All Pods in matched namespaces)"
              : "{} (All Pods in same namespace)"
            : podSel.terms.join(" · "),
        });
      }
      if (peer.ipBlock !== undefined) {
        const block = asRecord(peer.ipBlock);
        const cidr = asString(block.cidr, "0.0.0.0/0");
        const except = asArray(block.except)
          .map((e) => asString(e))
          .filter(Boolean);
        parts.push({
          kind: "IP Block",
          tone: "lav",
          expr: cidr,
          except: except.length > 0 ? except : undefined,
        });
      }
      return parts;
    });

    const ports = asArray(rule.ports).map((rawPort) => {
      const p = asRecord(rawPort);
      const proto = asString(p.protocol, "TCP");
      const port = p.port != null ? asString(p.port) : "All";
      const endPort = asNumber(p.endPort);
      const range = endPort != null && port !== "All" ? `${port}-${endPort}` : port;
      return `${range}/${proto}`;
    });

    return { key: `${direction}-${ri}`, peers, ports };
  });
}

const NP_SECTIONS = ["np-ingress", "np-egress"] as const;

export function NetworkPolicyRulesTab({ detail }: KubeDetailTabProps) {
  const { section } = useSections("k8s.netpol.rules", NP_SECTIONS);

  const { podSelector, ingressEnabled, egressEnabled, ingressRules, egressRules } = useMemo(() => {
    const spec = asRecord(detail.object.spec);
    const rawTypes = asArray(spec.policyTypes)
      .map((t) => asString(t))
      .filter(Boolean);
    const types =
      rawTypes.length > 0 ? rawTypes : ["Ingress", ...(spec.egress !== undefined ? ["Egress"] : [])];

    return {
      podSelector: summarizeLabelSelector(spec.podSelector),
      ingressEnabled: types.includes("Ingress"),
      egressEnabled: types.includes("Egress"),
      ingressRules: parseNpRules(asArray(spec.ingress), "Ingress"),
      egressRules: parseNpRules(asArray(spec.egress), "Egress"),
    };
  }, [detail.object.spec]);

  const denyAllDirections = [
    ...(ingressEnabled && ingressRules.length === 0 ? ["Ingress"] : []),
    ...(egressEnabled && egressRules.length === 0 ? ["Egress"] : []),
  ];

  const renderDirectionSection = (
    id: (typeof NP_SECTIONS)[number],
    dir: "Ingress" | "Egress",
    enabled: boolean,
    rules: ParsedNpRule[],
  ) => {
    if (!enabled) {
      return (
        <Section id={id} title={`${dir} Rules`} {...section} extra={<Pill tone="neutral">Unrestricted</Pill>}>
          <span className="dim">
            Not listed in <Mono>spec.policyTypes</Mono> — {dir.toLowerCase()} traffic is not restricted by
            this NetworkPolicy.
          </span>
        </Section>
      );
    }

    if (rules.length === 0) {
      return (
        <Section id={id} title={`${dir} Rules`} {...section} extra={<Pill tone="coral">Deny All</Pill>}>
          <Alert
            type="error"
            showIcon
            title={`Implicit Deny All ${dir}`}
            description={
              <span>
                <Mono>policyTypes</Mono> includes <Mono>{dir}</Mono> and no allow rules are declared — all{" "}
                {dir.toLowerCase()} traffic for matched Pods is dropped unless explicitly allowed by another
                NetworkPolicy.
              </span>
            }
          />
        </Section>
      );
    }

    return (
      <Section
        id={id}
        title={`${dir} Allow Rules`}
        {...section}
        extra={
          <span className="dim note">
            {rules.length} allow rule{rules.length === 1 ? "" : "s"}
          </span>
        }
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {rules.map((rule, idx) => (
            <div
              key={rule.key}
              style={{
                border: "1px solid var(--graphite)",
                borderRadius: 8,
                background: "var(--void)",
                padding: 12,
                display: "grid",
                gridTemplateColumns: "minmax(0, 1fr) auto minmax(160px, 240px)",
                gap: 12,
                alignItems: "center",
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div className="dim" style={{ fontSize: 11, marginBottom: 6 }}>
                  RULE #{idx + 1} · {dir === "Ingress" ? "ALLOW FROM" : "ALLOW TO"}
                </div>
                {rule.peers.length === 0 ? (
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <Pill tone="teal">Any Peer</Pill>
                    <span className="mono muted">
                      {dir === "Ingress" ? "All sources (unrestricted peers)" : "All destinations"}
                    </span>
                  </div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {rule.peers.map((peerParts, pi) => (
                      <div
                        key={pi}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          flexWrap: "wrap",
                        }}
                      >
                        {peerParts.length === 0 ? (
                          <Pill tone="teal">Any Peer</Pill>
                        ) : (
                          peerParts.map((part, partIdx) => (
                            <span
                              key={partIdx}
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 6,
                                flexWrap: "wrap",
                              }}
                            >
                              {partIdx > 0 ? (
                                <span className="dim mono" style={{ fontSize: 11 }}>
                                  AND
                                </span>
                              ) : null}
                              <Pill tone={part.tone}>{part.kind}</Pill>
                              <Mono>{part.expr}</Mono>
                              {part.except?.length ? (
                                <span
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: 4,
                                    flexWrap: "wrap",
                                  }}
                                >
                                  <span className="dim" style={{ fontSize: 11 }}>
                                    except
                                  </span>
                                  {part.except.map((ex) => (
                                    <Pill key={ex} tone="coral">
                                      <Mono>{ex}</Mono>
                                    </Pill>
                                  ))}
                                </span>
                              ) : null}
                            </span>
                          ))
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="dim mono" aria-hidden="true">
                →
              </div>

              <div style={{ minWidth: 0 }}>
                <div className="dim" style={{ fontSize: 11, marginBottom: 6 }}>
                  PORTS &amp; PROTOCOLS
                </div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {rule.ports.length > 0 ? (
                    rule.ports.map((pt) => (
                      <Pill key={pt} tone="neutral">
                        <Mono>{pt}</Mono>
                      </Pill>
                    ))
                  ) : (
                    <Pill tone="neutral">All ports</Pill>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </Section>
    );
  };

  return (
    <div className="tab-stack">
      {podSelector.isEmpty && denyAllDirections.length > 0 ? (
        <Alert
          type="warning"
          showIcon
          title={`Default-Deny ${denyAllDirections.join(" & ")} Policy (matches every Pod in ${detail.namespace ?? "namespace"})`}
          description="podSelector is empty ({}) and no allow rules are declared — traffic in the isolated direction(s) is blocked unless explicitly allowed by another NetworkPolicy."
        />
      ) : null}

      <div className="card">
        <div className="toolbar">
          <h3 className="section-title" style={{ margin: 0 }}>
            Target Pod Selector
          </h3>
          {podSelector.isEmpty ? (
            <Pill tone="amber">{"{} (All Pods in namespace)"}</Pill>
          ) : (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {podSelector.terms.map((term) => (
                <Pill key={term} tone="teal">
                  <Mono>{term}</Mono>
                </Pill>
              ))}
            </div>
          )}
        </div>
      </div>

      {renderDirectionSection("np-ingress", "Ingress", ingressEnabled, ingressRules)}
      {renderDirectionSection("np-egress", "Egress", egressEnabled, egressRules)}
    </div>
  );
}
