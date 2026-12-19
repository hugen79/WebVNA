// Sweep planning: the device only sweeps linear segments, so a logarithmic sweep is a
// series of short runs, and a sweep that asks for more points than one device pass carries
// is split into contiguous passes that are stitched automatically. Ported from RustVNA's
// `vna_core::sweep_plan`; `planSegments` (the short linear runs of a log sweep) keeps the
// WebView planner's exact shape.

import type { SweepPoint } from "./litevna";

export type SweepModeName = "linear" | "log" | "cw";

export interface SweepSegment {
  start: number;
  stop: number;
  points: number;
}

/** One device pass of a sweep: a linear segment plus how the host joins it. */
export interface SweepPass {
  start: number;
  stop: number;
  points: number;
  /** Drop the first sample: it repeats the previous pass's boundary frequency. */
  skipFirst: boolean;
  /** Keep only this many samples from the pass; 0 keeps all. */
  take: number;
}

/** A validated sweep: the user-visible bands plus the device passes that measure them. */
export interface SweepPlan {
  segments: SweepSegment[];
  passes: SweepPass[];
  totalPoints: number;
  start: number;
  stop: number;
}

/** Maximum number of bands in a custom segmented sweep. */
export const MAX_SWEEP_SEGMENTS = 9;
/** Default point count of a newly added band. */
export const DEFAULT_SWEEP_SEGMENT_POINTS = 101;
/** Largest trace the app's charts, markers and exports support. */
export const MAX_SWEEP_POINTS = 65535;
/** Extra normal-sweep points a nanoVNA family device may ask for on top of its own per-pass
 * limit: the sweep is split into several device passes and stitched automatically. */
export const NANO_VNA_SPLICE_POINTS = 2001;

export type PlanMode = SweepModeName;

function passContiguous(start: number, stop: number, points: number, skipFirst: boolean): SweepPass {
  return { start, stop, points, skipFirst, take: 0 };
}

/** Error class whose message is the English i18n key; the UI translates it and
 * substitutes the single numeric argument when the key has `{0}`. */
export class SweepPlanError extends Error {
  readonly key: string;
  readonly arg?: number;
  constructor(key: string, arg?: number) {
    super(key);
    this.key = key;
    this.arg = arg;
    this.name = "SweepPlanError";
  }
}

export function planErrorText(t: (key: string, ...args: (string | number)[]) => string, e: SweepPlanError): string {
  return e.arg != null ? t(e.key, e.arg) : t(e.key);
}

/** Build the segment list for a sweep plan (linear, CW, or approximated logarithmic). */
export function planSegments(start: number, stop: number, points: number, mode: SweepModeName, cwHz?: number): SweepSegment[] {
  if (mode === "cw") { const f = cwHz ?? start; return [{ start: f, stop: f, points }]; }
  if (mode === "linear" || points < 4 || start <= 0 || stop <= start) return [{ start, stop, points }];
  // Log: geometric points grouped into short linear runs (the device only sweeps linearly).
  const freqs = Array.from({ length: points }, (_, i) => start * Math.pow(stop / start, i / (points - 1)));
  const per = Math.max(2, Math.min(64, Math.round(points / 24)));
  const segs: SweepSegment[] = [];
  for (let i = 0; i < points; i += per) {
    const n = Math.min(per, points - i);
    segs.push({ start: Math.round(freqs[i]), stop: Math.round(freqs[i + n - 1]), points: n });
  }
  return segs;
}

/** True when adjacent custom bands have a real unswept gap (more than the 1 Hz tolerance
 * the chart and TDR use). TDR and calibration capture are refused then. */
export function planHasGaps(plan: SweepPlan): boolean {
  for (let i = 1; i < plan.segments.length; i++) {
    if (plan.segments[i].start > plan.segments[i - 1].stop + 1) return true;
  }
  return false;
}

/**
 * Validate and plan a custom segmented sweep.
 *
 * Bands may be entered in any order; they are sorted here. Overlapping bands are rejected
 * (a shared endpoint is allowed and its duplicate boundary sample is counted once). The
 * device's frequency range is not checked here because the planner does not know the
 * device; the UI validates it.
 */
