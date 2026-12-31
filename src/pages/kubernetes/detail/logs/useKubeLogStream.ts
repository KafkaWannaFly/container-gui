import { useEffect, useMemo, useRef, useState } from "react";
import { tailToNumber, trimLogBuffer } from "../../../../components/logs";
import { parseLine } from "../../../../components/logs/logParse";
import { streamKubeLogs } from "../../../../services/tauriApi";
import type { KubeClusterConn } from "../types";
import {
  DROP_CHUNK,
  type KubeLogSource,
  type KubeParsedLine,
  MAX_LINES,
  parseTargetsKey,
  sourceKeyOf,
} from "./kubeLogModel";

export function useKubeLogStream({
  cluster,
  namespace,
  targetsKey,
  tail,
  isPod,
  previous,
  streamKey,
  sourceMap,
}: {
  cluster: KubeClusterConn;
  namespace: string;
  targetsKey: string;
  tail: string;
  isPod: boolean;
  previous: boolean;
  streamKey: string;
  sourceMap: Map<string, KubeLogSource>;
}) {
  const [stream, setStream] = useState<{
    key: string;
    lines: KubeParsedLine[];
    ended: { error: string | null } | null;
    warnings: string[];
  }>({ key: streamKey, lines: [], ended: null, warnings: [] });

  const sourceMapRef = useRef(sourceMap);
  useEffect(() => {
    sourceMapRef.current = sourceMap;
  }, [sourceMap]);

  const lines = useMemo(
    () => (stream.key === streamKey ? stream.lines : []),
    [stream.key, stream.lines, streamKey],
  );
  const ended = stream.key === streamKey ? stream.ended : null;
  const warnings = stream.key === streamKey ? stream.warnings : [];

  useEffect(() => {
    if (!targetsKey) return;
    const targetList = parseTargetsKey(targetsKey);
    if (!targetList.length) return;
    const buf: KubeParsedLine[] = [];
    const targetWarnings: string[] = [];
    let seq = 0;
    let frame = 0;
    let dirty = false;
    const flush = () => {
      frame = 0;
      if (!dirty) return;
      dirty = false;
      setStream((prev) => ({
        key: streamKey,
        lines: buf.slice(),
        ended: prev.key === streamKey ? prev.ended : null,
        warnings: targetWarnings.slice(),
      }));
    };
    const scheduleFlush = () => {
      if (!frame && !document.hidden) frame = requestAnimationFrame(flush);
    };
    const onVisibility = () => {
      if (document.hidden) return;
      if (frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
      flush();
    };
    document.addEventListener("visibilitychange", onVisibility);

    const dispose = streamKubeLogs(
      {
        endpoint: cluster.endpoint,
        context: cluster.context,
        distro: cluster.distro,
        namespace,
        targets: targetList,
        follow: true,
        previous: isPod ? previous : false,
        tailLines: tailToNumber(tail),
      },
      (event) => {
        if (event.kind === "lines") {
          for (const line of event.lines) {
            const key = sourceKeyOf(line.pod, line.container);
            const src = sourceMapRef.current.get(key);
            const parsed = parseLine({ ts: line.timestamp ?? "", stream: "stdout", text: line.text }, seq++, {
              deferJson: true,
            });
            const ms = parsed.ts ? Date.parse(parsed.ts) : Number.NaN;
            buf.push({
              ...parsed,
              sourceId: key,
              pod: line.pod,
              container: line.container,
              sourceKey: key,
              sourceLabel: src?.label ?? (isPod ? line.container : line.pod),
              tsMs: Number.isFinite(ms) ? ms : null,
            });
          }
          trimLogBuffer(buf, MAX_LINES, DROP_CHUNK);
          dirty = true;
          scheduleFlush();
        } else if (event.kind === "error") {
          targetWarnings.push(event.error);
          setStream({
            key: streamKey,
            lines: buf.slice(),
            ended: null,
            warnings: targetWarnings.slice(),
          });
        } else {
          if (frame) {
            cancelAnimationFrame(frame);
            frame = 0;
          }
          setStream({
            key: streamKey,
            lines: buf.slice(),
            ended: { error: event.error },
            warnings: targetWarnings.slice(),
          });
        }
      },
      (err) => {
        if (frame) {
          cancelAnimationFrame(frame);
          frame = 0;
        }
        setStream({
          key: streamKey,
          lines: buf.slice(),
          ended: { error: err.message },
          warnings: targetWarnings.slice(),
        });
      },
    );

    return () => {
      dispose();
      document.removeEventListener("visibilitychange", onVisibility);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [
    cluster.context,
    cluster.distro,
    cluster.endpoint,
    isPod,
    namespace,
    previous,
    streamKey,
    tail,
    targetsKey,
  ]);

  return { lines, ended, warnings };
}
