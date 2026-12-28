# End-to-End Tests (`e2e/`)

Local-only Playwright end-to-end suite that drives a real debug build of the Container GUI Tauri desktop app against a real Docker engine by attaching to WebView2 over the Chrome DevTools Protocol (CDP).

## Prerequisites

- Windows with WebView2 Runtime installed (included with Windows 11 / Edge).
- A running Docker-compatible engine with Linux containers (Docker Desktop or the backend-only engine). Verify with `docker info`.
- `make` available in `PATH` (used to run `make up` / `make down` for the Compose fixture).
- Dependencies installed (`make i`).
  - `pnpm exec playwright install chromium` is **not** needed for this suite because Playwright attaches to the app's own WebView2 via `chromium.connectOverCDP(...)`.

## How to run

```pwsh
make e2e
```

(or `pnpm e2e`)

What happens:

1. **Global setup (`e2e/global-setup.ts`)**:
   - Checks that `docker info` succeeds.
   - Builds a debug Tauri binary with `e2e/tauri.e2e.conf.json` (`pnpm tauri build --debug --no-bundle --config e2e/tauri.e2e.conf.json`), which embeds `dist/` and uses a separate identifier (`com.containergui.desktop.e2e`) so your real app data is untouched.
   - Resets and starts the Docker fixture (`make down` then `make up`) and waits until the fixture containers are running.
   - Launches `src-tauri/target/debug/container-gui.exe` with `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=<port>` and waits for `http://127.0.0.1:<port>/json/version`.
2. **Specs (`e2e/*.spec.ts`)**:
   - Connect to WebView2 over CDP (`workers: 1`, sequential) and exercise the app UI against live Docker data.
3. **Global teardown (`e2e/global-teardown.ts`)**:
   - Stops only the launched app process tree (`taskkill /PID <pid> /T /F`).
   - Tears down the Docker fixture (`make down`).

## Environment variables

| Variable             | Default | Effect                                                                                                        |
| -------------------- | ------- | ------------------------------------------------------------------------------------------------------------- |
| `E2E_SKIP_BUILD=1`   | unset   | Skip `pnpm tauri build --debug --no-bundle` when `src-tauri/target/debug/container-gui.exe` is already fresh. |
| `E2E_KEEP_FIXTURE=1` | unset   | Skip `make down` during teardown so the Docker fixture stays up for inspection or fast reruns.                |
| `E2E_SKIP_FIXTURE=1` | unset   | Skip both `make down`/`make up` in setup and `make down` in teardown (reuses an already-running fixture).     |
| `E2E_CDP_PORT`       | `9333`  | Local TCP port used for WebView2 remote debugging.                                                            |

Example fast iteration loop after the first run:

```pwsh
$env:E2E_SKIP_BUILD="1"
$env:E2E_SKIP_FIXTURE="1"
make e2e
```

## Troubleshooting

- **Timed out waiting for WebView2 CDP**:
  - Ensure no other process is bound to port `9333` (or set `E2E_CDP_PORT`).
  - Ensure the binary was built with `e2e/tauri.e2e.conf.json` (which clears `additionalBrowserArgs` so WebView2 honors `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS`). If you reused a binary built without it, rebuild without `E2E_SKIP_BUILD=1`.
- **Docker engine not reachable**:
  - Start Docker Desktop or your WSL Docker engine and verify `docker info` succeeds.
- **Fixture containers fail to start**:
  - Check for port conflicts on `18080`, `18443`, or `18025` (used by `test-data/compose/compose.yaml`), or run `make down` and retry.
- **Reports & traces**:
  - HTML report is written to `e2e/.output/playwright-report/`.
  - Failure traces/screenshots are saved under `e2e/.output/test-results/`.
