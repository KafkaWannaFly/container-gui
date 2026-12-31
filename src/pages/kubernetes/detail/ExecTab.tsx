import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import { Alert, Button, Empty, Select, Tooltip } from "antd";
import { useEffect, useMemo, useRef, useState } from "react";
import { AppErrorBoundary } from "../../../components/boundaries";
import {
  CopyOutlined,
  DisconnectOutlined,
  EnterOutlined,
  FileTextOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  ReloadOutlined,
  SearchOutlined,
} from "../../../components/icons";
import { CopyButton, Mono, SearchInput, StateDot, useSearch } from "../../../components/ui";
import { usePageCommands } from "../../../hooks/usePageCommands";
import { buildTermTheme } from "../../../lib/termTheme";
import { type ExecSession, startKubeExec } from "../../../services/tauriApi";
import { useAppearanceStore } from "../../../stores/appearanceStore";
import { useExecPreferences } from "../../../stores/preferencesStore";
import { getTheme } from "../../../theme/antdTheme";
import { kubectlCommand } from "./model";
import { asArray, asRecord, asString, type KubeDetailTabProps } from "./types";

const SHELL_OPTIONS = ["/bin/sh", "/bin/bash", "/bin/ash", "/bin/zsh"] as const;

interface CheatItem {
  cmd: string;
  desc: string;
}

interface CheatGroup {
  title: string;
  items: CheatItem[];
}

const KUBE_CHEAT_SHEET: CheatGroup[] = [
  {
    title: "Environment & Identity",
    items: [
      { cmd: "env | sort", desc: "Inspect container environment variables" },
      {
        cmd: "ls -la /var/run/secrets/kubernetes.io/serviceaccount",
        desc: "Inspect mounted ServiceAccount token, namespace & CA cert",
      },
      { cmd: "id && whoami", desc: "Show current UID, GID, and user" },
    ],
  },
  {
    title: "Networking & DNS",
    items: [
      { cmd: "cat /etc/resolv.conf", desc: "Check CoreDNS nameserver & search domains" },
      { cmd: "netstat -tuln || ss -tuln", desc: "List listening TCP/UDP ports" },
      { cmd: "cat /etc/hosts", desc: "Inspect Pod hosts file" },
      { cmd: "wget -qO- http://localhost:8080/healthz", desc: "Probe a local HTTP health endpoint" },
    ],
  },
  {
    title: "Processes & Storage",
    items: [
      { cmd: "ps aux", desc: "List running processes in this container" },
      { cmd: "df -h", desc: "Check disk usage and mounted volumes" },
      { cmd: "mount | grep -v '^proc\\|^sys\\|^cgroup'", desc: "List mounted ConfigMaps, Secrets & PVCs" },
    ],
  },
  {
    title: "Shortcuts",
    items: [
      { cmd: "Ctrl+C", desc: "Interrupt the running command" },
      { cmd: "Ctrl+D", desc: "End the shell session" },
      { cmd: "Ctrl+L", desc: "Clear the terminal screen" },
      { cmd: "Tab", desc: "Auto-complete a command or path" },
    ],
  },
];

