// Chart scale helpers: the 1-2-5 step sequence, and the zoom / shift / auto actions shared by the
// on-chart controls and the mouse-wheel handler.
import { get, updateTrace } from "./store";
import type { TraceScale } from "./store";
import type { Series } from "./display";

/** Next value in the 1-2-5 sequence up (dir = 1) or down (dir = −1). */
export function stepScale(v: number, dir: 1 | -1): number {
  const e = Math.floor(Math.log10(v));
  const m = +(v / 10 ** e).toPrecision(6);
  const seq = [1, 2, 5, 10];
  if (dir > 0) { const n = seq.find((x) => x > m + 1e-9) ?? 10; return n * 10 ** e; }
  const n = [...seq].reverse().find((x) => x < m - 1e-9);
  return n ? n * 10 ** e : 5 * 10 ** (e - 1);
}

/** The scale currently on screen for a trace (the computed one when auto is on). */
function shown(series: Series[], ti: number): TraceScale | null {
  return series.find((s) => s.traceIndex === ti && s.primary)?.scale ?? null;
}

/** Apply a scale action to the trace shown in a chart. */
export function adjustScale(series: Series[], ti: number, kind: "zoomIn" | "zoomOut" | "up" | "down" | "auto") {
  const t = get().traces[ti];
  if (!t) return;
  if (kind === "auto") { updateTrace(ti, { scale: { ...t.scale, auto: !t.scale.auto } }); return; }
  const cur = shown(series, ti) ?? t.scale;
  let { perDiv, ref } = cur;
  const refPos = cur.refPos;
  if (kind === "zoomIn") perDiv = stepScale(perDiv, -1);
  else if (kind === "zoomOut") perDiv = stepScale(perDiv, 1);
  else ref += (kind === "up" ? -1 : 1) * perDiv; // "up" moves the trace up on screen
  updateTrace(ti, { scale: { auto: false, perDiv, ref, refPos } });
}
