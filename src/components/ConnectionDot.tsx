import { Spin } from "antd";

export default function ConnectionDot({ reachable, busy = false }: { reachable: boolean; busy?: boolean }) {
  // Same transitional language as container rows: a spinner replaces the dot
  // while an action is in flight. The wrapper keeps the 6px footprint so the
  // row doesn't shift when the spinner appears.
  if (busy) {
    return (
      <span
        style={{
          width: 6,
          height: 6,
          flex: "0 0 auto",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Spin size="small" style={{ fontSize: 6 }} />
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
