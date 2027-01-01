# Container GUI Agent Guide

## Scope and Entry Points

- This is one Tauri 2 desktop app (Windows is the only fully supported platform; macOS and Linux have placeholders): React 19/Vite frontend in `src/` and Rust/Docker backend in `src-tauri/`; it is not a workspace.
- The frontend starts at `src/main.tsx`; `src/App.tsx` provides Ant Design, React Query, and hash routes. App-wide Docker event invalidation is installed by `src/layouts/MainLayout.tsx` via `useDockerEvents`.
- Rust plugins and the complete Tauri command registration live in `src-tauri/src/lib.rs`; its `setup` calls the composition root in `src-tauri/src/app/bootstrap.rs`. Keep `src-tauri/src/main.rs` as the thin launcher.

## Rust Architecture (n-layer, IoC)

- Layers, top to bottom; a layer only calls the layer(s) below it:
  - `commands/` — controllers. Thin `#[tauri::command]` handlers that take `State<'_, AppState>` and call one service method. No business logic, defaults, engine, database, or file access.
  - `services/` — business layer. One module per service: an `I…Service` trait plus its implementation (`services/<name>.rs`, or `services/<name>/{mod.rs,<name>_service.rs}` when it needs helpers; name the implementation file after its main type, never a generic `service.rs`). Engine and infrastructure code are services too, and other services may depend on them:
    - `services/engine/` — engine gateway (`IEngineConnector`, `IEngine`, and per-resource `IContainerGateway`, `IImageGateway`, `IVolumeGateway`, `IExecGateway`, `ISystemGateway`, `IEventSource`). `services/engine/docker/` is the Docker adapter and the **only** code that may import `bollard`; it maps wire types into the engine-neutral records in `models/engine.rs`. A new engine (e.g. Podman) adds a sibling adapter implementing the same traits; services must not change.
    - `services/session/` — `IEngineSession` holds the active `Arc<dyn IEngine>`; call `session.engine().await?` (errors with `NotConnected`) instead of reaching for a client.
    - `services/infrastructure/` — side effects: `IEventPublisher` (Tauri events), `IEventSink<T>` (implemented for `tauri::ipc::Channel<T>`), `IFileWriter` (user-chosen paths), `IComposeRunner` (`docker compose`/`wsl.exe`). Only this module may use `tauri::AppHandle`, `tauri::ipc::Channel`, `tokio::process`, or write user files.
    - `services/workers/` — long-running loops (engine events, metrics collector) started once by bootstrap.
  - `repositories/` — data access only, never calls services. `sqlite/` (the only code that may import `sqlx`), `memory/` (process-lifetime state such as metrics series, stream cancel handles, exec stdin handles), `fs/` (`~/.docker` contexts, kubeconfig files), `registry/` (WSL distro registration under the per-user Lxss key). Traits are declared in `repositories/mod.rs`.
  - `models/` — `dto.rs` (IPC payloads) and `engine.rs` (engine-neutral records) shared by all layers.
- Inversion of control: every dependency is an `Arc<dyn ITrait>` field, never a concrete type. Traits are always prefixed with `I` (`IVolumeService`, `IVolumeSizeRepository`); implementations use concrete names (`VolumeService`, `SqliteVolumeSizeRepository`, `DockerEngine`). Async traits use `#[async_trait]` so they stay object-safe.
- Construction: every service and repository uses a `bon` builder (`#[derive(bon::Builder)]`, `#[builder(skip)]` for internal state, or `#[bon] impl … #[builder] fn new` when construction needs logic). `app/bootstrap.rs` is the only place that names concrete implementations; it builds each instance exactly once, in dependency order, and injects it. No globals or `static` caches.
- `app/state.rs` `AppState` exposes only the services commands need, as `Arc<dyn I…Service>`.
- Tests use fakes injected through the same builders; `services/testing.rs` provides `FakeSession` and `FakeEngine`.

## Multi-platform

