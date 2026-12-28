import { Tooltip } from "antd";
import type { HeaderStat } from "../model";

export function HeaderStatsRow({ stats }: { stats: HeaderStat[] }) {
  return (
    <div className="stats">
      {stats.map((cell) => {
        const inner = (
          <div className="stat" key={cell.k}>
            <div className="k">{cell.k}</div>
            <div className="v" style={cell.color ? { color: cell.color } : undefined}>
              {cell.v}
              {cell.small ? <small>{cell.small}</small> : null}
            </div>
            {cell.bar?.length ? (
              <div className="g-run-bar">
                {cell.bar.map((tone, idx) => (
                  <span key={idx} style={{ background: `var(--${tone})` }} />
                ))}
              </div>
            ) : null}
          </div>
        );
        return cell.tip ? (
          <Tooltip key={cell.k} title={cell.tip} mouseEnterDelay={0.3}>
            {inner}
          </Tooltip>
        ) : (
          inner
        );
      })}
    </div>
  );
}