function ExecTabInner({ detail, cluster, onCopy, onOpenTab, initialContainer }: KubeDetailTabProps) {
  const theme = useAppearanceStore((state) => getTheme(state.themeId));
  const termTheme = useMemo(() => buildTermTheme(theme.palette), [theme.palette]);
  const termThemeRef = useRef(termTheme);
  const termFont = theme.fonts.mono;
  const termFontRef = useRef(termFont);

  const { cheatsheet: showSheet, setExec } = useExecPreferences();
  const search = useSearch();
  const [shell, setShell] = useState<string>(SHELL_OPTIONS[0]);
  const [status, setStatus] = useState<"idle" | "attached" | "ended">("idle");
  const [session, setSession] = useState(0);

  const hostRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const execRef = useRef<ExecSession | null>(null);

  const podInfo = useMemo(() => {
    const spec = asRecord(detail.object.spec);
    const podStatus = asRecord(detail.object.status);
    const phase = asString(podStatus.phase) || "Unknown";

    const appContainers = asArray(spec.containers)
      .map((raw) => {
        const rec = asRecord(raw);
        return { name: asString(rec.name), image: asString(rec.image), ephemeral: false };
      })
      .filter((c) => Boolean(c.name));

    const ephemeralContainers = asArray(spec.ephemeralContainers)
      .map((raw) => {
        const rec = asRecord(raw);
        return { name: asString(rec.name), image: asString(rec.image), ephemeral: true };
      })
      .filter((c) => Boolean(c.name));

    const allContainers = [...appContainers, ...ephemeralContainers];

    const statuses = [
      ...asArray(podStatus.containerStatuses),
      ...asArray(podStatus.ephemeralContainerStatuses),
    ].map(asRecord);

    const runningSet = new Set<string>();
    let firstWaitingReason = "";
    for (const st of statuses) {
      const name = asString(st.name);
      const stateObj = asRecord(st.state);
      if ("running" in stateObj && stateObj.running) {
        runningSet.add(name);
      } else if ("waiting" in stateObj && stateObj.waiting && !firstWaitingReason) {
        firstWaitingReason = asString(asRecord(stateObj.waiting).reason);
      }
    }

    const canExec = phase === "Running" && (statuses.length === 0 || runningSet.size > 0);
    const displayState = !canExec && firstWaitingReason ? firstWaitingReason : phase;

    return { allContainers, runningSet, canExec, displayState, hasStatuses: statuses.length > 0 };
  }, [detail.object]);

  const [selected, setSelected] = useState<{ scope: string; container: string | null }>({
    scope: `${detail.id}:${initialContainer ?? ""}`,
    container: initialContainer ?? null,
  });

  const scopeKey = `${detail.id}:${initialContainer ?? ""}`;
  const chosenContainer = selected.scope === scopeKey ? selected.container : (initialContainer ?? null);

  const activeContainer = useMemo(() => {
    const list = podInfo.allContainers;
    if (!list.length) return null;
    if (chosenContainer && list.some((c) => c.name === chosenContainer)) return chosenContainer;
    const firstRunning = list.find((c) => podInfo.runningSet.has(c.name));
    return firstRunning?.name ?? list[0]?.name ?? null;
  }, [chosenContainer, podInfo.allContainers, podInfo.runningSet]);

  const namespace = detail.namespace ?? "default";
  const podName = detail.name;
  const canExec = podInfo.canExec;
  const containerRunning =
    canExec &&
    Boolean(activeContainer) &&
    (!podInfo.hasStatuses || podInfo.runningSet.has(activeContainer ?? ""));

  // Open one xterm + exec session per (cluster, pod, container, shell, session).
  useEffect(() => {
    const host = hostRef.current;
    if (!host || !containerRunning || !activeContainer) return;

    const term = new Terminal({
      theme: termThemeRef.current,
      fontFamily: termFontRef.current,
      fontSize: 12,
      lineHeight: 1.25,
      cursorBlink: true,
      scrollback: 5000,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host);
    fit.fit();
    termRef.current = term;
    fitRef.current = fit;

    const exec = startKubeExec(
      {
        endpoint: cluster.endpoint,
        context: cluster.context,
        distro: cluster.distro,
        namespace,
        pod: podName,
        container: activeContainer,
        command: [shell],
        cols: term.cols,
        rows: term.rows,
      },
      (event) => {
        if (event.kind === "output") {
          term.write(event.data);
        } else {
          term.write(
            `\r\n\x1b[36m[session ended${event.code != null ? `, exit ${event.code}` : ""}${event.error ? `: ${event.error}` : ""}]\x1b[0m\r\n`,
          );
          setStatus("ended");
        }
      },
    );

    execRef.current = exec;
    setStatus("attached");
    const input = term.onData((data) => exec.write(data));
    const resize = term.onResize(({ cols, rows }) => exec.resize(cols, rows));
    const observer = new ResizeObserver(() => fit.fit());
    observer.observe(host);
    term.focus();

    return () => {
      observer.disconnect();
      input.dispose();
      resize.dispose();
      exec.close();
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
      execRef.current = null;
    };
  }, [
    activeContainer,
    cluster.context,
    cluster.distro,
    cluster.endpoint,
    containerRunning,
    namespace,
    podName,
    shell,
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- `session` counter intentionally triggers reconnect
    session,
  ]);

  useEffect(() => {
    termThemeRef.current = termTheme;
    if (termRef.current) {
      termRef.current.options.theme = termTheme;
    }
  }, [termTheme]);

  useEffect(() => {
    termFontRef.current = termFont;
    if (!termRef.current) return;
    let cancelled = false;
    const apply = () => {
      if (cancelled || !termRef.current) return;
      termRef.current.options.fontFamily = termFont;
      fitRef.current?.fit();
    };
    apply();
    // Re-measure once the newly selected theme's webfont finishes loading.
    void document.fonts?.load(`12px ${termFont}`).then(apply, () => {});
    return () => {
      cancelled = true;
    };
  }, [termFont]);

  const disconnect = () => {
    execRef.current?.close();
    termRef.current?.write("\r\n\x1b[36m[disconnected]\x1b[0m\r\n");
    setStatus("ended");
  };

  const reconnect = () => {
    setSession((n) => n + 1);
  };

  const insert = (cmd: string) => {
    execRef.current?.write(cmd);
    termRef.current?.focus();
  };

  const groups = useMemo(
    () =>
      KUBE_CHEAT_SHEET.map((g) => ({
        ...g,
        items: g.items.filter((item) => search.matchAny(item.cmd, item.desc)),
      })).filter((g) => g.items.length > 0),
    [search],
  );

  usePageCommands([
    {
      id: "kube.exec.disconnect",
      group: "Exec",
      label: "Disconnect exec session",
      keywords: "disconnect close terminal exec shell pod kubernetes",
      icon: <DisconnectOutlined />,
      danger: true,
      badge: status === "attached" ? "attached" : "detached",
      disabled: !canExec || status !== "attached",
      action: disconnect,
    },
    {
      id: "kube.exec.reconnect",
      group: "Exec",
      label: "Reconnect exec session",
      keywords: "reconnect restart terminal exec shell pod kubernetes",
      icon: <ReloadOutlined />,
      disabled: !canExec || !activeContainer,
      action: reconnect,
    },
    {
      id: "kube.exec.toggle-cheatsheet",
      group: "Exec",
      label: showSheet ? "Hide exec cheat sheet" : "Show exec cheat sheet",
      keywords: "cheat sheet commands help exec kubernetes",
      icon: showSheet ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />,
      badge: showSheet ? "shown" : "hidden",
      disabled: !canExec,
      action: () => setExec({ cheatsheet: !showSheet }),
    },
    {
      id: "kube.exec.copy-command",
      group: "Exec",
      label: "Copy kubectl exec command",
      keywords: "copy kubectl exec command shell pod kubernetes",
      icon: <CopyOutlined />,
      disabled: !canExec || !activeContainer,
      action: () => {
        if (!activeContainer) return;
        const command = kubectlCommand(cluster, [
          "-n",
          namespace,
          "exec",
          "-it",
          podName,
          "-c",
          activeContainer,
          "--",
          shell,
        ]);
        onCopy(command, "kubectl exec command");
      },
    },
  ]);

  if (!canExec) {
    return (
      <div className="card">
        <Alert
          type="warning"
          showIcon
          title={`Exec unavailable while Pod is ${podInfo.displayState}`}
          description={
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <span>
                Interactive shell exec requires the Pod to be in Running state with at least one running
                container. Inspect the Logs or Events tab to diagnose why the Pod is not running.
              </span>
              <div className="toolbar">
                <Button size="small" icon={<FileTextOutlined />} onClick={() => onOpenTab("logs")}>
                  View Logs
                </Button>
                <Button size="small" onClick={() => onOpenTab("events")}>
                  View Events
                </Button>
              </div>
            </div>
          }
        />
      </div>
    );
  }

  if (!activeContainer) {
    return (
      <div className="card">
        <Alert
          type="warning"
          showIcon
          title="No app containers found"
          description="This Pod does not declare any containers that support interactive exec."
        />
      </div>
    );
  }

  const kubectlCmd = kubectlCommand(cluster, [
    "-n",
    namespace,
    "exec",
    "-it",
    podName,
    "-c",
    activeContainer,
    "--",
    shell,
  ]);

  return (
    <div className="card">
      <div className="toolbar" style={{ marginBottom: 12 }}>
        <span className="label" style={{ margin: 0 }}>
          Container
        </span>
        <Select
          value={activeContainer}
          onChange={(v) => {
            setSelected({ scope: scopeKey, container: v });
            setSession((n) => n + 1);
          }}
          style={{ minWidth: 180, maxWidth: 280 }}
          options={podInfo.allContainers.map((c) => {
            const isRunning = !podInfo.hasStatuses || podInfo.runningSet.has(c.name);
            return {
              value: c.name,
              disabled: !isRunning,
              label: `${c.name}${c.ephemeral ? " (ephemeral)" : ""}${!isRunning ? " (not running)" : ""}`,
            };
          })}
        />

        <span className="label" style={{ margin: "0 0 0 8px" }}>
          Shell
        </span>
        <Select
          value={shell}
          onChange={(v) => {
            setShell(v);
            setSession((n) => n + 1);
          }}
          style={{ width: 124 }}
          options={SHELL_OPTIONS.map((s) => ({ value: s, label: s }))}
        />

        <span className="spacer" />

        <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
          <StateDot state={status === "attached" ? "running" : "exited"} size={7} />
          <span className="mono dim">{status === "attached" ? "attached" : "detached"}</span>
        </span>

        {status === "attached" ? (
          <Button danger icon={<DisconnectOutlined />} onClick={disconnect}>
            Disconnect
          </Button>
        ) : null}

        <Button
          type={status === "attached" ? "default" : "primary"}
          icon={<ReloadOutlined />}
          onClick={reconnect}
        >
          Reconnect
        </Button>

        <Tooltip title={showSheet ? "Hide cheat sheet" : "Show cheat sheet"}>
          <Button
            aria-label="Toggle cheat sheet"
            icon={showSheet ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
            onClick={() => setExec({ cheatsheet: !showSheet })}
          />
        </Tooltip>
      </div>

      {!containerRunning ? (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          title={`Container "${activeContainer}" is not currently running`}
          description="Select a running container from the dropdown above to attach a shell."
        />
      ) : null}

      <div className={`exec-wrap${showSheet ? " with-sheet" : ""}`}>
        <div className="term-host panel" ref={hostRef} />
        {showSheet ? (
          <aside className="sheet panel">
            <SearchInput
              {...search.inputProps}
              size="small"
              placeholder="Filter commands"
              prefix={<SearchOutlined style={{ color: "var(--ash)" }} />}
            />
            <div className="sheet-body">
              {groups.length === 0 ? (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No matching commands" />
              ) : (
                groups.map((g) => (
                  <div key={g.title} className="sheet-group">
                    <div className="sheet-title">{g.title}</div>
                    {g.items.map((c) => {
                      const shortcut = g.title === "Shortcuts";
                      return (
                        <div key={c.cmd} className="sheet-item">
                          <div className="sheet-cmd">
                            <Mono>{c.cmd}</Mono>
                            {shortcut ? null : (
                              <span className="sheet-actions">
                                <Tooltip title="Insert into terminal (not run)">
                                  <Button
                                    type="text"
                                    size="small"
                                    aria-label={`Insert ${c.cmd}`}
                                    icon={<EnterOutlined />}
                                    disabled={status !== "attached"}
                                    onClick={() => insert(c.cmd)}
                                  />
                                </Tooltip>
                                <Tooltip title="Copy">
                                  <Button
                                    type="text"
                                    size="small"
                                    aria-label={`Copy ${c.cmd}`}
                                    icon={<CopyOutlined />}
                                    onClick={() => onCopy(c.cmd, "Command")}
                                  />
                                </Tooltip>
                              </span>
                            )}
                          </div>
                          <div className="sheet-desc">{c.desc}</div>
                        </div>
                      );
                    })}
                  </div>
                ))
              )}
            </div>
          </aside>
        ) : null}
      </div>

      <div className="toolbar" style={{ marginTop: 10 }}>
        <span className="dim" style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12 }}>
          <Mono>{kubectlCmd}</Mono>
          <CopyButton text={kubectlCmd} what="kubectl exec command" />
        </span>
        <span className="spacer" />
        <span className="dim" style={{ fontSize: 12 }}>
          Distroless or scratch images without a shell cannot attach.
        </span>
      </div>
    </div>
  );
}

export function ExecTab(props: KubeDetailTabProps) {
  return (
    <AppErrorBoundary
      variant="widget"
      scope="widget:KubeExec"
      title="Terminal failed to render"
      resetKeys={[props.detail.id, props.cluster.endpoint]}
    >
      <ExecTabInner {...props} />
    </AppErrorBoundary>
  );
}

export default ExecTab;