- `models/platform.rs` `HostPlatform` is the OS switch. Per-OS behavior goes behind an `I…` trait with one implementation per OS, picked in `app/bootstrap.rs` (`IEnvironmentService`, `IEngineInstaller`). All implementations compile on every OS; keep `#[cfg]` for OS-only APIs (registry, WebView2, process creation flags).
- Unwritten macOS/Linux features return `AppError::NotImplemented`. Never use `todo!()`/`unimplemented!()`: release builds use `panic = "abort"`.
- Platform-specific Tauri config goes in `src-tauri/tauri.{windows,macos,linux}.conf.json`. They are JSON Merge Patches, so arrays (such as `app.windows`) are replaced whole.
- The frontend reads the OS only through `src/lib/platform.ts`.

## Commands

- Install both dependency sets with `pnpm run i` (`pnpm install` and `cargo fetch` run in parallel).
- Run the desktop app with `pnpm run dev`; it uses `src-tauri/tauri.dev.conf.json`, the dev icons/title, and Vite port `1420` (`strictPort`). `pnpm run dev:web` starts only Vite.
- Use `pnpm run test` for the repository test target: it runs `pnpm build` plus Vitest (`vitest run`) and `cargo test --manifest-path src-tauri/Cargo.toml --lib`, in parallel. `pnpm run test:front` runs only the frontend build and Vitest.
- Frontend tests use Vitest (`vitest.config.ts`) with two projects: `unit` runs `src/**/*.test.ts` and `e2e/**/*.test.ts` in Node, `browser` runs `src/**/*.browser.test.tsx` in Playwright Chromium via `vitest-browser-react`. Mock Tauri IPC with `@tauri-apps/api/mocks`. Run one with `pnpm test:unit` or `pnpm test:browser`; first-time setup needs `pnpm exec playwright install chromium`.
- Frontend test helpers live under `src/test/`: use `src/test/render.tsx` (`renderWithProviders`, `createTestQueryClient`), `src/test/ipc.ts` (`setupIpcMock`, `createChannelDriver`), `src/test/stores.ts`, and `src/test/fixtures/` (`docker.ts`, `kube.ts`) instead of creating new per-test wrappers or fixture builders.
- `pnpm run e2e` runs the Playwright suite in `e2e/` against a real Docker engine and a debug build of the app; `pnpm run e2e-k8s` opts in to the Kubernetes specs against a real minikube cluster (reached via Windows `kubectl` first, then WSL `kubectl`). Both are local-only (not in CI). See `e2e/README.md` for setup/troubleshooting details and `E2E Fixtures and Conventions` below.
- Focused checks: `pnpm build`, `pnpm exec vitest run`, `pnpm run lint:front`, `cargo test --manifest-path src-tauri/Cargo.toml --lib <test-filter>`, and `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings`.
- Run `pnpm run lint` before completing cross-stack work; it runs Oxlint, Stylelint and Clippy with warnings treated as errors. Format both sides with `pnpm run fm`. `pnpm run clean` removes the Rust `target/` directory and the Vite `dist/` output.
- Docker fixture commands (`scripts/tasks.mjs`): use `pnpm run up`, `pnpm run profiles`, `pnpm run orphan`, and `pnpm run down` by hand only for Docker-backed manual testing; e2e setup/teardown also calls `up`/`down` via `e2e/docker.ts`. `up` creates the `cgui-edge` network, the standalone `cgui-sample-bare` container (`docker run`), and the fixed-name `container-gui` Compose project in `test-data/compose/compose.yaml`; `down` removes those containers, the Compose volumes, and `cgui-edge`.

## E2E Fixtures and Conventions

