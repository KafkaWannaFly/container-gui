import { Button, Checkbox, Dropdown } from "antd";
import { DownOutlined } from "../../../../components/icons";
import type { LogSource } from "./kubeLogModel";

/** Matches Compose Group's `ContainerFilter` dropdown chip (`● ● Containers all ▾`). */
export function SourceFilter({
  sources,
  hidden,
  setHidden,
  noun,
}: {
  sources: LogSource[];
  hidden: string[];
  setHidden: (keys: string[]) => void;
  noun: string;
}) {
  const hiddenSet = new Set(hidden);
  const shown = sources.filter((src) => !hiddenSet.has(src.key));
  const toggle = (key: string) =>
    setHidden(hiddenSet.has(key) ? hidden.filter((x) => x !== key) : [...hidden, key]);
  const only = (key: string) => setHidden(sources.filter((src) => src.key !== key).map((src) => src.key));

  return (
    <>
      <Dropdown
        trigger={["click"]}
        placement="bottomLeft"
        popupRender={() => (
          <div
            style={{
              background: "var(--obsidian)",
              border: "1px solid var(--graphite)",
              borderRadius: 8,
              padding: 4,
              minWidth: 280,
              maxHeight: 360,
              overflowY: "auto",
            }}
          >
            <label className="g-inactive-row" style={{ cursor: "pointer" }}>
              <Checkbox
                checked={hidden.length === 0}
                indeterminate={hidden.length > 0 && shown.length > 0}
                onChange={() => setHidden(hidden.length === 0 ? sources.map((src) => src.key) : [])}
              />
              <span>All {noun.toLowerCase()}</span>
              <span className="n mono" style={{ marginLeft: "auto", color: "var(--ash)" }}>
                {shown.length} / {sources.length}
              </span>
            </label>
            {sources.map((src) => (
              <div key={src.key} className="g-inactive-row">
                <label
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    flex: 1,
                    minWidth: 0,
                    cursor: "pointer",
                  }}
                >
                  <Checkbox checked={!hiddenSet.has(src.key)} onChange={() => toggle(src.key)} />
                  <span
                    style={{ width: 8, height: 8, borderRadius: 99, background: src.color, flex: "0 0 auto" }}
                  />
                  <span
                    className="mono"
                    style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                  >
                    {src.label}
                  </span>
                </label>
                <button
                  type="button"
                  className="link-btn"
                  style={{ marginLeft: 8, fontSize: 12, flex: "0 0 auto" }}
                  onClick={() => only(src.key)}
                >
                  only
                </button>
              </div>
            ))}
          </div>
        )}
      >
        <span className="g-chip">
          <span className="dots">
            {shown.slice(0, 8).map((src) => (
              <i key={src.key} style={{ background: src.color }} />
            ))}
          </span>
          {noun}
          <span className="n mono">
            {shown.length === sources.length ? "all" : `${shown.length} / ${sources.length}`}
          </span>
          <DownOutlined style={{ fontSize: 10, color: "var(--smoke)" }} />
        </span>
      </Dropdown>
      {hidden.length > 0 ? (
        <Button type="text" size="small" onClick={() => setHidden([])}>
          Show all
        </Button>
      ) : null}
    </>
  );
}