export function planSweepSegments(input: SweepSegment[], maxPointsPerSegment: number): SweepPlan {
  if (!input.length) throw new SweepPlanError("A segmented sweep needs at least one segment.");
  if (input.length > MAX_SWEEP_SEGMENTS) throw new SweepPlanError("A segmented sweep supports at most {0} segments.", MAX_SWEEP_SEGMENTS);
  const segments = input.map((s) => ({ ...s }));
  for (const s of segments) {
    if (!isFinite(s.start) || !isFinite(s.stop)) throw new SweepPlanError("A segmented sweep has a non-finite frequency.");
    if (s.start >= s.stop) throw new SweepPlanError("Each segment needs a start frequency below its stop frequency.");
    if (s.points < 2) throw new SweepPlanError("Each segment needs at least 2 points.");
    if (maxPointsPerSegment < 2 || s.points > maxPointsPerSegment) throw new SweepPlanError("The device supports at most {0} points per segment.", maxPointsPerSegment);
  }
  segments.sort((a, b) => a.start - b.start || a.stop - b.stop);
  for (let i = 1; i < segments.length; i++) {
    if (segments[i].start < segments[i - 1].stop) throw new SweepPlanError("Sweep segments overlap. Move their start/stop frequencies apart.");
  }
  let total = 0;
  for (let i = 0; i < segments.length; i++) {
    total += segments[i].points;
    if (i > 0 && segments[i].start === segments[i - 1].stop) total -= 1; // contiguous bands measure their shared boundary once
  }
  if (total > MAX_SWEEP_POINTS) throw new SweepPlanError("A segmented sweep cannot exceed {0} points.", MAX_SWEEP_POINTS);
  const passes = segments.map((s, i) => passContiguous(s.start, s.stop, s.points, i > 0 && s.start === segments[i - 1].stop));
  return { segments, passes, totalPoints: total, start: segments[0].start, stop: segments[segments.length - 1].stop };
}

/**
 * Split one linear range into contiguous device passes no larger than the per-pass limit.
 * The passes share their boundary frequencies (skipped once when joining), so the result
 * has exactly `totalPoints` samples.
 */
export function planAutoSplice(start: number, stop: number, totalPoints: number, maxPointsPerSegment: number): SweepPlan {
  if (!isFinite(start) || !isFinite(stop) || start >= stop) throw new SweepPlanError("An automatic spliced sweep needs a start frequency below its stop frequency.");
  if (totalPoints < 2) throw new SweepPlanError("An automatic spliced sweep needs at least 2 points.");
  if (totalPoints > MAX_SWEEP_POINTS) throw new SweepPlanError("A sweep cannot exceed {0} points.", MAX_SWEEP_POINTS);
  if (maxPointsPerSegment < 2) throw new SweepPlanError("The device does not support a sweep.");
  const stride = maxPointsPerSegment - 1;
  const count = Math.ceil((totalPoints - 1) / stride);
  const step = (stop - start) / (totalPoints - 1);
  const passes: SweepPass[] = [];
  let previousStop = start;
  for (let s = 0; s < count; s++) {
    const first = s * stride;
    const last = Math.min(totalPoints - 1, first + stride);
    const passStart = s === 0 ? start : previousStop;
    const passStop = last === totalPoints - 1 ? stop : start + step * last;
    passes.push(passContiguous(passStart, passStop, last - first + 1, s > 0));
    previousStop = passStop;
  }
  const segments = passes.map((p) => ({ start: p.start, stop: p.stop, points: p.points }));
  return { segments, passes, totalPoints, start, stop };
}

/**
 * A zero-span sweep larger than one device pass: repeat the frequency in groups. The trace
 * is a sequence of samples, so duplicate frequencies are intentional. The samples are
 * distributed evenly so the final group is never a single sample (devices clamp a request
 * to at least two points); when it would be one, the device is asked for two and only the
 * first is kept (`take`).
 */