- **How Playwright e2e runs** (`e2e/playwright.config.ts`, `e2e/global-setup.ts`, `e2e/global-teardown.ts`): builds a debug Tauri binary with `e2e/tauri.e2e.conf.json` (isolated identifier `com.containergui.desktop.e2e`, separate app data/DB), launches it with WebView2 CDP enabled, and attaches over CDP (`appPage`, `navigateToSection` in `e2e/fixtures.ts`; default timeout 60s). It never mocks IPC and does not seed from JSON. `workers: 1` means all specs share one page and one app session, so in-memory Zustand stores persist across tests: reset shared filters/stores (pattern in `e2e/logs.ts`) and restore state mutated during a test.
- **`test-data/` roles**: `test-data/compose/` and `test-data/k8s/` seed **live Docker and Kubernetes engines** (shared with manual `scripts/tasks.mjs` commands). `test-data/ipc/` is golden DTO JSON for Rust contract tests (`contract_fixtures.rs`), `src/services/ipcContract.test.ts`, and Vitest mocked-IPC tests only — Playwright e2e never uses it.
- **Docker fixtures** (`e2e/docker.ts`): `global-setup` runs `resetDockerFixture` (`pnpm run down` then `pnpm run up`) and waits for `EXPECTED_RUNNING` in `e2e/global-setup.ts`; teardown runs `pnpm run down` after re-checking the daemon ID. Non-socket Docker endpoints must be reached by `wsl.exe -- docker` with the same daemon ID (otherwise setup refuses to touch fixtures), and Compose then runs via `wsl.exe` so bind mounts resolve. The baseline is the `container-gui` compose containers from `compose.yaml` (8 containers: `api` and `worker` loop logs, `cgui-flaky` exits 1) plus standalone `cgui-sample-bare`, `cgui-edge`, and named volumes. Compose runs with `-f test-data/compose/compose.yaml` only (`compose.override.yaml` is not merged by `scripts/tasks.mjs`; `compose.orphan.yaml` and `tools`/`ops` profiles run only via `orphan`/`profiles`). The host daemon may also have unrelated containers (e.g. a `minikube` node container), so scope to compose fixtures rather than assuming `Docker only` selects only fixtures.
- **Kubernetes fixtures** (`e2e/k8s.ts`, only with `E2E_K8S=1` / `pnpm run e2e-k8s`): `ensureK8sCluster` verifies profile `K8S_PROFILE` (default `minikube`) by its node label `minikube.k8s.io/name` (Windows `kubectl` first, then WSL `kubectl`), and fixture `kubectl` calls are pinned with `--context`. Setup deletes `K8S_FIXTURE_NAMESPACES` and waits for full deletion, applies `test-data/k8s` (`kubectl apply -f`), then waits on `EXPECTED_DEPLOYMENTS` rollouts and `EXPECTED_PODS` readiness; teardown deletes those namespaces. **Adding or removing a fixture namespace, Deployment, or required Pod in `test-data/k8s/` requires updating `K8S_FIXTURE_NAMESPACES`, `EXPECTED_DEPLOYMENTS`, and `EXPECTED_PODS` in `e2e/k8s.ts` and `K8S_NAMESPACES` in `scripts/tasks.mjs`.** Specs connect via `ensureKubeConnected` and scope namespaces via `selectSingleNamespace` (`e2e/k8s.ts`).
- **K8s spec naming gate**: without `E2E_K8S=1`, `playwright.config.ts` ignores `**/06-kubernetes*.spec.ts` so no `kubectl`/`minikube` setup runs. Name any Kubernetes-dependent spec `06-kubernetes-*.spec.ts` (e.g. `06-kubernetes-logs.spec.ts`); Docker-only specs use other prefixes (e.g. `03-logs.spec.ts`).
- **Fixture/build env flags**: `E2E_K8S=1` (enable K8s), `K8S_PROFILE` (default `minikube`), `E2E_SKIP_BUILD=1` (reuse `src-tauri/target/e2e/debug/container-gui.exe`), `E2E_SKIP_FIXTURE=1` (reuse running fixtures; skips fixture reset and teardown but still waits for readiness), `E2E_KEEP_FIXTURE=1` (skip fixture teardown only), `E2E_CDP_PORT` (default `9333`).

## Frontend and IPC Contract

- Use `src/services/tauriApi.ts` as the frontend boundary to Rust. Add/update its Zod schema validation and typed wrapper when changing a command; do not invoke commands ad hoc from pages.
- For a new Tauri command: add the method to the service trait and implementation (and any gateway/repository trait it needs), wire new instances in `app/bootstrap.rs`, add the thin handler under `src-tauri/src/commands/`, export its module from `commands/mod.rs`, and register it in `tauri::generate_handler![]` in `lib.rs`. Keep frontend argument names camelCase; Tauri maps them to Rust snake_case parameters.
- Streaming commands use Tauri `Channel` objects, passed to services as `Arc<dyn IEventSink<T>>`, and must have cancellation/lifecycle handling through `IStreamRegistry`; the shared `openStream` wrapper cancels with `stop_stream` using a unique stream ID.
- Keep React Query cache keys centralized in `src/lib/queryClient.ts`; extend `useDockerEvents` when Docker changes must invalidate newly cached data.
- Rust↔Zod drift is caught by golden fixtures in `test-data/ipc/`, generated by `src-tauri/src/models/contract_fixtures.rs` and checked by `src/services/ipcContract.test.ts` (which also fails on keys Rust sends that Zod would silently strip). When adding or changing a serialized DTO, update `contract_fixtures.rs` (and `IPC_SCHEMAS` in `ipcContract.test.ts` for a new DTO), regenerate with `$env:UPDATE_IPC_FIXTURES="1"; cargo test --manifest-path src-tauri/Cargo.toml --lib contract_fixtures`, then run `pnpm run test`.
- Shared or persisted client state lives in `src/stores/` as small Zustand stores. Keep server data in React Query and page-local UI state in `useState`; validate persisted values with Zod through `stores/persist.ts`.

