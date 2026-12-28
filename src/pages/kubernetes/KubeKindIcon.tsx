import type { CSSProperties } from "react";

/**
 * Line icons for the Kubernetes kinds the workspace renders. The app's icon
 * packs are file/Docker oriented, so these follow the same inline line-art
 * language as `KubernetesGlyph` instead of pulling another collection.
 */
const POD_ICON = '<path d="M7 1.2 12.4 4v6L7 12.8 1.6 10V4z"/><circle cx="7" cy="7" r="1.6"/>';

const ICONS: Record<string, string> = {
  Ingress:
    '<circle cx="7" cy="7" r="5.2"/><path d="M1.8 7h10.4M7 1.8c2.6 2.9 2.6 7.5 0 10.4M7 1.8c-2.6 2.9-2.6 7.5 0 10.4"/>',
  Service: '<path d="M7 1.4 12.3 4.3v5.4L7 12.6 1.7 9.7V4.3z"/>',
  Deployment:
    '<rect x="2" y="2" width="10" height="3" rx="1"/><rect x="2" y="6.5" width="10" height="3" rx="1"/><rect x="2" y="11" width="10" height="1.6" rx=".8"/>',
  StatefulSet:
    '<ellipse cx="7" cy="3.4" rx="4.6" ry="1.8"/><path d="M2.4 3.4v7c0 1 2 1.8 4.6 1.8s4.6-.8 4.6-1.8v-7M2.4 7c0 1 2 1.8 4.6 1.8S11.6 8 11.6 7"/>',
  DaemonSet:
    '<circle cx="3.2" cy="3.4" r="1.6"/><circle cx="10.8" cy="3.4" r="1.6"/><circle cx="3.2" cy="10.6" r="1.6"/><circle cx="10.8" cy="10.6" r="1.6"/><path d="M4.8 3.4h4.4M3.2 5v4M10.8 5v4M4.8 10.6h4.4"/>',
  ReplicaSet:
    '<rect x="2" y="2" width="10" height="4.4" rx="1"/><rect x="2" y="7.6" width="10" height="4.4" rx="1"/>',
  CronJob: '<circle cx="7" cy="7" r="5.3"/><path d="M7 4v3.2l2.2 1.4"/>',
  Job: '<circle cx="7" cy="7" r="5.3"/><path d="M4.4 7.2 6.1 8.9l3.5-3.6"/>',
  Pod: '<path d="M7 1.2 12.4 4v6L7 12.8 1.6 10V4z"/><circle cx="7" cy="7" r="1.6"/>',
  HPA: '<path d="M2.6 11.4V7.2M7 11.4V3.4M11.4 11.4V8.6"/><path d="M1.6 11.4h10.8"/>',
  NetworkPolicy:
    '<path d="M7 1.5 12 3.4v4.1c0 3-2.3 5-5 5.9-2.7-.9-5-2.9-5-5.9V3.4z"/><path d="M4.8 6.8 6.4 8.4l3-3.1"/>',
  ServiceAccount:
    '<circle cx="7" cy="5" r="2.4"/><path d="M2.8 12.4c0-2.4 1.9-3.7 4.2-3.7s4.2 1.3 4.2 3.7"/>',
  ConfigMap: '<path d="M3 1.6h5.6L11.4 4.4V12.4H3z"/><path d="M8.4 1.7v2.9h2.9M4.8 7h4.6M4.8 9.4h4.6"/>',
  Secret: '<rect x="2.6" y="6" width="8.8" height="6" rx="1.4"/><path d="M4.6 6V4.4a2.4 2.4 0 0 1 4.8 0V6"/>',
  PVC: '<ellipse cx="7" cy="3.2" rx="4.4" ry="1.7"/><path d="M2.6 3.2v7.4c0 .9 2 1.7 4.4 1.7s4.4-.8 4.4-1.7V3.2"/>',
  PV: '<ellipse cx="7" cy="3.2" rx="4.6" ry="1.7"/><path d="M2.4 3.2v7.6c0 .9 2.1 1.7 4.6 1.7s4.6-.8 4.6-1.7V3.2"/><path d="M5 7h4"/>',
  StorageClass:
    '<rect x="2" y="2.2" width="10" height="3.2" rx="1"/><rect x="2" y="8.6" width="10" height="3.2" rx="1"/><path d="M7 5.4v3.2"/>',
  PDB: '<path d="M7 1.5 12 3.4v4.1c0 3-2.3 5-5 5.9-2.7-.9-5-2.9-5-5.9V3.4z"/><path d="M4.5 7h5"/>',
  ResourceQuota:
    '<rect x="2" y="2" width="10" height="10" rx="1.6"/><path d="M4.2 9.5V6.5M7 9.5V4.5M9.8 9.5V7.5"/>',
  LimitRange: '<path d="M2.2 4h9.6M2.2 10h9.6M7 4v6M5.2 5.8 7 4l1.8 1.8M5.2 8.2 7 10l1.8-1.8"/>',
  Role: '<circle cx="5" cy="5.5" r="2.2"/><path d="M6.8 6.8 12 12M9.6 9.6l1.6-1.6M8.2 11l1.4-1.4"/>',
  ClusterRole: '<circle cx="5" cy="5.5" r="2.2"/><path d="M6.8 6.8 12 12M9.6 9.6l1.6-1.6M8.2 11l1.4-1.4"/>',
  RoleBinding:
    '<circle cx="4.5" cy="5" r="1.9"/><path d="M1.8 11.4c0-1.6 1.2-2.6 2.7-2.6s2.7 1 2.7 2.6"/><path d="M8.5 5h3.5M8.5 8h3.5M8.5 11h2.4"/>',
  ClusterRoleBinding:
    '<circle cx="4.5" cy="5" r="1.9"/><path d="M1.8 11.4c0-1.6 1.2-2.6 2.7-2.6s2.7 1 2.7 2.6"/><path d="M8.5 5h3.5M8.5 8h3.5M8.5 11h2.4"/>',
  Namespace: '<path d="M1.8 3.4h3.7l1.3 1.5h5.4v6.6H1.8z"/>',
  Node: '<rect x="2" y="2" width="10" height="4.2" rx="1"/><rect x="2" y="7.8" width="10" height="4.2" rx="1"/><circle cx="4.2" cy="4.1" r=".6" fill="currentColor"/><circle cx="4.2" cy="9.9" r=".6" fill="currentColor"/>',
  CustomResource:
    '<polygon points="7,1.4 12.2,4.4 12.2,9.6 7,12.6 1.8,9.6 1.8,4.4"/><path d="M7 5v4M5 7h4"/>',
  Container: '<rect x="2" y="2.6" width="10" height="8.8" rx="1.6"/><path d="M2 5.8h10"/>',
};

export function KubeKindIcon({
  kind,
  size = 14,
  color,
  style,
}: {
  kind: string;
  size?: number;
  color?: string;
  style?: CSSProperties;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 14 14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ display: "block", flex: "0 0 auto", color, ...style }}
      // Paths come from the fixed map above, never from cluster data.
      dangerouslySetInnerHTML={{ __html: ICONS[kind] ?? POD_ICON }}
    />
  );
}
