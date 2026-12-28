import type { ReactNode } from "react";
import { AnsiText } from "../../../../components/AnsiText";
import { JsonLogDetails } from "../../../../components/logs";
import { formatStamp, type ParsedLine } from "../../../../components/logs/logParse";

export type ContainerRowOptions = {
  zone: string | null;
  pretty: boolean;
  highlight: (text: string) => ReactNode;
};

export function ContainerLogRow({ line, opts }: { line: ParsedLine; opts: ContainerRowOptions }) {
  const json = opts.pretty ? line.json : undefined;
  return (
    <div className={`lg-row lg-${line.level}`} title={line.stream === "stderr" ? "stderr" : undefined}>
      {opts.zone && line.ts ? (
        <span className="lg-ts" title={`${line.ts} (UTC)`}>
          {formatStamp(line, opts.zone)}{" "}
        </span>
      ) : null}
      <span className="lg-lvl">{line.level.toUpperCase()}</span>
      {json ? (
        <JsonLogDetails json={json} highlight={opts.highlight} />
      ) : (
        <span>
          <AnsiText text={line.text} highlight={opts.highlight} />
        </span>
      )}
    </div>
  );
}
