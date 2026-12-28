import { describe, expect, it } from "vitest";
import { conditionTone } from "./conditionTone";

describe("conditionTone", () => {
  it("returns amber for Unknown status regardless of condition type", () => {
    expect(conditionTone("Ready", "Unknown")).toBe("amber");
    expect(conditionTone("MemoryPressure", "Unknown")).toBe("amber");
    expect(conditionTone("CustomCondition", "Unknown")).toBe("amber");
  });

  it("maps negative and *Pressure conditions to coral when True and neutral when False", () => {
    expect(conditionTone("Failed", "True")).toBe("coral");
    expect(conditionTone("Failed", "False")).toBe("neutral");
    expect(conditionTone("DiskPressure", "True")).toBe("coral");
    expect(conditionTone("DiskPressure", "False")).toBe("neutral");
    expect(conditionTone("CustomPressure", "True")).toBe("coral");
    expect(conditionTone("CustomPressure", "False")).toBe("neutral");
  });

  it("maps ScalingLimited to amber when True and neutral when False", () => {
    expect(conditionTone("ScalingLimited", "True")).toBe("amber");
    expect(conditionTone("ScalingLimited", "False")).toBe("neutral");
  });

  it("maps positive conditions to green when True and coral when False", () => {
    expect(conditionTone("Ready", "True")).toBe("green");
    expect(conditionTone("Ready", "False")).toBe("coral");
    expect(conditionTone("Available", "False")).toBe("coral");
    expect(conditionTone("Complete", "True")).toBe("green");
  });

  it("maps other conditions to green when True and neutral when False", () => {
    expect(conditionTone("Synced", "True")).toBe("green");
    expect(conditionTone("Synced", "False")).toBe("neutral");
  });
});
