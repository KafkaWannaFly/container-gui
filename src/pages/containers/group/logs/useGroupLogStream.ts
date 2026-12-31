import { useLatest } from "ahooks";
import { useEffect, useMemo, useRef, useState } from "react";
import { type LogLine, tailToNumber, trimLogBuffer } from "../../../../components/logs";
import { parseLine } from "../../../../components/logs/logParse";
import { useTauriEvent } from "../../../../hooks/useDockerEvents";
import { streamContainerLogs } from "../../../../services/tauriApi";
import { type ContainerSummary, DockerEventSchema } from "../../../../types/docker";
import { DROP_CHUNK, levelOf, MAX_LINES } from "./groupLogModel";

export function useGroupLogStream(containers: ContainerSummary[], tail: string, nameOf: Map<string, string>) {
  const [pinned, setPinned] = useState<LogLine[]>([]);
  const seqRef = useRef(0);
  const containersRef = useLatest(containers);

  // Stable key so container-list refetches with unchanged ids/states do not
  // restart every stream. State changes still restart (e.g. container restart).
  const streamKey = useMemo(() => containers.map((ctr) => `${ctr.id}:${ctr.state}`).join("\n"), [containers]);
  const [stream, setStream] = useState<{ key: string; lines: LogLine[] }>({ key: streamKey, lines: [] });
  const lines = stream.key === streamKey ? stream.lines : [];

  // Stream every container into one mutable buffer; coalesce bursts into one
  // render per frame instead of copying the whole array on every batch.
  useEffect(() => {
    const list = containersRef.current;
    const tailLines = tailToNumber(tail);
    const buf: LogLine[] = [];
    let frame = 0;
    let dirty = false;
    const flush = () => {
      frame = 0;
      if (!dirty) return;
      dirty = false;
      setStream({ key: streamKey, lines: buf.slice() });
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

    const disposers = list.map((ctr) =>
      streamContainerLogs(
        ctr.id,
        { tail: tailLines, follow: true },
        {
          onLines: (batch) => {
            for (const line of batch) {
              const parsed = parseLine(line, seqRef.current++, { deferJson: true });
              buf.push({
                ...parsed,
                sourceId: ctr.id,
                level: levelOf(parsed.plain),
              });
            }
            trimLogBuffer(buf, MAX_LINES, DROP_CHUNK);
            dirty = true;
            scheduleFlush();
          },
        },
      ),
    );
    return () => {
      for (const dispose of disposers) dispose();
      document.removeEventListener("visibilitychange", onVisibility);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [streamKey, tail, containersRef]);

  useTauriEvent("docker://event", DockerEventSchema, (event) => {
    if (event.resourceType !== "container" || !nameOf.has(event.actorId)) return;
    const name = nameOf.get(event.actorId) ?? event.actorId.slice(0, 12);
    setPinned((prev) => {
      const parsed = parseLine(
        {
          ts: new Date(event.time * 1000).toISOString(),
          stream: "stdout",
          text: `${name}: ${event.action}`,
        },
        seqRef.current++,
        { deferJson: true },
      );
      return [
        ...prev.slice(-39),
        {
          ...parsed,
          sourceId: event.actorId,
          level: "event",
          event: true,
        },
      ];
    });
  });

  return { lines, pinned };
}