export function planCwSplice(hz: number, totalPoints: number, maxPointsPerSegment: number): SweepPlan {
  if (totalPoints < 2) throw new SweepPlanError("Each segment needs at least 2 points.");
  if (totalPoints > MAX_SWEEP_POINTS) throw new SweepPlanError("A sweep cannot exceed {0} points.", MAX_SWEEP_POINTS);
  if (maxPointsPerSegment < 2) throw new SweepPlanError("The device does not support a sweep.");
  const passes: SweepPass[] = [];
  if (totalPoints <= maxPointsPerSegment) {
    passes.push(passContiguous(hz, hz, totalPoints, false));
  } else {
    const groups = Math.max(1, Math.ceil(totalPoints / maxPointsPerSegment));
    const base = Math.floor(totalPoints / groups);
    const extra = totalPoints % groups;
    for (let g = 0; g < groups; g++) {
      const count = base + (g < extra ? 1 : 0);
      const request = Math.max(2, count);
      const pass = passContiguous(hz, hz, request, false);
      if (count < request) pass.take = count;
      passes.push(pass);
    }
  }
  return { segments: [{ start: hz, stop: hz, points: totalPoints }], passes, totalPoints, start: hz, stop: hz };
}

/**
 * Plan a normal linear, logarithmic or zero-span sweep for a device whose per-pass point
 * limit is `maxPointsPerSegment`.
 */
export function planNormal(start: number, stop: number, points: number, mode: SweepModeName, cwHz: number | undefined, maxPointsPerSegment: number): SweepPlan {
  if (points > MAX_SWEEP_POINTS) throw new SweepPlanError("A sweep cannot exceed {0} points.", MAX_SWEEP_POINTS);
  const maxPoints = Math.max(2, maxPointsPerSegment);
  if (mode === "cw") return planCwSplice(cwHz ?? start, Math.max(2, points), maxPoints);
  if (Math.abs(stop - start) < 1) return planCwSplice(cwHz ?? start, Math.max(2, points), maxPoints);
  if (mode === "log" && start > 0 && start < stop && points >= 4) {
    if (points > maxPoints) {
      // Oversized log sweep: the fewest linear passes whose per-pass intervals fit the
      // device (each pass runs between two geometric points of the log grid). The manager
      // starts every follow-up pass at the previous pass's actual last sample and drops
      // the repeated boundary, so rounding devices still join seamlessly.
      const intervals = points - 1;
      const maxIntervals = maxPoints - 1;
      const segs = Math.max(1, Math.ceil(intervals / maxIntervals));
      const base = Math.floor(intervals / segs);
      const extra = intervals % segs;
      const ratio = stop / start;
      const pointHz = (offset: number) => start * Math.pow(ratio, offset / (points - 1));
      const out: SweepSegment[] = [];
      const passes: SweepPass[] = [];
      let offset = 0;
      for (let s = 0; s < segs; s++) {
        const per = base + (s < extra ? 1 : 0) + 1;
        const a = pointHz(offset);
        offset += per - 1;
        const b = pointHz(offset);
        out.push({ start: a, stop: b, points: per });
        passes.push(passContiguous(a, b, per, s > 0));
      }
      return { segments: out, passes, totalPoints: points, start, stop };
    }
    // Within the device limit: the short linear segments the WebView planner uses; a
    // device limit below one segment's size splits that segment.
    const segments = planSegments(start, stop, points, "log");
    const total = segments.reduce((a, s) => a + s.points, 0);
    const out: SweepSegment[] = [];
    const passes: SweepPass[] = [];
    for (const seg of segments) {
      if (seg.points <= maxPoints) {
        out.push({ ...seg });
        passes.push(passContiguous(seg.start, seg.stop, seg.points, false));
      } else {
        const sub = planAutoSplice(seg.start, seg.stop, seg.points, maxPoints);
        out.push(...sub.segments);
        passes.push(...sub.passes);
      }
    }
    return { segments: out, passes, totalPoints: total, start, stop };
  }
  if (points > maxPoints) return planAutoSplice(start, stop, points, maxPoints);
  const n = Math.max(2, points);
  return { segments: [{ start, stop, points: n }], passes: [passContiguous(start, stop, n, false)], totalPoints: n, start, stop };
}

