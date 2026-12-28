import { Button } from "antd";
import type { ReactNode } from "react";

export type FilterAction<T> = { label: string; next: T[]; disabled: boolean; pressed?: boolean };

/** Bulk actions under a filter's options. `extra` sits between All and Reset. */
export function filterActions<T extends string>(
  all: T[],
  defaults: T[],
  value: T[],
  onChange: (next: T[]) => void,
  extra: FilterAction<T>[] = [],
) {
  const isDefault = value.length === defaults.length && defaults.every((item) => value.includes(item));
  const allShown = all.length > 0 && all.every((item) => value.includes(item));
  const actions: FilterAction<T>[] = [
    // Toggles everything: clears when all are shown, selects all otherwise.
    { label: "All", next: allShown ? [] : all, disabled: all.length === 0, pressed: allShown },
    ...extra,
    { label: "Reset", next: defaults, disabled: isDefault },
  ];
  return (menu: ReactNode) => (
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
        {actions.map((action) => (
          <Button
            key={action.label}
            type="link"
            size="small"
            disabled={action.disabled}
            aria-pressed={action.pressed}
            onClick={() => onChange(action.next)}
          >
            {action.label}
          </Button>
        ))}
      </div>
    </>
  );
}
