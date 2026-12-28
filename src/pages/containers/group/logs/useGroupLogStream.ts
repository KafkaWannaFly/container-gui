import { useEffect, useRef, useState } from "react";
import { tailToNumber } from "../../../../components/logs";
import { useTauriEvent } from "../../../../hooks/useDockerEvents";
import { plainLogText } from "../../../../lib/ansi";
import { streamContainerLogs } from "../../../../services/tauriApi";
import { type ContainerSummary, DockerEventSchema } from "../../../../types/docker";
import { type GLine, levelOf, MAX_LINES } from "./groupLogModel";

export function useGroupLogStream(containers: ContainerSummary[], tail: string, nameOf: Map<string, string>) {
  const [lines, setLines] = useState<GLine[]>([]);
  const [pinned, setPinned] = useState<GLine[]>([]);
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
                const plain = plainLogText(line.text);
                next.push({
                  seq: seqRef.current++,
                  id: ctr.id,
                  ts: line.ts,
                  level: levelOf(plain),
                  text: line.text,
                  plain,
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
    setPinned((prev) => [
      ...prev.slice(-39),
      {
        seq: seqRef.current++,
        id: event.actorId,
        ts: new Date(event.time * 1000).toISOString(),
        level: "event",
        text: `${name}: ${event.action}`,
        plain: `${name}: ${event.action}`,
      },
    ]);
  });

  return { lines, pinned };
}