/** Sanitize persisted/imported custom bands: at most nine finite bands, point counts in range. */
export function sanitizeSegments(input: unknown): SweepSegment[] {
  if (!Array.isArray(input)) return [];
  const out: SweepSegment[] = [];
  for (const row of input) {
    if (!row || typeof row !== "object") continue;
    const s = row as Record<string, unknown>;
    const start = typeof s.start === "number" && isFinite(s.start) ? s.start : null;
    const stop = typeof s.stop === "number" && isFinite(s.stop) ? s.stop : null;
    if (start == null || stop == null) continue;
    const points = Math.max(2, Math.min(MAX_SWEEP_POINTS, typeof s.points === "number" && isFinite(s.points) ? Math.round(s.points) : DEFAULT_SWEEP_SEGMENT_POINTS));
    out.push({ start, stop, points });
    if (out.length >= MAX_SWEEP_SEGMENTS) break;
  }
  return out;
}

/**
 * Frequency mapping of a custom segmented sweep: unswept gaps are removed from the x axis
 * so each band keeps its own width. With no gaps (or no plan) the mapping is the identity.
 * A sample inside an unswept gap clamps to the next band edge, so only overlays that are
 * not part of the measured data (reference, memory, limits) need filtering.
 */
export class XMap {
  readonly segments: SweepSegment[];
  private readonly compress: boolean;
  constructor(segments: SweepSegment[] = []) {
    this.segments = segments.map((s) => ({ ...s }));
    this.compress = this.segments.some((s, i) => i > 0 && s.start > this.segments[i - 1].stop + 1);
  }

  /** True when at least one real unswept gap is removed from the axis. */
  isCompressed(): boolean { return this.compress; }
  /** True when a custom segmented plan (one or more bands) drives the axis. */
  isActive(): boolean { return this.segments.length > 0; }
  /** True when more than one band is drawn: band boundaries get separators and labels. */
  isMultiBand(): boolean { return this.segments.length > 1; }
  bands(): SweepSegment[] { return this.segments; }

  private removedBefore(index: number): number {
    let removed = 0;
    const last = Math.min(index, this.segments.length - 1);
    for (let i = 1; i <= last; i++) removed += Math.max(0, this.segments[i].start - this.segments[i - 1].stop);
    return removed;
  }

  /** Real frequency -> display frequency (Hz minus every earlier gap). */
  display(hz: number): number {
    if (!this.compress || !this.segments.length) return hz;
    for (let i = 0; i < this.segments.length; i++) {
      const seg = this.segments[i], removed = this.removedBefore(i);
      if (hz <= seg.stop) {
        if (hz < seg.start) return seg.start - removed;
        return hz - removed;
      }
    }
    const last = this.segments.length - 1;
    return this.segments[last].stop - this.removedBefore(last);
  }

  /** Display frequency -> real frequency (piecewise inverse). */
  freq(display: number): number {
    if (!this.compress || !this.segments.length) return display;
    for (let i = 0; i < this.segments.length; i++) {
      const seg = this.segments[i], removed = this.removedBefore(i);
      const lo = seg.start - removed, hi = seg.stop - removed;
      if (display <= hi + 1e-12) {
        if (display < lo) return seg.start;
        return display + removed;
      }
    }
    return this.segments[this.segments.length - 1].stop;
  }

  /** Display span of the whole configured plan, when there is one. */
  span(): [number, number] | null {
    if (!this.segments.length) return null;
    const first = this.segments[0], last = this.segments[this.segments.length - 1];
    return [this.display(first.start), this.display(last.stop)];
  }

  /** True when `hz` lies in an unswept gap (or outside the configured plan). */
  inGap(hz: number): boolean {
    if (!this.compress || !this.segments.length) return false;
    return !this.segments.some((seg) => hz >= seg.start - 1 && hz <= seg.stop + 1);
  }

  /** True when going from `prev` to `next` crosses a real unswept gap. */
  breaksBetween(prev: number, next: number): boolean {
    if (!this.compress) return false;
    for (let i = 1; i < this.segments.length; i++) {
      const a = this.segments[i - 1], b = this.segments[i];
      if (b.start > a.stop + 1 && prev <= a.stop + 1 && next >= b.start - 1) return true;
    }
    return false;
  }

  /** Filter a reference/memory trace for a compressed axis: samples inside unswept gaps
   * are dropped instead of being clamped onto a band edge. Null when no filtering is needed. */
  keepMeasured(points: SweepPoint[]): SweepPoint[] | null {
    if (!this.compress) return null;
    return points.filter((p) => !this.inGap(p.f));
  }
}
