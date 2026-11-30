export default function ConnectionDot({ reachable }: { reachable: boolean }) {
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
