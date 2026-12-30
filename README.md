# Container GUI

A fast, native desktop app for managing Docker containers, Compose projects,
images, volumes, and Kubernetes workloads. Built with [Tauri 2](https://tauri.app),
React, and [Ant Design](https://ant.design).

![Containers](assets/containers.png)

## Features

### Containers

- Containers grouped by Compose project, with live CPU, memory, and port mappings.
- Start, stop, pause, restart, and remove, one at a time or in batches; rows show a
  spinner while an action runs.
- Container detail tabs: **Info**, **Image**, **Environment**, **Logs** (search,
  level filter, follow, export), **Monitor**, **Files**, and **Exec** (interactive
  terminal).

![Container monitor](assets/monitor.png)

### Compose projects

- One page per project: services, replica scaling, profiles, networks, and mounts.
- Dependency graph showing start order and `depends_on` conditions.
- Aggregated logs, monitoring, and the merged Compose config.

![Compose project](assets/compose-group.png)

### Images

- Images grouped by repository, with tag count, size, and the containers using each one.
- A colored dot shows usage: green if a running container uses the image, amber if
  only stopped containers do, grey if unused.
- Pull, tag, delete, view layer history, and prune unused images.

![Images](assets/images.png)

### Volumes

- A dot shows whether each volume is mounted or orphaned; hover for the container count.
- Volume sizes are measured by Docker, which is slow on large data sets. The list
  loads immediately from the last cached sizes, and a background refresh updates the
  cache and the page when it finishes.
- Volume detail page with Docker-reported size, driver, options, labels, and the
  containers that mount it.
- Volumes in use can't be deleted, and deleting asks for confirmation. Prune removes
  every orphaned volume at once.

![Volumes](assets/volumes.png)

### Kubernetes

- Choose a cluster context from the status bar and a namespace from the filter to see
  its workloads as a relationship graph: Ingress → Service → Deployment, StatefulSet,
  DaemonSet, or Job → Pod, with ConfigMaps, Secrets, and PVCs alongside. The object tree
  beside the graph lists the same objects.
- Pod readiness, restart counts, and pending or failing workloads are visible at a glance.
- Object pages have tabs for the overview, YAML, logs, events, and exec into a container.
  You can also scale or delete an object from there.
- The page reads your kubeconfig and lists every context it finds.

![Kubernetes](assets/kubernetes.png)

## Install

Download the Windows installer from the
[latest release](https://github.com/KafkaWannaFly/container-gui/releases/latest).
You need a running Docker Engine, such as Docker Desktop.

Once installed, the app checks GitHub Releases for a newer version at startup
and can install it in place; you can also check manually under
**Settings → About**.

## Development

Prerequisites: [Node.js](https://nodejs.org) 26 (see `.node-version`) with [pnpm](https://pnpm.io) 12 or later,
[Rust](https://rustup.rs), and Docker.

```sh
pnpm run i        # install frontend and backend dependencies
pnpm run dev      # run with hot reload, dev icons, and the "(Dev)" window title
pnpm run test     # type-check the frontend and run backend tests
pnpm run lint     # lint the frontend (Oxlint) and the backend (Clippy)
pnpm run clean    # remove the Rust `target/` directory and the Vite `dist/` output
pnpm run pub-win  # build the signed Windows NSIS installer with release icons
```

Releases are built by `.github/workflows/release.yml` when the version in
`src-tauri/tauri.conf.json` changes. It signs the updater artifacts with the
`TAURI_SIGNING_PRIVATE_KEY` repository secret and publishes `latest.json`, which
installed apps poll for updates. `pnpm run pub-win` expects the same key at
`~/.tauri/container-gui.key` (override with `TAURI_SIGNING_PRIVATE_KEY`). Keep a
backup of the key: without it, existing installs cannot be updated.

Sample data for manual testing lives in `test-data/` (`compose/` for Docker,
`k8s/` for Kubernetes):

```sh
pnpm run up       # a standalone container plus the `container-gui` Compose project
pnpm run profiles # also enable the `tools` and `ops` profiles
pnpm run down     # remove everything created above
pnpm run k8s-up   # apply the Kubernetes workspace fixtures
pnpm run k8s-down # delete the Kubernetes fixture namespaces
```

### Recommended IDE setup

[VS Code](https://code.visualstudio.com/) with the
[Tauri](https://marketplace.visualstudio.com/items?itemName=tauri-apps.tauri-vscode) and
[rust-analyzer](https://marketplace.visualstudio.com/items?itemName=rust-lang.rust-analyzer) extensions.