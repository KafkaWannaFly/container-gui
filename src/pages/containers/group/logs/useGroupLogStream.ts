import { useEffect, useRef, useState } from "react";
import { type LogLine, tailToNumber } from "../../../../components/logs";
import { parseLine } from "../../../../components/logs/logParse";
import { useTauriEvent } from "../../../../hooks/useDockerEvents";
import { streamContainerLogs } from "../../../../services/tauriApi";
import { type ContainerSummary, DockerEventSchema } from "../../../../types/docker";
import { levelOf, MAX_LINES } from "./groupLogModel";

export function useGroupLogStream(containers: ContainerSummary[], tail: string, nameOf: Map<string, string>) {
  const [lines, setLines] = useState<LogLine[]>([]);
  const [pinned, setPinned] = useState<LogLine[]>([]);
  const seqRef = useRef(0);

  // Stream every container; batches append to a capped buffer.
  useEffect(() => {
    const tailLines = tailToNumber(tail);
    const disposers = containers.map((ctr) =>
      streamContainerLogs(
        ctr.id,
        { tail: tailLines, follow: true },
        {
          onLines: (batch) => {
            setLines((prev) => {
              const next = [...prev];
              for (const line of batch) {
                const parsed = parseLine(line, seqRef.current++);
                next.push({
                  ...parsed,
                  sourceId: ctr.id,
                  level: levelOf(parsed.plain),
                });
              }
              return next.length > MAX_LINES ? next.slice(next.length - MAX_LINES) : next;
            });
          },
        },
      ),
    );
    return () => {
      for (const dispose of disposers) dispose();
    };
  }, [containers, tail]);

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
