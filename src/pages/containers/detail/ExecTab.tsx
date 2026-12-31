import { useQuery } from "@tanstack/react-query";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import { Button, Empty, Result, Select, Spin, Tooltip } from "antd";
import { useEffect, useMemo, useRef, useState } from "react";
import { AppErrorBoundary } from "../../../components/boundaries";
import {
  CodeOutlined,
  CopyOutlined,
  DisconnectOutlined,
  EnterOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  SearchOutlined,
} from "../../../components/icons";
import { Mono, SearchInput, StateDot, useSearch } from "../../../components/ui";
import { usePageCommands } from "../../../hooks/usePageCommands";
import { queryKeys } from "../../../lib/queryClient";
import { buildTermTheme } from "../../../lib/termTheme";
import { type ExecSession, execProbe, startExec } from "../../../services/tauriApi";
import { useAppearanceStore } from "../../../stores/appearanceStore";
import { useExecPreferences } from "../../../stores/preferencesStore";
import { getTheme } from "../../../theme/antdTheme";
import { cheatSheet } from "./cheatsheet";
import { containerName, type TabProps } from "./model";

const shellLabel = (s: string) => s.split("/").pop() ?? s;

function ExecTabInner({ ctr, onCopy }: TabProps) {
  const theme = useAppearanceStore((state) => getTheme(state.themeId));
  const termTheme = useMemo(() => buildTermTheme(theme.palette), [theme.palette]);
  const termThemeRef = useRef(termTheme);
  const termFont = theme.fonts.mono;
  const termFontRef = useRef(termFont);
  const id = ctr.Id;
  const running = !!ctr.State?.Running && !ctr.State.Paused;
  const [shell, setShell] = useState<string | null>(null);
  const [user, setUser] = useState<string | null>(null);
  const [status, setStatus] = useState<"idle" | "attached" | "ended">("idle");
  const { cheatsheet: showSheet, setExec } = useExecPreferences();
  const search = useSearch();
  const [session, setSession] = useState(0);
  const hostRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const execRef = useRef<ExecSession | null>(null);

  const probe = useQuery({
    queryKey: queryKeys.execProbe(id),
    queryFn: () => execProbe(id),
    enabled: running,
    retry: false,
  });
  const shells = probe.data?.shells ?? [];
  const users = useMemo(() => {
    const configured = ctr.Config?.User || "root";
    return [...new Set([configured, ...(probe.data?.users ?? [])])];
  }, [ctr.Config?.User, probe.data?.users]);
  const activeShell = shell ?? shells[0] ?? null;
  const activeUser = user ?? users[0];

  // One xterm per session; the exec is started with the terminal's size.
  useEffect(() => {
    const host = hostRef.current;
    if (!host || !running || !activeShell) return;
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

    const exec = startExec(
      id,
      {
        cmd: [activeShell, "-l"],
        ...(activeUser !== undefined ? { user: activeUser } : {}),
        tty: true,
        cols: term.cols,
        rows: term.rows,
        // Level-1 setup: colour, a readable prompt, history that survives
        // reconnects (kept in the container's /tmp).
        env: ["COLORTERM=truecolor", "PS1=\\u@\\h:\\w\\$ ", "HISTFILE=/tmp/.cgui_history"],
      },
      (event) => {
        if (event.kind === "output") term.write(event.data);
        else {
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
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- `session` counter intentionally triggers reconnect
  }, [id, running, activeShell, activeUser, session]);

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

  const insert = (cmd: string) => {
    execRef.current?.write(cmd);
    termRef.current?.focus();
  };

  const groups = useMemo(() => {
    return cheatSheet(probe.data?.osId ?? "")
      .map((g) => ({
        ...g,
        items: g.items.filter((c) => search.matchAny(c.cmd, c.desc)),
      }))
      .filter((g) => g.items.length);
  }, [search, probe.data?.osId]);

  usePageCommands([
    {
      id: "container.exec.disconnect",
      group: "Exec",
      label: "Disconnect exec session",
      keywords: "disconnect close terminal exec shell",
      icon: <DisconnectOutlined />,
      danger: true,
      disabled: !running || status !== "attached",
      badge: status === "attached" ? "attached" : "detached",
      action: disconnect,
    },
    {
      id: "container.exec.reconnect",
      group: "Exec",
      label: "Reconnect exec session",
      keywords: "reconnect restart terminal exec shell",
      icon: <CodeOutlined />,
      disabled: !running || !activeShell,
      action: () => setSession((n) => n + 1),
    },
    {
      id: "container.exec.toggle-cheatsheet",
      group: "Exec",
      label: showSheet ? "Hide exec cheat sheet" : "Show exec cheat sheet",
      keywords: "cheat sheet commands help exec",
      icon: showSheet ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />,
      badge: showSheet ? "shown" : "hidden",
      action: () => setExec({ cheatsheet: !showSheet }),
    },
  ]);

  if (!running) {
    return (
      <div className="card">
        <Result
          icon={<CodeOutlined style={{ color: "var(--ash)" }} />}
          title="Exec needs a running container"
          subTitle="Start or unpause the container to open a shell inside it."
        />
      </div>
    );
  }
  if (probe.isLoading) {
    return (
      <div className="card" style={{ display: "flex", justifyContent: "center", padding: 60 }}>
        <Spin />
      </div>
    );
  }
  if (!activeShell) {
    return (
      <div className="card">
        <Result
          status="warning"
          title="No shell in this container"
          subTitle={
            probe.error?.message ??
            "The image ships no /bin/sh (likely distroless or scratch), so there is nothing to attach to."
          }
        />
      </div>
    );
  }

  return (
    <div className="card">
      <div className="toolbar" style={{ marginBottom: 12 }}>
        <span className="label" style={{ margin: 0 }}>
          Shell
        </span>
        <Select
          value={activeShell}
          onChange={(v) => {
            setShell(v);
            setSession((n) => n + 1);
          }}
          style={{ width: 130 }}
          options={shells.map((s) => ({ value: s, label: s }))}
        />
        <span className="label" style={{ margin: "0 0 0 8px" }}>
          User
        </span>
        <Select
          {...(activeUser !== undefined ? { value: activeUser } : {})}
          onChange={(v: string) => {
            setUser(v);
            setSession((n) => n + 1);
          }}
          style={{ width: 130 }}
          options={users.map((u) => ({ value: u, label: u }))}
        />
        {probe.data?.osName ? (
          <span className="dim" style={{ fontSize: 12 }}>
            {probe.data.osName}
          </span>
        ) : null}
        <span className="spacer" />
        <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
          <StateDot state={status === "attached" ? "running" : "exited"} size={7} />
          <span className="mono dim">{status === "attached" ? "attached" : "detached"}</span>
        </span>
        {status === "attached" ? (
          <Button danger icon={<DisconnectOutlined />} onClick={disconnect}>
            Disconnect
          </Button>
        ) : (
          <Button type="primary" icon={<CodeOutlined />} onClick={() => setSession((n) => n + 1)}>
            Reconnect
          </Button>
        )}
        <Tooltip title={showSheet ? "Hide cheat sheet" : "Show cheat sheet"}>
          <Button
            aria-label="Toggle cheat sheet"
            icon={showSheet ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
            onClick={() => setExec({ cheatsheet: !showSheet })}
          />
        </Tooltip>
      </div>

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
                                <Tooltip title="Type into the terminal (not run)">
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
        <span className="dim" style={{ fontSize: 12 }}>
          <Mono>
            docker exec -it{activeUser !== (ctr.Config?.User || "root") ? ` -u ${activeUser}` : ""}{" "}
            {containerName(ctr)} {shellLabel(activeShell)}
          </Mono>
        </span>
        <span className="spacer" />
        <span className="dim" style={{ fontSize: 12 }}>
          Changes you make inside the container are lost when it is recreated.
        </span>
      </div>
    </div>
  );
}

export default function ExecTab(props: TabProps) {
  return (
    <AppErrorBoundary
      variant="widget"
      scope="widget:ContainerExec"
      title="Terminal failed to render"
      resetKeys={[props.ctr.Id]}
    >
      <ExecTabInner {...props} />
    </AppErrorBoundary>
  );
}
