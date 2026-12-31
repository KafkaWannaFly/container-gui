import { Button, Select } from "antd";
import type { ReactNode } from "react";
import type { LogSource } from "./logModel";

/** Standard multi-select source filter, collapsed to a summary label like the workspace filters. */
export function SourceFilter({
  sources,
  hidden,
  setHidden,
  noun,
}: {
  sources: LogSource[];
  hidden: string[];
  setHidden: (ids: string[]) => void;
  noun: string;
}) {
  const shown = sources.filter((src) => !hidden.includes(src.id));
  const optionById = new Map(sources.map((src) => [src.id, src]));
  const allShown = shown.length === sources.length;
  const noneShown = shown.length === 0;

  return (
    <Select
      mode="multiple"
      className="k8s-filter"
      aria-label={`${noun} shown`}
      style={{ width: 160 }}
      value={shown.map((src) => src.id)}
      onChange={(ids: string[]) =>
        setHidden(sources.filter((src) => !ids.includes(src.id)).map((src) => src.id))
      }
      options={sources.map((src) => ({ value: src.id, label: src.label }))}
      optionRender={(option) => {
        const src = optionById.get(String(option.value));
        return (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <span
              style={{
                width: 8,
                height: 8,
                borderRadius: 99,
                background: src?.color ?? "var(--ash)",
                flex: "0 0 auto",
              }}
            />
            {option.label}
          </span>
        );
      }}
      popupRender={(menu: ReactNode) => (
        <>
          {menu}
          {/* Keeps the Select focused, so the popup stays open. */}
          <div
            className="k8s-filter-actions"
            role="toolbar"
            tabIndex={-1}
            aria-label="Selection actions"
            onMouseDown={(event) => event.preventDefault()}
          >
            <Button type="link" size="small" disabled={allShown} onClick={() => setHidden([])}>
              All
            </Button>
            <Button
              type="link"
              size="small"
              disabled={noneShown}
              onClick={() => setHidden(sources.map((src) => src.id))}
            >
              None
            </Button>
          </div>
        </>
      )}
      maxTagCount={0}
      maxTagPlaceholder={() => `${noun} ${allShown ? "all" : `${shown.length}/${sources.length}`}`}
      placeholder={`${noun} 0/${sources.length}`}
      popupMatchSelectWidth={240}
      listHeight={360}
      showSearch={false}
    />
  );
}
