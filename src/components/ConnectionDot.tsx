import { Spin } from "antd";

export default function ConnectionDot({ reachable, busy = false }: { reachable: boolean; busy?: boolean }) {
  // Same transitional language as container rows: a spinner replaces the dot
  // while an action is in flight. The wrapper is sized to the small spinner
  // (14px) and inset from the left: Select clips its label (overflow: hidden)
  // and the rotating dots overhang the box by ~3px.
  if (busy) {
    return (
      <span
        style={{
          width: 14,
          height: 14,
          margin: "-4px 0 -4px 3px",
          flex: "0 0 auto",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          lineHeight: 0,
        }}
      >
        <Spin size="small" />
      </span>
    );
  }
  return (
    <span
      aria-hidden
      title={reachable ? "Reachable" : "Not reachable"}
      style={{
        width: 6,
        height: 6,
        flex: "0 0 auto",
        borderRadius: 99,
        background: reachable ? "var(--green)" : "var(--fog)",
      }}
    />
  );
}
