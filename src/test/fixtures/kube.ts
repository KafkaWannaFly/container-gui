import type {
  KubeBackendHealth,
  KubeConsumer,
  KubeContainer,
  KubeEdge,
  KubeNamespaceKindCount,
  KubeNode,
  KubeObjectDetail,
  KubeObjectRelated,
  KubeRelatedEndpoint,
  KubeRelatedJob,
  KubeRelatedPod,
  KubeRelatedReplicaSet,
  KubeRelatedRoleBinding,
} from "../../types/kubernetes";

export function makeKubeContainer(overrides: Partial<KubeContainer> = {}): KubeContainer {
  return {
    name: "app",
    image: "nginx:1.27",
    ready: true,
    restarts: 0,
    lastRestartAt: null,
    state: "Running",
    ...overrides,
  };
}

export function makeKubeNode(overrides: Partial<KubeNode> = {}): KubeNode {
  const kind = overrides.kind ?? "Pod";
  const namespace = overrides.namespace ?? "default";
  const name = overrides.name ?? "web-0";
  return {
    id: `${kind}/${namespace}/${name}`,
    namespace,
    kind,
    name,
    createdAt: "2026-01-01T00:00:00Z",
    state: "Running",
    ready: 1,
    desired: 1,
    restarts: 0,
    node: "node-1",
    subtitle: null,
    details: [],
    containers: [],
    ...overrides,
  };
}

export function makeKubeEdge(overrides: Partial<KubeEdge> = {}): KubeEdge {
  return {
    from: "Deployment/default/web",
    to: "Pod/default/web-0",
    family: "own",
    mechanism: "ownerReference",
    ...overrides,
  };
}

export function makeEmptyRelated(overrides: Partial<KubeObjectRelated> = {}): KubeObjectRelated {
  return {
    pods: [],
    replicaSets: [],
    jobs: [],
    endpoints: [],
    pvcs: [],
    boundPv: null,
    nodes: [],
    roleBindings: [],
    consumers: [],
    backendHealth: [],
    quotas: [],
    limitRanges: [],
    namespaceInventory: [],
    graphNodes: [],
    graphEdges: [],
    warnings: [],
    ...overrides,
  };
}

export function makeKubeRelatedPod(overrides: Partial<KubeRelatedPod> = {}): KubeRelatedPod {
  return {
    namespace: "default",
    name: "web-0",
    state: "Running",
    ready: 1,
    total: 1,
    restarts: 0,
    node: "node-1",
    ip: "10.244.0.5",
    createdAt: "2026-01-01T00:00:00Z",
    index: null,
    note: null,
    containers: [],
    ...overrides,
  };
}

export function makeKubeRelatedReplicaSet(
  overrides: Partial<KubeRelatedReplicaSet> = {},
): KubeRelatedReplicaSet {
  return {
    name: "web-abc123",
    revision: 1,
    current: true,
    ready: 1,
    desired: 1,
    images: ["nginx:1.27"],
    createdAt: "2026-01-01T00:00:00Z",
    changeCause: null,
    ...overrides,
  };
}

export function makeKubeRelatedJob(overrides: Partial<KubeRelatedJob> = {}): KubeRelatedJob {
  return {
    name: "nightly-1",
    status: "Complete",
    succeeded: 1,
    desired: 1,
    failed: 0,
    active: 0,
    startedAt: "2026-01-01T00:00:00Z",
    completedAt: "2026-01-01T00:01:00Z",
    ...overrides,
  };
}

export function makeKubeRelatedEndpoint(overrides: Partial<KubeRelatedEndpoint> = {}): KubeRelatedEndpoint {
  return {
    address: "10.244.0.5",
    ports: ["80/TCP"],
    ready: true,
    serving: true,
    terminating: false,
    targetKind: "Pod",
    targetNamespace: "default",
    targetName: "web-0",
    node: "node-1",
    zone: "us-east-1a",
    slice: "web-slice-1",
    ...overrides,
  };
}

export function makeKubeConsumer(overrides: Partial<KubeConsumer> = {}): KubeConsumer {
  return {
    kind: "Deployment",
    namespace: "default",
    name: "web",
    mechanism: "envFrom",
    container: "app",
    detail: "envFrom",
    ...overrides,
  };
}

export function makeKubeBackendHealth(overrides: Partial<KubeBackendHealth> = {}): KubeBackendHealth {
  return {
    serviceName: "web",
    exists: true,
    readyEndpoints: 2,
    totalEndpoints: 2,
    ...overrides,
  };
}

export function makeKubeRoleBinding(overrides: Partial<KubeRelatedRoleBinding> = {}): KubeRelatedRoleBinding {
  return {
    kind: "RoleBinding",
    namespace: "default",
    name: "read-pods",
    roleKind: "Role",
    roleName: "pod-reader",
    subjects: [],
    rules: [],
    ...overrides,
  };
}

export function makeNamespaceKindCount(
  overrides: Partial<KubeNamespaceKindCount> = {},
): KubeNamespaceKindCount {
  return {
    kind: "Pod",
    count: 1,
    sampleNames: ["web-0"],
    ...overrides,
  };
}

export interface KubeDetailInput {
  kind: string;
  name?: string;
  namespace?: string | null;
  apiVersion?: string;
  object?: Record<string, unknown>;
  related?: Partial<KubeObjectRelated>;
}

/** Build a minimal valid KubeObjectDetail for stats / overview tests. */
export function makeKubeDetail(input: KubeDetailInput): KubeObjectDetail {
  const name = input.name ?? `test-${input.kind.toLowerCase()}`;
  const namespace = input.namespace === undefined ? "default" : input.namespace;
  const apiVersion = input.apiVersion ?? "v1";
  const baseMeta = {
    name,
    ...(namespace ? { namespace } : {}),
    creationTimestamp: "2026-01-01T00:00:00Z",
    resourceVersion: "42",
  };
  const incomingMeta =
    input.object && typeof input.object.metadata === "object" && input.object.metadata !== null
      ? (input.object.metadata as Record<string, unknown>)
      : {};

  return {
    id: `${input.kind}/${namespace ?? "_cluster"}/${name}`,
    kind: input.kind,
    apiVersion,
    namespace,
    name,
    object: {
      apiVersion,
      kind: input.kind,
      ...input.object,
      metadata: { ...baseMeta, ...incomingMeta },
    },
    events: [],
    childEvents: [],
    related: makeEmptyRelated(input.related),
  };
}
