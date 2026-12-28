import { useQueryClient } from "@tanstack/react-query";
import { useUnmount } from "ahooks";
import { App } from "antd";
import { useEffect, useRef, useState } from "react";
import { queryKeys, resetEngineQueries } from "../../lib/queryClient";
import { installEngine } from "../../services/tauriApi";
import { useConnectionStore } from "../../stores/connectionStore";
import type { InstallEngine, InstallEvent } from "../../types/docker";
import type { DockerTargetKind } from "./constants";

export interface InstallLine {
  stream: string;
  text: string;
}

export interface InstallDownload {
  bytes: number;
  totalBytes: number | null;
}

export interface BeginInstallParams {
  engine: InstallEngine;
  unitName: string;
  targetKind: DockerTargetKind;
  targetDistro: string | null;
  rootless: boolean;
  cpus: number;
  memoryMib: number;
  diskGib: number;
  onUnitNameResolved: (name: string) => void;
  onComplete: (resolvedUnitName?: string | null) => void;
}

export function useInstall() {
  const { message } = App.useApp();
  const queryClient = useQueryClient();

  const [installing, setInstalling] = useState(false);
  const [phaseIndex, setPhaseIndex] = useState(-1);
  const [phaseTotal, setPhaseTotal] = useState(4);
  const [lines, setLines] = useState<InstallLine[]>([]);
  const [download, setDownload] = useState<InstallDownload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const disposeRef = useRef<(() => void) | null>(null);
  const consoleRef = useRef<HTMLDivElement>(null);

  useUnmount(() => disposeRef.current?.());
  useEffect(() => {
    if (consoleRef.current) consoleRef.current.scrollTop = consoleRef.current.scrollHeight;
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- `lines` and `download` intentionally trigger console auto-scroll
  }, [lines, download]);

  const stop = () => {
    disposeRef.current?.();
    disposeRef.current = null;
    setInstalling(false);
  };

  const invalidateConnected = () => {
    // The session now runs on the freshly installed engine: drop the stale
    // dropdown pick so the status bar follows the live endpoint.
    useConnectionStore.getState().select(null);
    void resetEngineQueries(queryClient);
    void queryClient.invalidateQueries({ queryKey: queryKeys.environment() });
  };

  const beginInstall = (params: BeginInstallParams) => {
    if (disposeRef.current) return;
    const name = (params.targetDistro ?? params.unitName).trim();
    if (!name) {
      message.warning("Give the machine/distribution a name first.");
      return;
    }
    params.onUnitNameResolved(name);
    setLines([]);
    setPhaseIndex(-1);
    setDownload(null);
    setError(null);
    setInstalling(true);

    const onEvent = (event: InstallEvent) => {
      switch (event.kind) {
        case "phase":
          setPhaseIndex(event.index);
          setPhaseTotal(event.total);
          setDownload(null);
          break;
        case "line":
          setLines((prev) => [...prev.slice(-499), { stream: event.stream, text: event.text }]);
          break;
        case "download":
          setDownload({ bytes: event.bytes, totalBytes: event.totalBytes });
          break;
        case "end":
          disposeRef.current = null;
          setInstalling(false);
          if (event.error) {
            setError(event.error);
          } else {
            setError(null);
            invalidateConnected();
            params.onComplete(event.unitName);
          }
          break;
      }
    };

    disposeRef.current = installEngine(
      {
        engine: params.engine,
        unitName: name,
        target:
          params.engine === "dockerWsl" && params.targetKind !== "new"
            ? { kind: params.targetKind, name }
            : null,
        rootless: params.rootless,
        cpus: params.cpus,
        memoryMib: params.memoryMib,
        diskGib: params.diskGib,
      },
      onEvent,
      (err) => {
        setInstalling(false);
        disposeRef.current = null;
        setError(err.message);
      },
    );
  };

  return {
    installing,
    phaseIndex,
    phaseTotal,
    lines,
    download,
    error,
    setError,
    consoleRef,
    stop,
    beginInstall,
  };
}
