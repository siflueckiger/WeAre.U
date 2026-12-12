import { describe, expect, it } from "vitest";
import { HEADING_STEP_MM, HeadingEstimator } from "../src/server/heading.js";

describe("HeadingEstimator", () => {
  it("is unknown until the Player has moved a full step", () => {
    const h = new HeadingEstimator();
    expect(h.update([0, 0])).toBeNull();
    expect(h.update([HEADING_STEP_MM - 1, 0])).toBeNull();
    expect(h.update([HEADING_STEP_MM, 0])).toBeCloseTo(0);
  });

  it("points up the field when walking towards A1", () => {
    const h = new HeadingEstimator();
    h.update([1000, 0]);
    expect(h.update([1000, 300])).toBeCloseTo(90);
  });

  it("ignores jitter below one step and keeps the last direction", () => {
    const h = new HeadingEstimator();
    h.update([0, 0]);
    h.update([300, 0]);
    expect(h.update([300, 100])).toBeCloseTo(0);
    expect(h.update([250, 50])).toBeCloseTo(0);
  });

  it("blends across 0/360 along the shorter arc", () => {
    const h = new HeadingEstimator();
    h.update([0, 0]);
    expect(h.update([282, -103])).toBeCloseTo(340, 0); // first step: ~340 deg
    const next = h.update([564, 0]); // second step: ~20 deg -> average ~0, not ~180
    expect(next! < 2 || next! > 358).toBe(true);
  });

  it("forgets the direction on reset", () => {
    const h = new HeadingEstimator();
    h.update([0, 0]);
    h.update([0, 300]);
    h.reset();
    expect(h.heading).toBeNull();
  });
});
