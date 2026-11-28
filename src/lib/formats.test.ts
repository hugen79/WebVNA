import { describe, it, expect } from "vitest";
import { traceValues } from "./formats";
import type { SweepPoint } from "./litevna";

const data: SweepPoint[] = Array.from({ length: 128 }, (_, i) => ({
  f: 1e6 * (i + 1),
  s11: [0.5 * Math.cos(i / 10), 0.5 * Math.sin(i / 10)],
  s21: [0.1, 0.05],
}));

describe("traceValues memoisation", () => {
  it("returns the same array for the same sweep/channel/format", () => {
    const a = traceValues(data, "s11", "logmag");
    const b = traceValues(data, "s11", "logmag");
    expect(b).toBe(a);
  });

  it("keeps channel and format apart and computes the right values", () => {
    const a = traceValues(data, "s11", "logmag");
    const b = traceValues(data, "s11", "phase");
    const c = traceValues(data, "s21", "logmag");
    expect(b).not.toBe(a);
    expect(c).not.toBe(a);
    expect(a[0]).toBeCloseTo(20 * Math.log10(Math.hypot(0.5, 0)), 6);
  });

  it("does not cache tiny slices", () => {
    const a = traceValues([data[0]], "s11", "logmag");
    const b = traceValues([data[0]], "s11", "logmag");
    expect(b).not.toBe(a);
    expect(b[0]).toBe(a[0]);
  });

  it("handles an empty sweep", () => {
    expect(traceValues([], "s11", "logmag").length).toBe(0);
  });
});
