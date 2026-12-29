# Container GUI — frontend is pnpm/Vite, backend is Tauri/cargo.
# Parallel targets recurse with `make -j2` rather than shell backgrounding, so
# they work under cmd.exe (PowerShell) as well as sh. `-Otarget` keeps each
# side's output in one block instead of interleaving it; a failure on either
# side fails the parent target.

.PHONY: i i-front i-back dev pub-win test test-front test-back e2e e2e-k8s clean clean-front clean-back up profiles orphan down k8s-context k8s-up k8s-down fm fm-front fm-back lint lint-front lint-back

PAR := $(MAKE) -j2 -Otarget --no-print-directory
K8S_PROFILE ?= minikube

# Compose fixtures live together under test-data/compose; keep the .env
# interpolation explicit so commands work no matter where make is invoked.
COMPOSE_ENV := test-data/compose/.env
COMPOSE_BASE := test-data/compose/compose.yaml
COMPOSE_CMD := docker compose --env-file $(COMPOSE_ENV) -f $(COMPOSE_BASE)

# Clearing MAKEFLAGS per cargo target hides Make's jobserver from cargo, which
# would otherwise warn that it is ignoring the inherited `-j`.
i-back test-back clean-back fm-back lint-back: MAKEFLAGS =

## Install frontend and backend dependencies in parallel.
i:
	@$(PAR) i-front i-back
i-front:
	pnpm install
i-back:
	cargo fetch --manifest-path src-tauri/Cargo.toml

check:
	cargo check --manifest-path src-tauri/Cargo.toml

## Remove build artifacts: the Rust `target/` directory and the Vite `dist/` output.
## Note: `cargo clean` also deletes `target/release/bundle`, so copy the NSIS
## installer out first if you still need it.
clean:
	@$(PAR) clean-front clean-back
clean-front:
	node -e "require('fs').rmSync('dist',{recursive:true,force:true})"
clean-back:
	cargo clean --manifest-path src-tauri/Cargo.toml

## Start the Tauri app with dev icons and title (runs Vite + the Rust shell).
dev:
	pnpm tauri:dev

## Build the Windows NSIS installer with the default release icons and title.
## Updater artifacts are signed with the key from `pnpm tauri signer generate`.
pub-win: export TAURI_SIGNING_PRIVATE_KEY ?= $(or $(USERPROFILE),$(HOME))/.tauri/container-gui.key
pub-win: export TAURI_SIGNING_PRIVATE_KEY_PASSWORD ?=
pub-win:
	pnpm tauri build --bundles nsis

## Create the sample containers: one bare, plus the `container-gui` compose
## project (a compose group with profiles, scaling, healthchecks and volumes).
up:
	-docker network create cgui-edge
	docker run -d --name cgui-sample-bare alpine sleep infinity
	$(COMPOSE_CMD) up -d

## Same group with the tools + ops profiles enabled.
profiles:
	-docker network create cgui-edge
	$(COMPOSE_CMD) --profile tools --profile ops up -d

## Leave a container that no longer belongs to the group (orphan).
orphan:
	$(COMPOSE_CMD) -f test-data/compose/compose.orphan.yaml up -d legacy
	$(COMPOSE_CMD) up -d

## Remove the sample containers, volumes and the external network created by `up`.
down:
	-docker rm -f cgui-sample-bare
	-$(COMPOSE_CMD) --profile tools --profile ops down -v --remove-orphans
	-docker network rm cgui-edge

## Point the Windows kubeconfig at a minikube profile running inside WSL.
## Its published API port changes on every start, so the context goes stale
## and kubectl (and `make k8s-up`) starts failing with connection refused.
k8s-context:
	minikube update-context -p $(K8S_PROFILE)

## Apply the Kubernetes workspace fixtures (empty, orphan, minimal, standard, busy).
k8s-up:
	kubectl apply -f test-data/k8s

## Delete the Kubernetes workspace fixture namespaces.
k8s-down:
	-kubectl delete namespace cgui-empty cgui-orphans cgui-minimal cgui-standard cgui-busy --wait=false

## Type-check/build the frontend, run Vitest, and run backend tests in parallel.
test:
	@$(PAR) test-front test-back
test-front:
	pnpm build
	pnpm test
test-back:
	cargo test --manifest-path src-tauri/Cargo.toml --lib

## End-to-end tests against the real Docker engine (local only). Starts the
## `make up` fixture, launches a debug build, and drives it with Playwright over CDP.
e2e:
	pnpm e2e

## End-to-end tests against Docker plus a real Kubernetes cluster (minikube in WSL).
e2e-k8s: export E2E_K8S := 1
e2e-k8s:
	pnpm e2e

## Format frontend (Oxfmt) and backend (rustfmt) in parallel.
fm:
	@$(PAR) fm-front fm-back
fm-front:
	pnpm format
fm-back:
	cargo +nightly fmt --manifest-path src-tauri/Cargo.toml

## Lint frontend (Oxlint, Stylelint) and backend (clippy, warnings as errors) in parallel.
lint:
	@$(PAR) lint-front lint-back
lint-front:
	pnpm lint
lint-back:
	cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
