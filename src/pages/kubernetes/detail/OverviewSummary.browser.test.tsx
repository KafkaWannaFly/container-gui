import { Descriptions } from "antd";
import { describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";
import { makeKubeConsumer, makeKubeDetail, makeKubeRoleBinding } from "../../../test/fixtures/kube";
import type { KubeObjectDetail } from "../../../types/kubernetes";
import { buildKindSummary, conditionTone } from "./OverviewSummary";

async function renderSummary(
  detail: KubeObjectDetail,
  onCopy = vi.fn<(text: string, label: string) => void>(),
  onNavigate = vi.fn<(kind: string, namespace: string | null | undefined, name: string) => void>(),
) {
  const items = buildKindSummary(detail, onCopy, onNavigate);
  const screen = await render(<Descriptions items={items ?? []} />);
  return { screen, items: items ?? [], onCopy, onNavigate };
}

describe("conditionTone", () => {
  it("maps Unknown, negative/pressure conditions, ScalingLimited, positive, and neutral conditions", () => {
    expect(conditionTone("Ready", "Unknown")).toBe("amber");
    expect(conditionTone("MemoryPressure", "True")).toBe("coral");
    expect(conditionTone("MemoryPressure", "False")).toBe("neutral");
    expect(conditionTone("CustomPressure", "True")).toBe("coral");
    expect(conditionTone("Failed", "True")).toBe("coral");
    expect(conditionTone("ScalingLimited", "True")).toBe("amber");
    expect(conditionTone("ScalingLimited", "False")).toBe("neutral");
    expect(conditionTone("Ready", "True")).toBe("green");
    expect(conditionTone("Ready", "False")).toBe("coral");
    expect(conditionTone("CustomCondition", "True")).toBe("green");
    expect(conditionTone("CustomCondition", "False")).toBe("neutral");
  });
});

describe("buildKindSummary", () => {
  it("Pod: renders node link, IPs, SA, QoS, policies, bare owner, and priority class", async () => {
    const detail = makeKubeDetail({
      kind: "Pod",
      object: {
        spec: {
          nodeName: "worker-1",
          serviceAccountName: "app-sa",
          restartPolicy: "Never",
          dnsPolicy: "Default",
          priorityClassName: "system-cluster-critical",
        },
        status: { podIP: "10.0.0.2", hostIP: "192.168.1.5", qosClass: "Guaranteed" },
      },
    });
    const { screen, onNavigate } = await renderSummary(detail);
    expect(screen.container.textContent).toContain("worker-1");
    expect(screen.container.textContent).toContain("10.0.0.2 · 192.168.1.5");
    expect(screen.container.textContent).toContain("Guaranteed");
    expect(screen.container.textContent).toContain("None (bare Pod)");
    expect(screen.container.textContent).toContain("system-cluster-critical");

    await screen.getByText("worker-1").click();
    expect(onNavigate).toHaveBeenCalledWith("Node", null, "worker-1");
  });

  it("Deployment: renders strategy, selector, revision, paused state, and SA", async () => {
    const detail = makeKubeDetail({
      kind: "Deployment",
      object: {
        metadata: { annotations: { "deployment.kubernetes.io/revision": "3" } },
        spec: {
          paused: true,
          revisionHistoryLimit: 5,
          progressDeadlineSeconds: 300,
          strategy: { type: "RollingUpdate", rollingUpdate: { maxSurge: 2, maxUnavailable: 1 } },
          selector: { matchLabels: { app: "web" } },
          template: { spec: { serviceAccountName: "web-sa" } },
        },
      },
    });
    const { screen } = await renderSummary(detail);
    expect(screen.container.textContent).toContain("RollingUpdate (maxSurge: 2, maxUnavailable: 1)");
    expect(screen.container.textContent).toContain("5 (current revision #3)");
    expect(screen.container.textContent).toContain("Paused");
    expect(screen.container.textContent).toContain("web-sa");
  });

  it("StatefulSet: renders headless service DNS, pod policy, partition, and retention", async () => {
    const detail = makeKubeDetail({
      kind: "StatefulSet",
      name: "pg",
      namespace: "db",
      object: {
        spec: {
          serviceName: "pg-svc",
          podManagementPolicy: "Parallel",
          updateStrategy: { type: "RollingUpdate", rollingUpdate: { partition: 2 } },
          persistentVolumeClaimRetentionPolicy: { whenDeleted: "Delete", whenScaled: "Retain" },
          selector: { matchLabels: { app: "pg" } },
        },
      },
    });
    const { screen } = await renderSummary(detail);
    expect(screen.container.textContent).toContain("pg-0.pg-svc.db.svc.cluster.local");
    expect(screen.container.textContent).toContain("Parallel");
    expect(screen.container.textContent).toContain("RollingUpdate (partition: 2)");
    expect(screen.container.textContent).toContain("whenDeleted: Delete · whenScaled: Retain");
  });

  it("DaemonSet: renders update strategy, nodeSelector, and tolerations", async () => {
    const detail = makeKubeDetail({
      kind: "DaemonSet",
      object: {
        spec: {
          selector: { matchLabels: { app: "agent" } },
          template: {
            spec: {
              nodeSelector: { disk: "ssd" },
              tolerations: [
                { key: "dedicated", operator: "Equal", value: "gpu", effect: "NoSchedule" },
                { key: "node.kubernetes.io/not-ready", operator: "Exists" },
              ],
            },
          },
        },
      },
    });
    const { screen } = await renderSummary(detail);
    expect(screen.container.textContent).toContain("disk=ssd");
    expect(screen.container.textContent).toContain("dedicated=gpu (NoSchedule)");
    expect(screen.container.textContent).toContain("node.kubernetes.io/not-ready:Exists");
  });

  it("ReplicaSet: renders owner link and minReadySeconds", async () => {
    const detail = makeKubeDetail({
      kind: "ReplicaSet",
      object: {
        metadata: { ownerReferences: [{ kind: "Deployment", name: "api" }] },
        spec: { minReadySeconds: 15, selector: { matchLabels: { app: "api" } } },
      },
    });
    const { screen } = await renderSummary(detail);
    expect(screen.container.textContent).toContain("Deployment/api");
    expect(screen.container.textContent).toContain("15");
  });

  it("Job: renders completion mode, execution window with duration, backoff, and TTL", async () => {
    const detail = makeKubeDetail({
      kind: "Job",
      object: {
        spec: {
          completionMode: "Indexed",
          completions: 4,
          parallelism: 2,
          backoffLimit: 3,
          ttlSecondsAfterFinished: 120,
        },
        status: { startTime: "2026-01-01T00:00:00Z", completionTime: "2026-01-01T00:02:00Z" },
      },
    });
    const { screen } = await renderSummary(detail);
    expect(screen.container.textContent).toContain("Indexed");
    expect(screen.container.textContent).toContain("4 / 2");
    expect(screen.container.textContent).toContain("(2m 0s)");
    expect(screen.container.textContent).toContain("120s");
  });

  it("CronJob: renders schedule, concurrency, suspended flag, history limits, and timezone", async () => {
    const detail = makeKubeDetail({
      kind: "CronJob",
      object: {
        spec: {
          schedule: "0 2 * * *",
          concurrencyPolicy: "Replace",
          suspend: true,
          successfulJobsHistoryLimit: 4,
          failedJobsHistoryLimit: 2,
          timeZone: "Etc/UTC",
        },
      },
    });
    const { screen } = await renderSummary(detail);
    expect(screen.container.textContent).toContain("0 2 * * *");
    expect(screen.container.textContent).toContain("Replace");
    expect(screen.container.textContent).toContain("Never");
    expect(screen.container.textContent).toContain("successful: 4 · failed: 2");
    expect(screen.container.textContent).toContain("Etc/UTC");
  });

  it("Ingress: renders class, LB address, default backend, and TLS secret links", async () => {
    const detail = makeKubeDetail({
      kind: "Ingress",
      object: {
        spec: {
          ingressClassName: "traefik",
          defaultBackend: { service: { name: "fallback", port: { number: 8080 } } },
          tls: [{ secretName: "site-tls", hosts: ["example.com"] }],
        },
        status: { loadBalancer: { ingress: [{ hostname: "lb.example.com" }] } },
      },
    });
    const { screen } = await renderSummary(detail);
    expect(screen.container.textContent).toContain("traefik");
    expect(screen.container.textContent).toContain("lb.example.com");
    expect(screen.container.textContent).toContain("fallback");
    expect(screen.container.textContent).toContain("site-tls (example.com)");
  });

  it("Service: renders ClusterIP details and triggers onCopy for internal DNS", async () => {
    const detail = makeKubeDetail({
      kind: "Service",
      name: "web",
      namespace: "prod",
      object: {
        spec: {
          type: "ClusterIP",
          clusterIP: "10.96.1.2",
          selector: { app: "web" },
          internalTrafficPolicy: "Local",
          externalTrafficPolicy: "Cluster",
        },
      },
    });
    const { screen, onCopy } = await renderSummary(detail);
    expect(screen.container.textContent).toContain("10.96.1.2");
    await screen.getByText("web.prod.svc.cluster.local").click();
    expect(onCopy).toHaveBeenCalledWith("web.prod.svc.cluster.local", "Service DNS");
  });

  it("NetworkPolicy: renders namespace-wide selector note and rule summary", async () => {
    const detail = makeKubeDetail({
      kind: "NetworkPolicy",
      namespace: "prod",
      object: { spec: { podSelector: {}, policyTypes: ["Ingress", "Egress"], ingress: [], egress: [{}] } },
    });
    const { screen } = await renderSummary(detail);
    expect(screen.container.textContent).toContain("selects ALL Pods in namespace prod");
    expect(screen.container.textContent).toContain("0 ingress allow rule(s) · 1 egress allow rule(s)");
  });

  it("ConfigMap and Secret: render key counts, immutability, and truncated consumer links", async () => {
    const consumers = Array.from({ length: 7 }, (_, i) => makeKubeConsumer({ name: `app-${i}` }));
    const cm = makeKubeDetail({
      kind: "ConfigMap",
      object: { data: { a: "1" }, binaryData: { b: "AA==" }, immutable: true },
      related: { consumers },
    });
    const { screen: cmScreen } = await renderSummary(cm);
    expect(cmScreen.container.textContent).toContain("1 text key + 1 binary key");
    expect(cmScreen.container.textContent).toContain("+1 more");

    const sec = makeKubeDetail({
      kind: "Secret",
      object: { type: "kubernetes.io/dockerconfigjson", data: { ".dockerconfigjson": "e30=" } },
    });
    const { screen: secScreen } = await renderSummary(sec);
    expect(secScreen.container.textContent).toContain("kubernetes.io/dockerconfigjson");
    expect(secScreen.container.textContent).toContain(".dockerconfigjson");
    expect(secScreen.container.textContent).toContain("Not referenced");
  });

  it("PVC, PV, and StorageClass: render storage summary fields", async () => {
    const pvc = makeKubeDetail({
      kind: "PersistentVolumeClaim",
      object: {
        spec: { volumeName: "pv-1", storageClassName: "gp3", resources: { requests: { storage: "10Gi" } } },
        status: { phase: "Bound", capacity: { storage: "10Gi" }, accessModes: ["ReadWriteOnce"] },
      },
    });
    const { screen: pvcScreen } = await renderSummary(pvc);
    expect(pvcScreen.container.textContent).toContain("Bound");
    expect(pvcScreen.container.textContent).toContain("ReadWriteOnce (RWO)");

    const pv = makeKubeDetail({
      kind: "PersistentVolume",
      namespace: null,
      object: {
        spec: {
          claimRef: { namespace: "prod", name: "data" },
          storageClassName: "gp3",
          persistentVolumeReclaimPolicy: "Delete",
          accessModes: ["ReadWriteOnce"],
        },
      },
    });
    const { screen: pvScreen } = await renderSummary(pv);
    expect(pvScreen.container.textContent).toContain("Cluster-scoped");
    expect(pvScreen.container.textContent).toContain("prod / data");

    const sc = makeKubeDetail({
      kind: "StorageClass",
      namespace: null,
      object: {
        metadata: { annotations: { "storageclass.kubernetes.io/is-default-class": "true" } },
        provisioner: "kubernetes.io/aws-ebs",
        allowVolumeExpansion: true,
      },
    });
    const { screen: scScreen } = await renderSummary(sc);
    expect(scScreen.container.textContent).toContain("Yes");
    expect(scScreen.container.textContent).toContain("kubernetes.io/aws-ebs");
  });

  it("HPA, PDB, ResourceQuota, and LimitRange: render autoscaling and governance fields", async () => {
    const hpa = makeKubeDetail({
      kind: "HorizontalPodAutoscaler",
      object: {
        spec: {
          scaleTargetRef: { kind: "Deployment", name: "web", apiVersion: "apps/v1" },
          minReplicas: 2,
          maxReplicas: 8,
        },
        status: { currentReplicas: 3, desiredReplicas: 4 },
      },
    });
    const { screen: hpaScreen } = await renderSummary(hpa);
    expect(hpaScreen.container.textContent).toContain("Deployment / web");
    expect(hpaScreen.container.textContent).toContain("2 – 8 (current: 3 · desired: 4)");

    const pdb = makeKubeDetail({
      kind: "PodDisruptionBudget",
      object: {
        spec: { minAvailable: 1, maxUnavailable: 1, selector: { matchLabels: { app: "web" } } },
        status: { currentHealthy: 2, desiredHealthy: 1, expectedPods: 2, disruptionsAllowed: 1 },
      },
    });
    const { screen: pdbScreen } = await renderSummary(pdb);
    expect(pdbScreen.container.textContent).toContain("1 allowed");

    const rq = makeKubeDetail({
      kind: "ResourceQuota",
      namespace: "dev",
      object: { spec: { scopes: ["NotBestEffort"], hard: { pods: "10", cpu: "4" } } },
    });
    const { screen: rqScreen } = await renderSummary(rq);
    expect(rqScreen.container.textContent).toContain("NotBestEffort");
    expect(rqScreen.container.textContent).toContain("2 resource quota(s)");

    const lr = makeKubeDetail({
      kind: "LimitRange",
      namespace: "dev",
      object: { spec: { limits: [{ type: "Container" }, { type: "Pod" }] } },
    });
    const { screen: lrScreen } = await renderSummary(lr);
    expect(lrScreen.container.textContent).toContain("Container");
    expect(lrScreen.container.textContent).toContain("Pod");
  });

  it("ServiceAccount, Role, ClusterRole, RoleBinding, and ClusterRoleBinding: render RBAC fields", async () => {
    const sa = makeKubeDetail({
      kind: "ServiceAccount",
      object: { automountServiceAccountToken: false, imagePullSecrets: [{ name: "regcred" }] },
      related: { roleBindings: [makeKubeRoleBinding()] },
    });
    const { screen: saScreen } = await renderSummary(sa);
    expect(saScreen.container.textContent).toContain("regcred");
    expect(saScreen.container.textContent).toContain("read-pods → Role/pod-reader");

    const role = makeKubeDetail({
      kind: "Role",
      namespace: "dev",
      object: { rules: [{ apiGroups: ["", "apps"] }] },
      related: { roleBindings: [makeKubeRoleBinding()] },
    });
    const { screen: roleScreen } = await renderSummary(role);
    expect(roleScreen.container.textContent).toContain('"" (core), apps');

    const cr = makeKubeDetail({ kind: "ClusterRole", namespace: null, object: { rules: [] } });
    const { screen: crScreen } = await renderSummary(cr);
    expect(crScreen.container.textContent).toContain("Cluster-scoped");
    expect(crScreen.container.textContent).toContain("Not bound by any RoleBinding");

    const rb = makeKubeDetail({
      kind: "RoleBinding",
      namespace: "dev",
      object: {
        roleRef: { kind: "Role", name: "pod-reader" },
        subjects: [
          { kind: "ServiceAccount", name: "web" },
          { kind: "User", name: "alice" },
        ],
      },
    });
    const { screen: rbScreen } = await renderSummary(rb);
    expect(rbScreen.container.textContent).toContain("Role / pod-reader");
    expect(rbScreen.container.textContent).toContain("ServiceAccount / web");
    expect(rbScreen.container.textContent).toContain("User: alice");

    const crb = makeKubeDetail({
      kind: "ClusterRoleBinding",
      namespace: null,
      object: { roleRef: { kind: "ClusterRole", name: "view" }, subjects: [] },
    });
    const { screen: crbScreen } = await renderSummary(crb);
    expect(crbScreen.container.textContent).toContain("Cluster-scoped");
    expect(crbScreen.container.textContent).toContain("No subjects");
  });

  it("Namespace and Node: render cluster object details", async () => {
    const ns = makeKubeDetail({
      kind: "Namespace",
      name: "prod",
      namespace: null,
      object: { status: { phase: "Active" } },
      related: {
        quotas: [{ metadata: { name: "compute-quota" } }],
        limitRanges: [{ metadata: { name: "default-limits" } }],
      },
    });
    const { screen: nsScreen } = await renderSummary(ns);
    expect(nsScreen.container.textContent).toContain("compute-quota");
    expect(nsScreen.container.textContent).toContain("default-limits");

    const node = makeKubeDetail({
      kind: "Node",
      namespace: null,
      object: {
        spec: {
          podCIDRs: ["10.244.0.0/24"],
          taints: [{ key: "dedicated", value: "gpu", effect: "NoSchedule" }],
        },
        status: {
          addresses: [{ type: "InternalIP", address: "10.0.0.15" }],
          nodeInfo: {
            osImage: "Ubuntu 24.04",
            kernelVersion: "6.8.0",
            containerRuntimeVersion: "containerd://1.7.0",
            kubeletVersion: "v1.31.0",
          },
        },
      },
    });
    const { screen: nodeScreen } = await renderSummary(node);
    expect(nodeScreen.container.textContent).toContain("10.0.0.15");
    expect(nodeScreen.container.textContent).toContain("Ubuntu 24.04 (kernel 6.8.0)");
    expect(nodeScreen.container.textContent).toContain("dedicated=gpu:NoSchedule");
  });

  it("default (CRD): formats diverse spec value types and falls back to status when spec is empty", async () => {
    const crdWithSpec = makeKubeDetail({
      kind: "Certificate",
      apiVersion: "cert-manager.io/v1",
      namespace: "prod",
      object: {
        spec: {
          secretName: "tls-secret",
          isCA: true,
          retries: 3,
          emptyStr: "",
          dnsNames: ["a.example.com", "b.example.com"],
          issuerRef: { kind: "ClusterIssuer", name: "letsencrypt" },
          items: [{ a: 1 }, { b: 2 }],
          extra: { k1: 1, k2: 2, k3: 3, k4: 4, k5: 5 },
        },
      },
    });
    const { screen } = await renderSummary(crdWithSpec);
    expect(screen.container.textContent).toContain("cert-manager.io/v1 · Certificate");
    expect(screen.container.textContent).toContain("tls-secret");
    expect(screen.container.textContent).toContain("a.example.com, b.example.com");
    expect(screen.container.textContent).toContain("ClusterIssuer / letsencrypt");
    expect(screen.container.textContent).toContain("2 item(s)");
    expect(screen.container.textContent).toContain("{ k1, k2, k3, k4, … }");

    const crdWithStatusOnly = makeKubeDetail({
      kind: "Widget",
      apiVersion: "example.io/v1",
      object: {
        status: {
          phase: "Synced",
          conditions: [{ type: "Ready", status: "True" }],
        },
      },
    });
    const { screen: statusScreen } = await renderSummary(crdWithStatusOnly);
    expect(statusScreen.container.textContent).toContain("Synced");
    expect(statusScreen.container.textContent).not.toContain("status.conditions");
  });
});
