import { Button } from "antd";
import type { ReactNode } from "react";
import { usePreferencesStore } from "../stores/preferencesStore";
import { Collapse } from "./Collapse";
import { ColumnHeightOutlined, RightOutlined, VerticalAlignMiddleOutlined } from "./icons";

const NO_SECTIONS: string[] = [];

/**
 * Collapsed section ids for one page, persisted across sessions. Returns
 * the props every `Section` needs plus the collapse/expand-all control.
 */
export function useSections(storageKey: string, ids: readonly string[]) {
  const closed = usePreferencesStore((state) => state.sections[storageKey] ?? NO_SECTIONS);
  const toggleSection = usePreferencesStore((state) => state.toggleSection);
  const setSections = usePreferencesStore((state) => state.setSections);
  const toggle = (id: string) => toggleSection(storageKey, id);
  const allClosed = ids.every((id) => closed.includes(id));
  const toggleAll = () => setSections(storageKey, allClosed ? [] : [...ids]);
  return { section: { closed, onToggle: toggle }, allClosed, toggleAll };
}

export function CollapseAllButton({ allClosed, onClick }: { allClosed: boolean; onClick: () => void }) {
  return (
    <Button
      size="small"
      icon={allClosed ? <ColumnHeightOutlined /> : <VerticalAlignMiddleOutlined />}
      onClick={onClick}
    >
      {allClosed ? "Expand all" : "Collapse all"}
    </Button>
  );
}

type SectionProps = {
  id: string;
  title: ReactNode;
  /** Rendered after the title; clicks inside do not toggle the section. */
  extra?: ReactNode;
  closed: string[];
  onToggle: (id: string) => void;
  children: ReactNode;
};

/** Card with a clickable header that folds its body. */
export function Section({ id, title, extra, closed, onToggle, children }: SectionProps) {
  const open = !closed.includes(id);
  return (
    <div className="card">
      <div className="card-head">
        <button type="button" className="sec-head" aria-expanded={open} onClick={() => onToggle(id)}>
          <RightOutlined className="sec-chev" rotate={open ? 90 : 0} />
          <h3 className="section-title">{title}</h3>
        </button>
        {extra}
      </div>
      <Collapse open={open}>
        <div className="sec-body">{children}</div>
      </Collapse>
    </div>
  );
}
