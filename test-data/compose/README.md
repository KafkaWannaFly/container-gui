# Compose workspace fixtures

Test data for the Compose group detail page. The whole fixture lives here so
the Compose and Kubernetes test data sit side by side.

| Path | Purpose |
| --- | --- |
| `compose.yaml` | the `container-gui` project: profiles, scaling, healthchecks, volumes, a bind mount and an exited service |
| `compose.override.yaml` | merged after the base file; changes the Postgres port and one service's `LOG_LEVEL` |
| `compose.orphan.yaml` | adds a `legacy` service used to create an orphaned group member |
| `.env` | interpolation-only fake secrets (`POSTGRES_PASSWORD`, `JWT_SIGNING_KEY`) |
| `fixtures/` | read-only bind mount for the `api` container |
| `backups/` | host output directory for the `pgbackup` profile |

## Commands

```sh
pnpm run up        # baseline: compose.yaml + compose.override.yaml
pnpm run profiles  # baseline + tools/ops profiles
pnpm run orphan    # leaves a `legacy` container outside the active project
pnpm run down      # remove containers, volumes and the cgui-edge network
```

Compose is always invoked with an explicit `--env-file` and both compose files,
so the fixture is independent of the current working directory. Project name is
pinned to `container-gui`.
