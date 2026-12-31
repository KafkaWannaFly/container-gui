import { useEffect, useMemo, useState } from "react";
import { type LogLine } from "../../../../components/logs";
import { tailToNumber, trimLogBuffer } from "../../../../components/logs";
import { parseLine } from "../../../../components/logs/logParse";
import { streamContainerLogs } from "../../../../services/tauriApi";

/** Lines kept in memory; the oldest are dropped in chunks past this. */
export const MAX_LINES = 50_000;
export const DROP_CHUNK = 5_000;

export function useContainerLogStream(id: string, tail: string, streamKey: string) {
  const [stream, setStream] = useState<{
    key: string;
    lines: LogLine[];
    ended: { error: string | null } | null;
  }>({ key: streamKey, lines: [], ended: null });

  const lines = useMemo(
    () => (stream.key === streamKey ? stream.lines : []),
    [stream.key, stream.lines, streamKey],
  );
  const ended = stream.key === streamKey ? stream.ended : null;

  useEffect(() => {
    const buf: LogLine[] = [];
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
      }));
    };
    const scheduleFlush = () => {
      // Coalesce bursts into one render per frame; skip while the page is hidden.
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
    const dispose = streamContainerLogs(
      id,
      { tail: tailToNumber(tail) },
      {
        onLines: (batch) => {
          for (const line of batch)
            buf.push({ ...parseLine(line, seq++, { deferJson: true }), sourceId: id });
          trimLogBuffer(buf, MAX_LINES, DROP_CHUNK);
          dirty = true;
          scheduleFlush();
        },
        onEnd: (error) =>
          setStream((prev) => ({
            key: streamKey,
            lines: prev.key === streamKey ? prev.lines : buf.slice(),
            ended: { error },
          })),
      },
    );
    return () => {
      dispose();
      document.removeEventListener("visibilitychange", onVisibility);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [id, tail, streamKey]);

  return { lines, ended };
}
