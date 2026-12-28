import { afterEach, describe, expect, it, vi } from "vitest";
import {
  makeKubeBackendHealth,
  makeKubeConsumer,
  makeKubeDetail,
  makeKubeRelatedEndpoint,
  makeKubeRelatedJob,
  makeKubeRelatedPod,
  makeKubeRelatedReplicaSet,
  makeKubeRoleBinding,
  makeNamespaceKindCount,
} from "../../../test/fixtures/kube";
import { buildHeaderStats, type HeaderStat } from "./stats";

function byKey(stats: HeaderStat[]): Record<string, HeaderStat> {
  return Object.fromEntries(stats.map((s) => [s.k, s]));
}

describe("buildHeaderStats", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("Pod: summarizes phase/QoS, init & app containers, restarts, node/IP, and requests", () => {
    const detail = makeKubeDetail({
      kind: "Pod",
      object: {
        spec: {
          nodeName: "worker-1",
          restartPolicy: "OnFailure",
          hostNetwork: true,
          containers: [
            {
              name: "app",
              resources: { requests: { cpu: "500m", memory: "256Mi" } },
            },
          ],
        },
        status: {
          phase: "Running",
          qosClass: "Burstable",
          hostIP: "192.168.1.10",
          podIP: "10.244.0.9",
          initContainerStatuses: [{ state: { terminated: { exitCode: 0 } } }],
          containerStatuses: [{ ready: true, restartCount: 2 }],
        },
      },
    });

    const stats = byKey(buildHeaderStats(detail));
    expect(stats.Phase?.v).toBe("Running");
    expect(stats.Phase?.small).toBe("QoS: Burstable");
    expect(stats.Containers?.v).toBe("1 / 1");
    expect(stats.Containers?.small).toBe("1/1 init succeeded");
    expect(stats.Restarts?.v).toBe("↻ 2");
    expect(stats.Restarts?.color).toBe("var(--coral)");
    expect(stats.Node?.v).toBe("worker-1");
    expect(stats["Pod IP"]?.small).toBe("hostNetwork");
    expect(stats.Requests?.v).toBe("500m / 256 MiB");
  });

  it("Pod: falls back to Age when no requests are declared and handles unscheduled pods", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T02:00:00Z"));
    const detail = makeKubeDetail({
      kind: "Pod",
      object: {
        spec: { containers: [{ name: "app" }] },
        status: { phase: "Pending" },
      },
    });

    const stats = byKey(buildHeaderStats(detail));
    expect(stats.Containers?.v).toBe("0 / 1");
    expect(stats.Containers?.small).toBe("not all ready");
    expect(stats.Restarts?.v).toBe("0");
    expect(stats.Node?.v).toBe("unscheduled");
    expect(stats.Age?.v).toBe("2h");
  });

  it("Deployment: summarizes replicas, revision, availability, strategy, selector, and age", () => {
    const detail = makeKubeDetail({
      kind: "Deployment",
      object: {
        metadata: { annotations: { "deployment.kubernetes.io/revision": "4" } },
        spec: {
          replicas: 3,
          strategy: { type: "RollingUpdate", rollingUpdate: { maxSurge: 1, maxUnavailable: 0 } },
          selector: { matchLabels: { app: "web" } },
        },
        status: { readyReplicas: 2, updatedReplicas: 3, availableReplicas: 2, unavailableReplicas: 1 },
      },
      related: { replicaSets: [makeKubeRelatedReplicaSet(), makeKubeRelatedReplicaSet({ name: "web-old" })] },
    });

    const stats = byKey(buildHeaderStats(detail));
    expect(stats.Replicas?.v).toBe("2 / 3");
    expect(stats.Updated?.small).toBe("revision #4");
    expect(stats.Available?.color).toBe("var(--amber)");
    expect(stats.Strategy?.small).toBe("surge 1 · unavail 0");
    expect(stats.Selector?.v).toBe("app=web");
    expect(stats.Age?.small).toBe("2 revision(s)");
  });

  it("StatefulSet: summarizes ordinals, headless service, partition, and claim templates", () => {
    const detail = makeKubeDetail({
      kind: "StatefulSet",
      object: {
        spec: {
          replicas: 3,
          serviceName: "pg-headless",
          podManagementPolicy: "Parallel",
          updateStrategy: { type: "RollingUpdate", rollingUpdate: { partition: 1 } },
          volumeClaimTemplates: [{ spec: { resources: { requests: { storage: "10Gi" } } } }],
        },
        status: { readyReplicas: 3 },
      },
    });

    const stats = byKey(buildHeaderStats(detail));
    expect(stats.Replicas?.v).toBe("3 / 3");
    expect(stats["Service Name"]?.v).toBe("pg-headless");
    expect(stats["Pod Policy"]?.small).toBe("ordinals 0..2");
    expect(stats.Update?.small).toBe("partition: 1");
    expect(stats["Claim Templates"]?.v).toBe("1");
    expect(stats["Claim Templates"]?.small).toBe("10Gi per ordinal");
  });

  it("DaemonSet: summarizes desired/ready/misscheduled nodes, throttle, and tolerations", () => {
    const detail = makeKubeDetail({
      kind: "DaemonSet",
      object: {
        spec: {
          updateStrategy: { type: "RollingUpdate", rollingUpdate: { maxUnavailable: "20%" } },
          template: {
            spec: {
              tolerations: [{ key: "node-role.kubernetes.io/control-plane", operator: "Exists" }],
            },
          },
        },
        status: {
          desiredNumberScheduled: 4,
          numberReady: 3,
          updatedNumberScheduled: 4,
          numberMisscheduled: 1,
        },
      },
    });

    const stats = byKey(buildHeaderStats(detail));
    expect(stats.Desired?.v).toBe("4");
    expect(stats.Ready?.v).toBe("3 / 4");
    expect(stats.Ready?.small).toBe("1 misscheduled");
    expect(stats["Max Unavail"]?.v).toBe("20%");
    expect(stats.Tolerations?.v).toBe("1");
    expect(stats.Tolerations?.small).toBe("control-plane");
  });

  it("ReplicaSet: shows managed controller owner vs Standalone", () => {
    const managed = makeKubeDetail({
      kind: "ReplicaSet",
      object: {
        metadata: { ownerReferences: [{ kind: "Deployment", name: "web" }] },
        spec: { replicas: 2, selector: { matchLabels: { app: "web" } } },
        status: { readyReplicas: 2, fullyLabeledReplicas: 2, availableReplicas: 2 },
      },
    });
    expect(byKey(buildHeaderStats(managed)).Controller?.v).toBe("Deployment/web");

    const standalone = makeKubeDetail({ kind: "ReplicaSet" });
    expect(byKey(buildHeaderStats(standalone)).Controller?.v).toBe("Standalone");
  });

  it("Job: reports completion duration for Complete jobs and coral bar for Failed jobs", () => {
    const complete = makeKubeDetail({
      kind: "Job",
      object: {
        spec: {
          completions: 2,
          parallelism: 2,
          backoffLimit: 4,
          ttlSecondsAfterFinished: 60,
          completionMode: "Indexed",
        },
        status: {
          succeeded: 2,
          startTime: "2026-01-01T00:00:00Z",
          completionTime: "2026-01-01T00:01:30Z",
          conditions: [{ type: "Complete", status: "True" }],
        },
      },
    });
    const cStats = byKey(buildHeaderStats(complete));
    expect(cStats.Status?.small).toBe("completed in 1m 30s");
    expect(cStats.Completions?.v).toBe("2 / 2");
    expect(cStats.Completions?.small).toBe("Indexed mode");
    expect(cStats["TTL Cleanup"]?.v).toBe("60s");

    const failed = makeKubeDetail({
      kind: "Job",
      object: {
        spec: { completions: 1, backoffLimit: 2 },
        status: { failed: 3, conditions: [{ type: "Failed", status: "True" }] },
      },
    });
    const fStats = byKey(buildHeaderStats(failed));
    expect(fStats.Status?.v).toBe("Failed");
    expect(fStats.Status?.small).toBe("check Events / Pods");
    expect(fStats.Completions?.bar).toEqual(["coral", "coral", "coral"]);
    expect(fStats["Backoff Limit"]?.color).toBe("var(--coral)");
    expect(fStats["TTL Cleanup"]?.v).toBe("None");
  });

  it("CronJob: handles active vs suspended schedules and recorded runs", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T01:00:00Z"));
    const detail = makeKubeDetail({
      kind: "CronJob",
      object: {
        spec: {
          schedule: "*/5 * * * *",
          suspend: true,
          concurrencyPolicy: "Forbid",
          successfulJobsHistoryLimit: 5,
          failedJobsHistoryLimit: 2,
          timeZone: "UTC",
        },
        status: { active: [{ name: "j1" }], lastScheduleTime: "2026-01-01T00:55:00Z" },
      },
      related: { jobs: [makeKubeRelatedJob()] },
    });

    const stats = byKey(buildHeaderStats(detail));
    expect(stats.Schedule?.v).toBe("*/5 * * * *");
    expect(stats.State?.v).toBe("Suspended");
    expect(stats["Active Jobs"]?.v).toBe("1");
    expect(stats["Last Scheduled"]?.v).toBe("5m ago");
    expect(stats["Last Scheduled"]?.small).toBe("1 recorded run(s)");
    expect(stats["History Limits"]?.v).toBe("5 ok / 2 fail");
  });

  it("Ingress: reports class, address, hosts, broken backends, and TLS certs", () => {
    const detail = makeKubeDetail({
      kind: "Ingress",
      object: {
        spec: {
          ingressClassName: "nginx",
          rules: [
            { host: "app.example.com", http: { paths: [{ path: "/" }, { path: "/api" }] } },
            { host: "admin.example.com", http: { paths: [{ path: "/" }] } },
          ],
          tls: [{ secretName: "tls-cert", hosts: ["app.example.com"] }],
        },
        status: { loadBalancer: { ingress: [{ ip: "203.0.113.5" }] } },
      },
      related: {
        backendHealth: [
          makeKubeBackendHealth({ serviceName: "web", exists: true }),
          makeKubeBackendHealth({ serviceName: "missing", exists: false }),
        ],
      },
    });

    const stats = byKey(buildHeaderStats(detail));
    expect(stats.Class?.v).toBe("nginx");
    expect(stats.Address?.v).toBe("203.0.113.5");
    expect(stats.Hosts?.v).toBe("2");
    expect(stats.Paths?.v).toBe("3");
    expect(stats.Paths?.small).toBe("1 broken backend");
    expect(stats.Paths?.color).toBe("var(--coral)");
    expect(stats.TLS?.v).toBe("1 cert");
    expect(stats.TLS?.small).toBe("tls-cert");
  });

  it("Service: handles ClusterIP/headless and ExternalName variants", () => {
    const clusterIp = makeKubeDetail({
      kind: "Service",
      object: {
        spec: {
          type: "ClusterIP",
          clusterIP: "10.96.0.10",
          ports: [{ port: 80, targetPort: 8080, protocol: "TCP" }],
          sessionAffinity: "ClientIP",
        },
      },
      related: {
        endpoints: [
          makeKubeRelatedEndpoint({ ready: true }),
          makeKubeRelatedEndpoint({ address: "10.244.0.6", ready: false }),
        ],
      },
    });
    const cStats = byKey(buildHeaderStats(clusterIp));
    expect(cStats.Type?.small).toBe("internal VIP");
    expect(cStats["Cluster IP"]?.v).toBe("10.96.0.10");
    expect(cStats.Ports?.v).toBe("80 → 8080");
    expect(cStats.Endpoints?.v).toBe("1 / 2");
    expect(cStats.Endpoints?.color).toBe("var(--amber)");

    const ext = makeKubeDetail({
      kind: "Service",
      object: { spec: { type: "ExternalName", externalName: "db.corp.internal" } },
    });
    const eStats = byKey(buildHeaderStats(ext));
    expect(eStats.Type?.small).toBe("DNS CNAME alias");
    expect(eStats["External Name"]?.v).toBe("db.corp.internal");
    expect(eStats.Endpoints?.v).toBe("N/A");
  });

  it("NetworkPolicy: highlights empty selector and deny-all ingress/egress rules", () => {
    const detail = makeKubeDetail({
      kind: "NetworkPolicy",
      namespace: "prod",
      object: {
        spec: {
          podSelector: {},
          policyTypes: ["Ingress", "Egress"],
          ingress: [],
          egress: [{}],
        },
      },
      related: { pods: [makeKubeRelatedPod()] },
    });

    const stats = byKey(buildHeaderStats(detail));
    expect(stats["Policy Types"]?.small).toBe("both directions isolated");
    expect(stats["Pod Selector"]?.v).toBe("{} (All Pods)");
    expect(stats["Pod Selector"]?.color).toBe("var(--amber)");
    expect(stats["Affected Pods"]?.v).toBe("1");
    expect(stats["Ingress Rules"]?.small).toBe("deny all inbound");
    expect(stats["Ingress Rules"]?.color).toBe("var(--coral)");
    expect(stats["Egress Rules"]?.v).toBe("1");
  });

  it("ConfigMap: counts keys, payload bytes, immutability, and consumers", () => {
    const detail = makeKubeDetail({
      kind: "ConfigMap",
      object: {
        data: { "app.conf": "hello" },
        binaryData: { "blob.bin": "AAAA" },
        immutable: true,
      },
      related: { consumers: [makeKubeConsumer()] },
    });

    const stats = byKey(buildHeaderStats(detail));
    expect(stats.Keys?.v).toBe("2");
    expect(stats.Keys?.small).toBe("1 data · 1 binaryData");
    expect(stats["Total Size"]?.v).toBe("8 B");
    expect(stats.Immutable?.v).toBe("true");
    expect(stats["Used By"]?.v).toBe("1");
  });

  it("Secret: strips kubernetes.io/ prefix from type and counts data + stringData keys", () => {
    const detail = makeKubeDetail({
      kind: "Secret",
      object: {
        type: "kubernetes.io/tls",
        data: { "tls.crt": "abc" },
        stringData: { "tls.key": "xyz" },
      },
    });

    const stats = byKey(buildHeaderStats(detail));
    expect(stats.Type?.v).toBe("tls");
    expect(stats.Type?.small).toBe("kubernetes.io/tls");
    expect(stats.Keys?.v).toBe("2");
    expect(stats["Used By"]?.small).toBe("unused");
  });

  it("PVC / PersistentVolumeClaim: shows capacity when Bound and requested when Pending", () => {
    const bound = makeKubeDetail({
      kind: "PersistentVolumeClaim",
      object: {
        spec: {
          storageClassName: "gp3",
          volumeName: "pv-1",
          resources: { requests: { storage: "10Gi" } },
          accessModes: ["ReadWriteOnce"],
        },
        status: { phase: "Bound", capacity: { storage: "20Gi" }, accessModes: ["ReadWriteOnce"] },
      },
      related: { consumers: [makeKubeConsumer({ kind: "Pod", name: "db-0" })] },
    });
    const bStats = byKey(buildHeaderStats(bound));
    expect(bStats.Status?.v).toBe("Bound");
    expect(bStats.Capacity?.v).toBe("20Gi");
    expect(bStats["Access Modes"]?.v).toBe("RWO");
    expect(bStats["Mounted By"]?.v).toBe("1 pod");

    const pending = makeKubeDetail({
      kind: "PVC",
      object: { spec: { resources: { requests: { storage: "5Gi" } } }, status: { phase: "Pending" } },
    });
    expect(byKey(buildHeaderStats(pending)).Requested?.v).toBe("5Gi");
  });

  it("PV / PersistentVolume: reports phase, claimRef, capacity, and reclaim policy", () => {
    const detail = makeKubeDetail({
      kind: "PersistentVolume",
      namespace: null,
      object: {
        spec: {
          claimRef: { namespace: "prod", name: "data-0" },
          capacity: { storage: "50Gi" },
          persistentVolumeReclaimPolicy: "Retain",
          accessModes: ["ReadWriteMany"],
          storageClassName: "nfs",
        },
        status: { phase: "Bound" },
      },
    });

    const stats = byKey(buildHeaderStats(detail));
    expect(stats.Phase?.v).toBe("Bound");
    expect(stats.Phase?.small).toBe("prod/data-0");
    expect(stats.Capacity?.v).toBe("50Gi");
    expect(stats["Reclaim Policy"]?.small).toBe("retained on release");
    expect(stats["Access Modes"]?.v).toBe("RWX");
  });

  it("StorageClass: detects default annotation, shortens provisioner, and reports binding/expansion", () => {
    const detail = makeKubeDetail({
      kind: "StorageClass",
      namespace: null,
      object: {
        metadata: { annotations: { "storageclass.kubernetes.io/is-default-class": "true" } },
        provisioner: "ebs.csi.aws.com/gp3",
        reclaimPolicy: "Retain",
        volumeBindingMode: "WaitForFirstConsumer",
        allowVolumeExpansion: true,
      },
    });

    const stats = byKey(buildHeaderStats(detail));
    expect(stats["Default Class"]?.v).toBe("Yes");
    expect(stats["Default Class"]?.color).toBe("var(--green)");
    expect(stats.Provisioner?.v).toBe("gp3");
    expect(stats.Provisioner?.small).toBe("ebs.csi.aws.com/gp3");
    expect(stats["Binding Mode"]?.small).toBe("binds on Pod schedule");
    expect(stats.Expansion?.v).toBe("Allowed");
  });

  it("HPA / HorizontalPodAutoscaler: includes up to 2 metric cards plus replica bounds and lastScale", () => {
    const detail = makeKubeDetail({
      kind: "HorizontalPodAutoscaler",
      object: {
        spec: {
          minReplicas: 2,
          maxReplicas: 10,
          scaleTargetRef: { kind: "Deployment", name: "web" },
          metrics: [
            {
              type: "Resource",
              resource: { name: "cpu", target: { type: "Utilization", averageUtilization: 70 } },
            },
            {
              type: "Resource",
              resource: { name: "memory", target: { type: "AverageValue", averageValue: "512Mi" } },
            },
            { type: "Resource", resource: { name: "extra", target: { type: "Value", value: "100" } } },
          ],
        },
        status: {
          currentReplicas: 3,
          desiredReplicas: 4,
          currentMetrics: [
            { resource: { current: { averageUtilization: 65 } } },
            { resource: { current: { averageValue: "400Mi" } } },
          ],
        },
      },
    });

    const stats = byKey(buildHeaderStats(detail));
    expect(stats.Replicas?.v).toBe("3");
    expect(stats.Replicas?.small).toBe("range: 2 – 10");
    expect(stats.Desired?.small).toBe("target: Deployment/web");
    expect(stats["CPU Metric"]?.v).toBe("65% / 70%");
    expect(stats["MEMORY Metric"]?.v).toBe("400Mi / 512Mi");
    expect(stats["EXTRA Metric"]).toBeUndefined();
    expect(stats["Last Scale"]?.v).toBe("never");
    expect(stats["Last Scale"]?.small).toBe("3 metric rule(s)");
  });

  it("PDB / PodDisruptionBudget: shows minAvailable or maxUnavailable and disruption allowance", () => {
    const detail = makeKubeDetail({
      kind: "PodDisruptionBudget",
      object: {
        spec: { minAvailable: "2", selector: { matchLabels: { app: "db" } } },
        status: { currentHealthy: 3, desiredHealthy: 2, expectedPods: 3, disruptionsAllowed: 1 },
      },
      related: { pods: [makeKubeRelatedPod(), makeKubeRelatedPod({ name: "db-1" })] },
    });

    const stats = byKey(buildHeaderStats(detail));
    expect(stats["Min Available"]?.v).toBe("2");
    expect(stats["Current Healthy"]?.v).toBe("3 / 3");
    expect(stats["Current Healthy"]?.color).toBe("var(--green)");
    expect(stats["Allowed Disruptions"]?.v).toBe("1");
    expect(stats["Allowed Disruptions"]?.small).toBe("drain safe");
  });

  it("ResourceQuota: handles empty hard limits and usage color thresholds", () => {
    const empty = makeKubeDetail({ kind: "ResourceQuota" });
    expect(byKey(buildHeaderStats(empty))["Tracked Resources"]?.v).toBe("0");

    const full = makeKubeDetail({
      kind: "ResourceQuota",
      object: {
        status: {
          hard: {
            "requests.cpu": "10",
            "count/persistentvolumeclaims": "4",
            pods: "10",
          },
          used: {
            "requests.cpu": "9.5",
            "count/persistentvolumeclaims": "3",
            pods: "2",
          },
        },
      },
    });
    const stats = byKey(buildHeaderStats(full));
    expect(stats["Req cpu"]?.color).toBe("var(--coral)");
    expect(stats.PVCs?.color).toBe("var(--amber)");
    expect(stats.pods?.color).toBeUndefined();
  });

  it("LimitRange: summarizes scope types, default CPU/mem, and min/max bounds", () => {
    const detail = makeKubeDetail({
      kind: "LimitRange",
      object: {
        spec: {
          limits: [
            {
              type: "Container",
              defaultRequest: { cpu: "100m", memory: "128Mi" },
              default: { cpu: "500m", memory: "512Mi" },
              min: { cpu: "50m", memory: "64Mi" },
              max: { cpu: "2", memory: "2Gi" },
            },
          ],
        },
      },
    });

    const stats = byKey(buildHeaderStats(detail));
    expect(stats["Scope Type"]?.v).toBe("Container");
    expect(stats["Default CPU"]?.v).toBe("100m / 500m");
    expect(stats["Default Mem"]?.v).toBe("128Mi / 512Mi");
    expect(stats.Bounds?.v).toBe("2 · 2Gi");
    expect(stats.Bounds?.small).toBe("min 50m · 64Mi");
  });

  it("ServiceAccount: summarizes automount, pull secrets, bindings, and consumers", () => {
    const detail = makeKubeDetail({
      kind: "ServiceAccount",
      object: {
        automountServiceAccountToken: false,
        imagePullSecrets: [{ name: "regcred" }],
      },
      related: {
        roleBindings: [makeKubeRoleBinding({ roleName: "editor" })],
        consumers: [makeKubeConsumer()],
      },
    });

    const stats = byKey(buildHeaderStats(detail));
    expect(stats["Token Automount"]?.v).toBe("false");
    expect(stats["Token Automount"]?.small).toBe("explicitly set");
    expect(stats.ImagePullSecrets?.v).toBe("1");
    expect(stats["Bound Roles"]?.small).toBe("editor");
    expect(stats["Used By"]?.v).toBe("1");
  });

  it("Role and ClusterRole: classify read-only, write, and destructive verbs", () => {
    const role = makeKubeDetail({
      kind: "Role",
      namespace: "dev",
      object: {
        rules: [{ apiGroups: [""], verbs: ["get", "list", "watch"] }],
      },
    });
    const rStats = byKey(buildHeaderStats(role));
    expect(rStats.Scope?.v).toBe("Namespace");
    expect(rStats["Write Access"]?.v).toBe("Read-only");
    expect(rStats["Write Access"]?.color).toBe("var(--green)");

    const clusterRole = makeKubeDetail({
      kind: "ClusterRole",
      namespace: null,
      object: {
        rules: [{ apiGroups: ["", "apps"], verbs: ["create", "update", "patch", "delete"] }],
      },
    });
    const cStats = byKey(buildHeaderStats(clusterRole));
    expect(cStats.Scope?.v).toBe("Cluster");
    expect(cStats["Write Access"]?.color).toBe("var(--coral)");
    expect(cStats["Write Access"]?.small).toBe("+1 more verbs");
  });

  it("RoleBinding and ClusterRoleBinding: report scope, roleRef, and subjects", () => {
    const rb = makeKubeDetail({
      kind: "RoleBinding",
      namespace: "dev",
      object: {
        roleRef: { kind: "Role", name: "pod-reader" },
        subjects: [{ kind: "ServiceAccount", name: "app" }],
      },
    });
    expect(byKey(buildHeaderStats(rb)).Scope?.v).toBe("Namespace");
    expect(byKey(buildHeaderStats(rb))["Role Ref"]?.v).toBe("pod-reader");

    const crb = makeKubeDetail({
      kind: "ClusterRoleBinding",
      namespace: null,
      object: { roleRef: { kind: "ClusterRole", name: "cluster-admin" }, subjects: [] },
    });
    expect(byKey(buildHeaderStats(crb)).Scope?.v).toBe("Cluster");
    expect(byKey(buildHeaderStats(crb)).Subjects?.small).toBe("none");
  });

  it("Namespace: aggregates inventory counts, services/ingresses, and governance policies", () => {
    const detail = makeKubeDetail({
      kind: "Namespace",
      name: "prod",
      namespace: null,
      object: { status: { phase: "Active" } },
      related: {
        namespaceInventory: [
          makeNamespaceKindCount({ kind: "Deployment", count: 2 }),
          makeNamespaceKindCount({ kind: "Job", count: 1 }),
          makeNamespaceKindCount({ kind: "Pod", count: 5 }),
          makeNamespaceKindCount({ kind: "Service", count: 3 }),
          makeNamespaceKindCount({ kind: "Ingress", count: 1 }),
        ],
        quotas: [{}],
        limitRanges: [{}, {}],
      },
    });

    const stats = byKey(buildHeaderStats(detail));
    expect(stats.Phase?.v).toBe("Active");
    expect(stats.Workloads?.v).toBe("3");
    expect(stats.Pods?.v).toBe("5");
    expect(stats.Services?.v).toBe("3");
    expect(stats.Services?.small).toBe("1 Ingress");
    expect(stats.Quotas?.v).toBe("1 quota · 2 limit");
  });

  it("Node: summarizes readiness, cordon state, roles, allocatable resources, pods, and kubelet", () => {
    const detail = makeKubeDetail({
      kind: "Node",
      namespace: null,
      object: {
        metadata: { labels: { "node-role.kubernetes.io/control-plane": "" } },
        spec: { unschedulable: true },
        status: {
          conditions: [{ type: "Ready", status: "True" }],
          allocatable: { cpu: "4", memory: "8Gi", pods: "110" },
          capacity: { cpu: "4", memory: "8Gi", pods: "110" },
          nodeInfo: { kubeletVersion: "v1.31.0", operatingSystem: "linux", architecture: "arm64" },
        },
      },
      related: { pods: [makeKubeRelatedPod(), makeKubeRelatedPod({ name: "web-1" })] },
    });

    const stats = byKey(buildHeaderStats(detail));
    expect(stats.Status?.small).toBe("cordoned");
    expect(stats.Roles?.v).toBe("control-plane");
    expect(stats["CPU Alloc"]?.v).toBe("4 cpus");
    expect(stats["Mem Alloc"]?.v).toBe("8.0 GiB");
    expect(stats.Pods?.v).toBe("2 / 110");
    expect(stats.Kubelet?.v).toBe("v1.31.0");
    expect(stats.Kubelet?.small).toBe("linux/arm64");
  });

  it("default (CRD): renders Kind, State, Scope, and Age", () => {
    const detail = makeKubeDetail({
      kind: "Certificate",
      apiVersion: "cert-manager.io/v1",
      namespace: "prod",
      object: {
        status: { conditions: [{ type: "Ready", status: "True" }] },
      },
    });

    const stats = byKey(buildHeaderStats(detail));
    expect(stats.Kind?.v).toBe("Certificate");
    expect(stats.Kind?.small).toBe("cert-manager.io/v1");
    expect(stats.Scope?.v).toBe("prod");
    expect(stats.Scope?.small).toBe("namespaced");
    expect(stats.Age?.small).toBe("rv 42");
  });
});