## Styles

- Plain CSS in `src/styles/`, loaded only through `src/styles/index.css`. It declares the layers `reset, antd, base, features, themes` (antd joins through `<StyleProvider layer>` in `App.tsx`): a later layer wins whatever the specificity, and within a layer the later import wins. Import every stylesheet there with a `layer(...)`, never from components, because unlayered CSS beats all layers and `!important` rules rank in reverse layer order.
- Reuse `.panel` (framed code, log, terminal and file views) and `.truncate` (one-line ellipsis), and use CSS variables (`--bg-*`, `--text-primary`/`--text-secondary`/`--text-*` size vars, `--accent`, `--radius-*`, or palette vars like `--graphite`) instead of literal colors or radii. Palette and font vars are written from `AppTheme` by `applyThemeToDocument` (`main.tsx` pre-mount, `ThemeEffects` on change), and `--radius-sm`…`--radius-xl` come from `AppTheme.radii` (also fed to AntD via `buildAntdTheme`); do not hardcode palette, font, or radius-scale defaults in `base.css`.
- `src/styles/styles.test.ts` fails on unused classes; add names built at runtime (such as `g-${level}`) to its exception list.
- Put a rule in its feature file (`shared.css` for classes used across features, `themes/<theme-id>.css` for theme overrides). Class names are global, so keep the feature prefix (`k8s-`, `fs-`, `lg-`, `g-`, `cmd-palette-`).

## Data, Configuration, and Release Gotchas

- SQLx: one pool, one database file (`app-data/app.db`), one migrator. The pool is opened by `app/bootstrap.rs` via `repositories/sqlite/pool.rs`; SQLite repositories (`SqliteMetricsHistoryRepository`, `SqliteVolumeSizeRepository`) are built there and receive a clone of the pool. Repositories must not open their own pool. Migrations are in `src-tauri/migrations/` and are embedded at compile time; `src-tauri/build.rs` must watch that directory.
- The app opens persistent SQLite data under the Tauri app-data directory and falls back to in-memory databases if that directory cannot be used. Do not assume cache/history persistence in tests or runtime error paths.
- `src-tauri/capabilities/default.json` is the permission source of truth. Add capability permissions when adding a Tauri plugin/API that needs them.
- `pnpm run pub-win` builds the NSIS installer and signs updater artifacts. It expects `TAURI_SIGNING_PRIVATE_KEY` or `~/.tauri/container-gui.key`; never replace or generate the release signing key casually, because installed versions require the same key for updates.
- Version bumps: update the version in `package.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock` (the `container-gui` package entry), and `src-tauri/tauri.conf.json`, then keep them in sync.
- `.github/workflows/release.yml` runs on every push to `main` that changes `src-tauri/tauri.conf.json`. If the version is not yet released, it creates the `v<version>` tag on that commit and publishes a GitHub release. Land version bumps through a reviewed PR merge, never a direct push to `main`, and only bump when the release should go out.

## Formatting

- Oxlint and Oxfmt include `src/**`, `scripts/**/*.mjs`, `e2e/**`, `vite.config.ts`, and TypeScript configs. Oxfmt uses two spaces, LF, double quotes, semicolons, trailing commas, and a 110-column line width; Rust uses `cargo +nightly fmt` (four spaces, `StdExternalCrate` import grouping, and `Module` import granularity).
- The repository-local `opencode.json` provides the Ant Design MCP server. Use it for current Ant Design component/API work.
