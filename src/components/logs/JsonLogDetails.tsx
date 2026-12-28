import { type ReactNode, useState } from "react";
import { AnsiText } from "../AnsiText";
import type { ParsedLine } from "./logParse";

export function JsonLogDetails({
  json,
  highlight,
}: {
  json: NonNullable<ParsedLine["json"]>;
  highlight: (text: string) => ReactNode;
}) {
  const [open, setOpen] = useState(false);

  return (
    <details style={{ display: "inline" }} open={open}>
      <summary
        className="lg-json"
        onClick={(e) => {
          e.preventDefault();
          setOpen((prev) => !prev);
        }}
      >
        {json.msg ? <AnsiText text={json.msg} highlight={highlight} /> : null}
        {json.fields.map(([k, v], i) => (
          <span key={k} className="lg-field">
            {json.msg || i > 0 ? " " : ""}
            {k}=<AnsiText text={v} highlight={highlight} />
          </span>
        ))}
      </summary>
      {open ? <pre className="lg-pretty">{JSON.stringify(json.raw, null, 2)}</pre> : null}
    </details>
  );
}
