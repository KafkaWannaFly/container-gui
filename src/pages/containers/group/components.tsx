import { Button, Checkbox, Dropdown } from "antd";
import { useState } from "react";
import { ColumnHeightOutlined, DownOutlined, VerticalAlignMiddleOutlined } from "../../../components/icons";
import type { ContainerSummary } from "../../../types/docker";

/** "Containers ▾" chip with a checklist, shared by the Logs and Monitor tabs.
 * `hidden` holds the ids that are filtered out. */
export function ContainerFilter({
  containers,
  hidden,
  setHidden,
  nameOf,
  colorOf,
}: {
  containers: ContainerSummary[];
  hidden: string[];
  setHidden: (ids: string[]) => void;
  nameOf: (ctr: ContainerSummary) => string;
  colorOf: (ctr: ContainerSummary) => string;
}) {
  const shown = containers.filter((ctr) => !hidden.includes(ctr.id));
  const toggle = (id: string) =>
    setHidden(hidden.includes(id) ? hidden.filter((x) => x !== id) : [...hidden, id]);
  const only = (id: string) => setHidden(containers.filter((ctr) => ctr.id !== id).map((ctr) => ctr.id));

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
            }}
          >
            <Checkbox
              className="g-inactive-row"
              style={{ cursor: "pointer", margin: 0, gap: 0 }}
              styles={{
                label: {
                  flex: 1,
                  minWidth: 0,
                  display: "flex",
                  alignItems: "center",
                  paddingInlineStart: 8,
                  paddingInlineEnd: 0,
                },
              }}
              checked={hidden.length === 0}
              indeterminate={hidden.length > 0 && shown.length > 0}
              onChange={() => setHidden(hidden.length === 0 ? containers.map((ctr) => ctr.id) : [])}
            >
              <span>All containers</span>
              <span className="n mono" style={{ marginLeft: "auto", color: "var(--ash)" }}>
                {shown.length} / {containers.length}
              </span>
            </Checkbox>
            {containers.map((ctr) => (
              <div key={ctr.id} className="g-inactive-row">
                <Checkbox
                  style={{ flex: 1, minWidth: 0, margin: 0, gap: 0, cursor: "pointer" }}
                  styles={{
                    label: {
                      flex: 1,
                      minWidth: 0,
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      paddingInlineStart: 8,
                      paddingInlineEnd: 0,
                    },
                  }}
                  checked={!hidden.includes(ctr.id)}
                  onChange={() => toggle(ctr.id)}
                >
                  <span
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 99,
                      background: colorOf(ctr),
                      flex: "0 0 auto",
                    }}
                  />
                  <span className="truncate">{nameOf(ctr)}</span>
                </Checkbox>
                <Button
                  type="link"
                  className="link-btn"
                  style={{ marginLeft: "auto", fontSize: 12 }}
                  onClick={() => only(ctr.id)}
                >
                  only
                </Button>
              </div>
            ))}
          </div>
        )}
      >
        <span className="g-chip">
          <span className="dots">
            {shown.map((ctr) => (
              <i key={ctr.id} style={{ background: colorOf(ctr) }} />
            ))}
          </span>
          Containers
          <span className="n mono">
            {shown.length === containers.length ? "all" : `${shown.length} / ${containers.length}`}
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

export { Section } from "../../../components/Section";

export function useSections(ids: string[]) {
  const [closed, setClosed] = useState<string[]>([]);
  const toggle = (id: string) =>
    setClosed((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  const allClosed = ids.every((id) => closed.includes(id));
  const button = (
    <Button
      size="small"
      icon={allClosed ? <ColumnHeightOutlined /> : <VerticalAlignMiddleOutlined />}
      onClick={() => setClosed(allClosed ? [] : ids)}
    >
      {allClosed ? "Expand all" : "Collapse all"}
    </Button>
  );
  return { closed, onToggle: toggle, button };
}
