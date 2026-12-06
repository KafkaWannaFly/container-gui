import { Spin } from "antd";

export default function ConnectionDot({ reachable, busy = false }: { reachable: boolean; busy?: boolean }) {
  // Same transitional language as container rows: a spinner replaces the dot
  // while an action is in flight.
  if (busy) return <Spin size="small" />;
  return (
    <span
      aria-hidden
      title={reachable ? "Engine reachable" : "Engine not reachable"}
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
