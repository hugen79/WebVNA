import { describe, expect, it } from "vitest";
import {
  DEFAULT_SWEEP_SEGMENT_POINTS, MAX_SWEEP_POINTS, MAX_SWEEP_SEGMENTS, NANO_VNA_SPLICE_POINTS,
  SweepPlanError, XMap, planAutoSplice, planCwSplice, planHasGaps, planNormal, planSegments,
  planSweepSegments, sanitizeSegments,
} from "./sweepPlan";

const band = (start: number, stop: number, points = 101) => ({ start, stop, points });
const errorOf = (fn: () => unknown) => {
  try { fn(); } catch (e) { return e as SweepPlanError; }
  throw new Error("expected a SweepPlanError");
};

describe("planSegments (parity-pinned)", () => {
  it("returns one linear segment", () => {
    expect(planSegments(1e6, 100e6, 101, "linear")).toEqual([{ start: 1e6, stop: 100e6, points: 101 }]);
  });
  it("uses the CW frequency", () => {
    expect(planSegments(1e6, 100e6, 10, "cw", 50e6)).toEqual([{ start: 50e6, stop: 50e6, points: 10 }]);
  });
  it("splits log sweeps into short linear runs whose points sum to the request", () => {
    const segs = planSegments(1e6, 1e9, 201, "log");
    expect(segs.reduce((a, s) => a + s.points, 0)).toBe(201);
    expect(segs[0].start).toBe(Math.round(1e6));
    expect(segs[segs.length - 1].stop).toBe(Math.round(1e9));
  });
});

describe("custom segmented sweep planning", () => {
  it("reports each validation rule", () => {
    expect(errorOf(() => planSweepSegments([], 101)).key).toContain("at least one segment");
    expect(errorOf(() => planSweepSegments(Array.from({ length: 10 }, (_, i) => band(i * 20e6, i * 20e6 + 10e6)), 101)).key).toContain("at most {0} segments");
    expect(errorOf(() => planSweepSegments([band(1e6, 10e6, 1)], 101)).key).toContain("at least 2 points");
    expect(errorOf(() => planSweepSegments([band(10e6, 1e6, 101)], 101)).key).toContain("start frequency below");
    expect(errorOf(() => planSweepSegments([band(1e6, 10e6, 102)], 101)).arg).toBe(101);
    expect(errorOf(() => planSweepSegments([band(1e6, 10e6, 101), band(5e6, 20e6, 101)], 101)).key).toContain("overlap");
    expect(errorOf(() => planSweepSegments([band(1e6, 10e6, 101), { start: 1e6, stop: 2e6, points: 1 }], 101)).key).toContain("at least 2");
  });

  it("sorts bands, counts a shared boundary once and allows gaps", () => {
    const contiguous = planSweepSegments([band(10e6, 20e6), band(1e6, 10e6)], 101);
    expect(contiguous.segments.map((s) => s.start)).toEqual([1e6, 10e6]);
    expect(contiguous.totalPoints).toBe(201);
    expect(contiguous.passes[1].skipFirst).toBe(true);
    expect(planHasGaps(contiguous)).toBe(false);

    const gapped = planSweepSegments([band(1e6, 10e6), band(15e6, 20e6, 51)], 101);
    expect(gapped.totalPoints).toBe(152);
    expect(gapped.passes[1].skipFirst).toBe(false);
    expect(planHasGaps(gapped)).toBe(true);
  });

  it("rejects overlapping and malformed bands", () => {
    expect(errorOf(() => planSweepSegments([{ start: NaN, stop: 10e6, points: 11 }], 101)).key).toContain("non-finite");
    expect(planSweepSegments([{ start: 1e6, stop: 10e6, points: 11 }, { start: 10e6, stop: 20e6, points: 11 }], 101).totalPoints).toBe(21);
  });

  it("caps the total point count", () => {
    const bands = Array.from({ length: 9 }, (_, i) => band(10e6 + i * 10e6, 15e6 + i * 10e6, 8000));
    expect(errorOf(() => planSweepSegments(bands, 8000)).arg).toBe(MAX_SWEEP_POINTS);
  });

  it("caps the number of bands at nine", () => {
    expect(MAX_SWEEP_SEGMENTS).toBe(9);
    expect(DEFAULT_SWEEP_SEGMENT_POINTS).toBe(101);
    expect(MAX_SWEEP_SEGMENTS).toBe(9);
  });
});

