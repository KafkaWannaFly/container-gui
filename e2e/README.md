# End-to-End Tests (`e2e/`)

Local-only Playwright end-to-end suite that drives a real debug build of the Container GUI Tauri desktop app against a real Docker engine by attaching to WebView2 over the Chrome DevTools Protocol (CDP).

## Prerequisites

- Windows with WebView2 Runtime installed (included with Windows 11 / Edge).
- A running Docker-compatible engine with Linux containers (Docker Desktop or the backend-only engine). Verify with `docker info`.
- `make` available in `PATH` (used to run `make up` / `make down` for the Compose fixture).
- Dependencies installed (`make i`).
  - `pnpm exec playwright install chromium` is **not** needed for this suite because Playwright attaches to the app's own WebView2 via `chromium.connectOverCDP(...)`.
- **Optional (Kubernetes suite, `make e2e-k8s`)**:
  - A running local Kubernetes cluster — typically `minikube` in WSL (`wsl.exe -- minikube start -p minikube`).
  - `kubectl` available on Windows `PATH` (or inside WSL when minikube runs in WSL).
  - Refresh the kubeconfig context after restarting minikube with `make k8s-context` (or `wsl.exe -- minikube update-context -p minikube` if the profile lives in WSL).

## How to run

```pwsh
make e2e
```

(or `pnpm e2e`)

To also run the opt-in Kubernetes specs against a real cluster:

```pwsh
make e2e-k8s
```

(or `$env:E2E_K8S="1"; pnpm e2e`)

What happens:

1. **Global setup (`e2e/global-setup.ts`)**:
   - Checks that `docker info` succeeds.
   - When `E2E_K8S=1`, looks for a reachable `K8S_PROFILE` context whose node carries the `minikube.k8s.io/name` label (Windows `kubectl` after `make k8s-context`, then WSL after `minikube update-context`), pins every `kubectl` call to it, fails fast if neither has it, resets and applies the Kubernetes fixtures (`test-data/k8s`), and waits for fixture Deployments and Pods to be ready.
   - Builds a debug Tauri binary with `e2e/tauri.e2e.conf.json` (`pnpm tauri build --debug --no-bundle --config e2e/tauri.e2e.conf.json`), which embeds `dist/` and uses a separate identifier (`com.containergui.desktop.e2e`) so your real app data is untouched.
   - Resets and starts the Docker fixture (`make down` then `make up`) and waits until the fixture containers are running. Before removing anything it verifies the target: a non-socket Docker endpoint is only accepted when `wsl.exe -- docker` reaches the same daemon ID.
   - Launches `src-tauri/target/e2e/debug/container-gui.exe` with `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=<port>` and waits for `http://127.0.0.1:<port>/json/version`.
2. **Specs (`e2e/*.spec.ts`)**:
   - Connect to WebView2 over CDP (`workers: 1`, sequential) and exercise the app UI against live Docker data (and Kubernetes data when `E2E_K8S=1`).
   - Without `E2E_K8S=1`, `06-kubernetes*.spec.ts` files are not collected and no `kubectl`/`minikube` commands run.
3. **Global teardown (`e2e/global-teardown.ts`)**:
   - Stops only the launched app process tree (`taskkill /PID <pid> /T /F`).
   - Tears down the Docker fixture (`make down`) after re-checking the daemon ID, and when `E2E_K8S=1`, deletes the Kubernetes fixture namespaces from the verified minikube context.

## Environment variables

| Variable             | Default    | Effect                                                                                                            |
| -------------------- | ---------- | ----------------------------------------------------------------------------------------------------------------- |
| `E2E_K8S=1`          | unset      | Opt in to Kubernetes setup, teardown, and `06-kubernetes*.spec.ts` specs (set automatically by `make e2e-k8s`).   |
| `K8S_PROFILE`        | `minikube` | Minikube profile (and context) name the Kubernetes suite is restricted to when `E2E_K8S=1`.                       |
| `E2E_SKIP_BUILD=1`   | unset      | Skip `pnpm tauri build --debug --no-bundle` when `src-tauri/target/e2e/debug/container-gui.exe` is already fresh. |
| `E2E_KEEP_FIXTURE=1` | unset      | Skip `make down` (and `k8s-down`) during teardown so fixtures stay up for inspection or fast reruns.              |
| `E2E_SKIP_FIXTURE=1` | unset      | Skip fixture reset/apply in setup and teardown (reuses already-running Docker and Kubernetes fixtures).           |
| `E2E_CDP_PORT`       | `9333`     | Local TCP port used for WebView2 remote debugging.                                                                |

Example fast iteration loop after the first run:

```pwsh
$env:E2E_SKIP_BUILD="1"
$env:E2E_SKIP_FIXTURE="1"
make e2e-k8s
```

## Troubleshooting

- **Timed out waiting for WebView2 CDP**:
  - Ensure no other process is bound to port `9333` (or set `E2E_CDP_PORT`).
  - Ensure the binary was built with `e2e/tauri.e2e.conf.json` (which clears `additionalBrowserArgs` so WebView2 honors `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS`). If you reused a binary built without it, rebuild without `E2E_SKIP_BUILD=1`.
- **Docker engine not reachable**:
  - Start Docker Desktop or your WSL Docker engine and verify `docker info` succeeds.
- **Kubernetes cluster not reachable / stale kubeconfig port (`connection refused`)**:
  - When minikube runs inside WSL, its published API server port changes on every start, leaving Windows `~/.kube/config` pointing at the old port.
  - Ensure minikube is running (`wsl.exe -- minikube status -p minikube`, or start it with `wsl.exe -- minikube start -p minikube`).
  - Refresh the context with `make k8s-context` (or `wsl.exe -- minikube update-context -p minikube` if the profile lives in WSL).
- **`Refusing to touch Docker fixtures`**:
  - Windows `docker` and `wsl.exe -- docker` point at different engines. Compare `docker info --format '{{.ID}}'` on both sides and switch to a local context.
- **Fixture containers fail to start**:
  - Check for port conflicts on `18080`, `18443`, or `18025` (used by `test-data/compose/compose.yaml`), or run `make down` and retry.
- **Reports & traces**:
  - HTML report is written to `e2e/.output/playwright-report/`.
  - Failure traces/screenshots are saved under `e2e/.output/test-results/`.
