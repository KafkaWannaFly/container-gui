import { describe, expect, it } from "vitest";
import { useLogsFilterStore } from "./logsFilterStore";

describe("logsFilterStore", () => {
  it("keeps filter selections isolated per connection scope", () => {
    useLogsFilterStore.setState({ byScope: {} });
    const { setFilter } = useLogsFilterStore.getState();

    setFilter("docker-a|cluster-1", { selectedIds: ["docker:1"], level: "error", query: "timeout" });
    setFilter("docker-a|cluster-2", { selectedIds: ["docker:2"], level: "warn" });

    const s1 = useLogsFilterStore.getState().byScope["docker-a|cluster-1"];
    const s2 = useLogsFilterStore.getState().byScope["docker-a|cluster-2"];
    expect(s1).toMatchObject({ selectedIds: ["docker:1"], level: "error", query: "timeout", tail: "500" });
    expect(s2).toMatchObject({ selectedIds: ["docker:2"], level: "warn", query: "" });

    useLogsFilterStore.setState({ byScope: {} });
  });
});