describe("automatic splicing", () => {
  it("splits a linear sweep into contiguous passes with shared boundaries", () => {
    const plan = planAutoSplice(10e6, 20e6, 2001, 401);
    expect(plan.totalPoints).toBe(2001);
    expect(plan.passes).toHaveLength(5);
    expect(plan.passes.every((p) => p.points <= 401)).toBe(true);
    expect(plan.passes.slice(1).every((p) => p.skipFirst)).toBe(true);
    expect(plan.passes.map((p) => p.points).reduce((a, b) => a + b, 0)).toBe(2005);
  });

  it("groups a CW sweep evenly and never asks for a one-point final group", () => {
    const plan = planCwSplice(435e6, 801, 401);
    expect(plan.totalPoints).toBe(801);
    expect(plan.passes.map((p) => p.points)).toEqual([401, 400]);
    expect(plan.passes.every((p) => p.points >= 2)).toBe(true);
    // A final group of one sample would be refused by the device: ask for two and keep the first.
    const short = planCwSplice(435e6, 3, 2);
    expect(short.passes.map((p) => p.points)).toEqual([2, 2]);
    expect(short.passes.map((p) => p.take || p.points)).toEqual([2, 1]);
    expect(short.passes.map((p) => p.take || p.points).reduce((a, b) => a + b, 0)).toBe(3);
  });

  it("keeps short normal sweeps as one pass", () => {
    expect(planNormal(10e6, 20e6, 401, "linear", undefined, 401).passes).toHaveLength(1);
    expect(planNormal(10e6, 20e6, 401, "cw", 15e6, 401).passes).toHaveLength(1);
  });

  it("auto-splices oversized linear sweeps", () => {
    const plan = planNormal(10e6, 20e6, 2001, "linear", undefined, 401);
    expect(plan.passes).toHaveLength(5);
    expect(plan.totalPoints).toBe(2001);
    expect(plan.passes.every((p) => p.points <= 401)).toBe(true);
  });

  it("builds the fewest linear passes for an oversized log sweep", () => {
    const plan = planNormal(1e6, 1e9, 2001, "log", undefined, 401);
    expect(plan.totalPoints).toBe(2001);
    expect(plan.passes).toHaveLength(5);
    expect(plan.passes.every((p) => p.points <= 401)).toBe(true);
    expect(plan.passes[0].start).toBeCloseTo(1e6, 0);
    expect(plan.passes[plan.passes.length - 1].stop).toBeCloseTo(1e9, 0);
  });

  it("splits a log segment when the device limit is below the planner's segment size", () => {
    const plan = planNormal(1e6, 10e6, 201, "log", undefined, 8);
    expect(plan.totalPoints).toBe(201);
    expect(plan.passes.every((p) => p.points <= 8)).toBe(true);
  });

  it("keeps the nanoVNA splice limit constant", () => {
    expect(NANO_VNA_SPLICE_POINTS).toBe(2001);
  });
});

describe("XMap", () => {
  const m = new XMap([band(1e6, 10e6), band(20e6, 30e6, 51), band(40e6, 50e6, 51)]);

  it("is the identity without gaps", () => {
    expect(m.isCompressed()).toBe(true);
    expect(m.isMultiBand()).toBe(true);
    const contiguous = new XMap([band(1e6, 10e6), band(10e6, 20e6)]);
    expect(contiguous.isActive()).toBe(true);
    expect(contiguous.isMultiBand()).toBe(true);
    expect(contiguous.isCompressed()).toBe(false);
    expect(contiguous.display(15e6)).toBe(15e6);
    expect(contiguous.inGap(15e6)).toBe(false);
    expect(contiguous.keepMeasured([])).toBeNull();
  });

  it("removes only real gaps and inverts cleanly", () => {
    expect(m.display(1e6)).toBe(1e6);
    expect(m.display(10e6)).toBe(10e6);
    expect(m.display(20e6)).toBe(10e6);
    expect(m.display(30e6)).toBe(20e6);
    expect(m.display(40e6)).toBe(20e6);
    expect(m.display(50e6)).toBe(30e6);
    expect(m.span()).toEqual([1e6, 30e6]);
    for (const f of [1e6, 5e6, 10e6, 25e6, 30e6, 45e6, 50e6]) {
      expect(Math.abs(m.freq(m.display(f)) - f)).toBeLessThan(1);
    }
  });

  it("detects gaps, breaks and in-gap samples", () => {
    expect(m.inGap(15e6)).toBe(true);
    expect(m.inGap(25e6)).toBe(false);
    expect(m.breaksBetween(10e6, 20e6)).toBe(true);
    expect(m.breaksBetween(5e6, 25e6)).toBe(true);
    expect(m.breaksBetween(20e6, 25e6)).toBe(false);
    expect(m.breaksBetween(30e6, 40e6)).toBe(true);
    expect(m.breaksBetween(40e6, 45e6)).toBe(false);
    const pts = [5e6, 15e6, 25e6, 35e6, 45e6].map((f) => ({ f, s11: [0, 0] as [number, number], s21: [0, 0] as [number, number] }));
    expect(m.keepMeasured(pts)!.map((p) => p.f)).toEqual([5e6, 25e6, 45e6]);
  });
});

describe("sanitizeSegments", () => {
  it("keeps well-formed bands and clamps malformed data", () => {
    expect(sanitizeSegments(undefined)).toEqual([]);
    expect(sanitizeSegments([{ start: 1e6, stop: 10e6, points: 1 }])).toEqual([{ start: 1e6, stop: 10e6, points: 2 }]);
    expect(sanitizeSegments([{ start: 1e6, stop: NaN, points: 101 }])).toEqual([]);
    expect(sanitizeSegments(Array.from({ length: 12 }, (_, i) => band(i * 1e6, i * 1e6 + 1e5)))).toHaveLength(MAX_SWEEP_SEGMENTS);
  });
});
