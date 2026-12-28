import { Tooltip } from "antd";
import { Pill } from "../../../../components/ui";
import { ACCESS_MODE_SHORT } from "./helpers";

export function AccessModePills({ modes, compact = false }: { modes: string[]; compact?: boolean }) {
  if (modes.length === 0) return <span className="dim">—</span>;
  return (
    <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
      {modes.map((mode) => {
        const short = ACCESS_MODE_SHORT[mode];
        if (compact && short) {
          return (
            <Tooltip key={mode} title={mode}>
              <span>
                <Pill tone="teal">{short}</Pill>
              </span>
            </Tooltip>
          );
        }
        return (
          <Pill key={mode} tone="teal">
            {mode}
          </Pill>
        );
      })}
    </div>
  );
}
