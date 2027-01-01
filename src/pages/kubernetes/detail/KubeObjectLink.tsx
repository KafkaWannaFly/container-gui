import { Button } from "antd";
import type { CSSProperties, ReactNode } from "react";
import { KubeKindIcon } from "../KubeKindIcon";
import { isClusterScopedKind, kindColor, normalizeKubeKind } from "../model";
import type { KubeDetailTabProps } from "./types";

/** Shared clickable object reference, normalizing cluster-scoped kinds. */
export function KubeObjectLink({
  kind,
  namespace,
  name,
  label,
  children,
  onNavigate,
  onClick,
  style,
}: {
  kind: string;
  namespace?: string | null;
  name: string;
  label?: ReactNode;
  children?: ReactNode;
  onNavigate?: KubeDetailTabProps["onNavigateObject"];
  onClick?: () => void;
  style?: CSSProperties;
}) {
  const shortKind = normalizeKubeKind(kind);
  return (
    <Button
      type="text"
      className="row-link"
      style={style}
      onClick={() => {
        if (onClick) onClick();
        else onNavigate?.(shortKind, isClusterScopedKind(shortKind) ? null : namespace, name);
      }}
    >
      <KubeKindIcon kind={shortKind} size={13} color={kindColor(shortKind)} />
      <span className="mono">{children ?? label ?? name}</span>
    </Button>
  );
}
