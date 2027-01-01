import { Button } from "antd";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowLeftOutlined } from "../../../../components/icons";
import { CopyableText, Mono, Pill, StateDot } from "../../../../components/ui";
import type { KubeObjectDetail } from "../../../../types/kubernetes";
import { KubeKindIcon } from "../../KubeKindIcon";
import { kindColor, kubeDetailPath, relativeAge } from "../../model";
import { buildHeaderStats, objectState, pluralKind, toneColor } from "../model";
import { asArray, asBool, asRecord, asString, type KubeDetailTabProps } from "../types";
import { HeaderStatsRow } from "./HeaderStatsRow";

export function KubeDetailHeader({
  detail,
  normalizedKind,
  fullKindLabel,
  onBack,
  onCopy,
  onNavigateObject,
  toolbar,
  tabsBar,
}: {
  detail: KubeObjectDetail;
  normalizedKind: string;
  fullKindLabel: string;
  onBack: () => void;
  onCopy: (text: string, label: string) => void;
  onNavigateObject: KubeDetailTabProps["onNavigateObject"];
  toolbar: ReactNode;
  tabsBar: ReactNode;
}) {
  const meta = asRecord(detail.object.metadata);
  const uid = asString(meta.uid);
  const rv = asString(meta.resourceVersion);
  const createdAt = asString(meta.creationTimestamp) || null;
  const owners = asArray(meta.ownerReferences).map((o) => asRecord(o));
  const controllerOwner = owners.find((o) => asBool(o.controller) === true) ?? owners[0] ?? null;
  const headline = objectState(detail);
  const headerStats = buildHeaderStats(detail);

  return (
    <div className="detail-head">
      <div className="detail-head-inner">
        <div className="crumbs">
          <Link to="/kubernetes">Kubernetes</Link>
          <span>/</span>
          {detail.namespace ? (
            <>
              <Link to={kubeDetailPath("Namespace", null, detail.namespace)}>{detail.namespace}</Link>
              <span>/</span>
            </>
          ) : (
            <>
              <span>cluster</span>
              <span>/</span>
            </>
          )}
          <span>{pluralKind(fullKindLabel)}</span>
          <span>/</span>
          <span style={{ color: "var(--fog)" }}>{detail.name}</span>
        </div>

        <div className="head-row">
          <Button
            type="text"
            icon={<ArrowLeftOutlined />}
            aria-label="Back to Kubernetes workspace"
            onClick={onBack}
            style={{ marginTop: 2 }}
          />
          <div style={{ flex: 1, minWidth: 240 }}>
            <div className="detail-title">
              <KubeKindIcon kind={normalizedKind} size={18} color={kindColor(normalizedKind)} />
              <StateDot
                state={headline.label}
                color={toneColor(headline.tone)}
                size={9}
                label={headline.label}
              />
              <span>{detail.name}</span>
              <Pill tone="neutral">{fullKindLabel}</Pill>
              <Pill tone={headline.tone}>{headline.label}</Pill>
            </div>
            <div className="detail-sub">
              <Mono>{detail.apiVersion}</Mono>
              <span className="dim">·</span>
              <span className="mono dim">
                {detail.namespace ? `ns: ${detail.namespace}` : "cluster-scoped"}
              </span>
              {uid ? (
                <>
                  <span className="dim">·</span>
                  <CopyableText title="Copy full UID" onCopy={() => onCopy(uid, "UID")}>
                    {uid.slice(0, 8)}…
                  </CopyableText>
                </>
              ) : null}
              {rv ? (
                <>
                  <span className="dim">·</span>
                  <span className="mono dim">rv {rv}</span>
                </>
              ) : null}
              <span className="dim">·</span>
              <span className="mono dim">age {relativeAge(createdAt)}</span>
              {controllerOwner ? (
                <>
                  <span className="dim">·</span>
                  <span className="dim">owned by</span>
                  <Button
                    type="text"
                    className="row-link mono"
                    onClick={() =>
                      onNavigateObject(
                        asString(controllerOwner.kind),
                        detail.namespace,
                        asString(controllerOwner.name),
                      )
                    }
                  >
                    {asString(controllerOwner.kind)}/{asString(controllerOwner.name)}
                  </Button>
                </>
              ) : null}
            </div>
          </div>

          {toolbar}
        </div>

        <HeaderStatsRow stats={headerStats} />

        {tabsBar}
      </div>
    </div>
  );
}
