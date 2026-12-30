# Kubernetes workspace fixtures

Test data for the Kubernetes tree + graph page. Five namespaces cover the
smallest possible scope, the normal case, and a deliberately dense/degraded
cluster, using tiny images so a run is cheap.

| Namespace      | Scope        | What it exercises |
| -------------- | ------------ | ----------------- |
| `cgui-empty`   | empty        | namespace with no objects at all |
| `cgui-orphans` | orphan-only  | bare Pods (no workload owner), multi-container Pod, Service selector |
| `cgui-minimal` | small        | one Deployment + Service + ConfigMap |
| `cgui-standard`| normal       | Ingress (with TLS) → Services → Deployments/StatefulSet → Pods → Config/Secret/PVC/ServiceAccount; NodePort, headless and ExternalName Services; completed Job; unschedulable Pod; HPA, NetworkPolicy, PodDisruptionBudget, Role, RoleBinding, ResourceQuota, LimitRange |
| `cgui-busy`    | dense        | many Deployments/StatefulSets (incl. `volumeClaimTemplates`)/DaemonSet/standalone ReplicaSet/Jobs (incl. Indexed)/CronJobs (active + suspended), multi-container + init + projected-volume + probed Pods, scaled-to-zero workload, ImagePullBackOff, CrashLoopBackOff, Pending PVC, immutable ConfigMap, `imagePullSecrets`, empty Service, missing Ingress backend, multi-metric HPA with behavior, four NetworkPolicy styles (incl. `ipBlock`/`namespaceSelector`), PodDisruptionBudget, Role and RoleBinding |

## Apply

```sh
pnpm run k8s-up
# or
kubectl apply -f test-data/k8s
```

If minikube runs inside WSL, its published API port changes every time it
starts, which leaves the Windows kubeconfig pointing at the old port and makes
`kubectl` (and `pnpm run k8s-up`) fail with "connection refused". Refresh the
context first:

```sh
pnpm run k8s-context
```

Then open **Kubernetes** in the app and pick a namespace. `cgui-standard` and
`cgui-busy` are the useful ones for the tree/graph; `cgui-empty` and
`cgui-orphans` exercise the empty and no-workload states.

## Remove

```sh
pnpm run k8s-down
# or
kubectl delete namespace cgui-empty cgui-orphans cgui-minimal cgui-standard cgui-busy
```

## Images

- `registry.k8s.io/pause:3.9` for long-running app containers (tiny, usually
  already cached by minikube/kind).
- `busybox:1.36` for init containers, probe demos, Jobs and the CrashLoopBackOff
  workload (a few MB).
- `registry.invalid/cgui/missing:1.0` is intentionally unresolvable, for the
  ImagePullBackOff case.
- `api-tls` in `cgui-standard` is a throwaway self-signed certificate valid for
  10 years and covering both `cgui.test` and `shop.cgui.test`; it exists only
  to exercise a `kubernetes.io/tls` Secret with the `shop.cgui.test` Ingress
  host.

## Intentional non-happy states

These are here on purpose; they make the tree/graph warning states visible.

- `cgui-standard/pod pending-large` and `cgui-busy/pod pending-large` request
  100 CPUs and stay Pending.
- `cgui-busy/deployment broken-image` never pulls its image.
- `cgui-busy/deployment crashloop` exits immediately and accumulates restarts.
- `cgui-busy/pvc archive-data` asks for a non-existent storage class and stays
  Pending.
- `cgui-busy/service media` selects no Pods (`0/0` endpoints).
- `cgui-busy/ingress public` has a `/missing` path pointing at a Service that
  does not exist, so that edge is omitted.
- `cgui-busy/cronjob nightly` creates a small Job roughly once a minute; its
  Job and Pod appear in the workspace once it runs.
- `cgui-busy/cronjob weekly-audit` has `suspend: true` so the Suspended state
  can be inspected without spawning Jobs.
- `cgui-busy/replicaset legacy-worker` is intentionally standalone (no
  Deployment owner) so standalone ReplicaSet handling is exercised.
- HPAs need `metrics-server` to report useful current metrics; without it the
  HPA objects still render with their configured range.
- `cgui-standard/pg` and `cgui-busy/db`/`cache`/`queue` use the cluster's default
  StorageClass. On a cluster without one their Pods stay Pending, which is
  still a valid workspace state.
