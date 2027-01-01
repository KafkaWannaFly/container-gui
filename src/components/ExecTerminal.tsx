import { FitAddon } from "@xterm/addon-fit";
import { type ITheme, Terminal } from "@xterm/xterm";
import { type RefObject, useEffect, useEffectEvent, useRef } from "react";
import type { ExecSession } from "../services/tauriApi";
import type { ExecEvent } from "../types/docker";

export interface ExecTerminalProps {
  /** Mount identity (connection target + reconnect counter) is supplied via `key` by the caller. */
  enabled?: boolean;
  termTheme: ITheme;
  termFont: string;
  termRef: RefObject<Terminal | null>;
  execRef: RefObject<ExecSession | null>;
  onStatusChange: (status: "attached" | "ended") => void;
  connect: (size: { cols: number; rows: number }, onEvent: (event: ExecEvent) => void) => ExecSession;
}

/**
 * One xterm + exec session per mount. Callers pass `key` derived from the
 * connection target and manual-reconnect counter so changing either mounts a
 * fresh session instead of tracking an unused trigger dependency.
 */
export function ExecTerminal({
  enabled = true,
  termTheme,
  termFont,
  termRef,
  execRef,
  onStatusChange,
  connect,
}: ExecTerminalProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const termThemeRef = useRef(termTheme);
  const termFontRef = useRef(termFont);

  // Read the latest connect closure without reconnecting when inline callbacks
  // get a new identity on unrelated renders.
  const startSession = useEffectEvent(
    (size: { cols: number; rows: number }, onEvent: (event: ExecEvent) => void) => connect(size, onEvent),
  );
  const reportStatus = useEffectEvent((status: "attached" | "ended") => onStatusChange(status));

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !enabled) return;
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

    const exec = startSession({ cols: term.cols, rows: term.rows }, (event) => {
      if (event.kind === "output") term.write(event.data);
      else {
        term.write(
          `\r\n\x1b[36m[session ended${event.code != null ? `, exit ${event.code}` : ""}${event.error ? `: ${event.error}` : ""}]\x1b[0m\r\n`,
        );
        reportStatus("ended");
      }
    });
    execRef.current = exec;
    reportStatus("attached");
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
  }, [enabled, termRef, execRef]);

  useEffect(() => {
    termThemeRef.current = termTheme;
    if (termRef.current) {
      termRef.current.options.theme = termTheme;
    }
  }, [termTheme, termRef]);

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
  }, [termFont, termRef]);

  return <div className="term-host panel" ref={hostRef} />;
}
