import { useMemo, useRef, useState } from "react";
import { useStore, set, updateMarker, chartPlan, tdrEnabled } from "../store";
import { rectSeries, cssVar, valueText, limitOutcome, type Series } from "../display";
import { useCanvas } from "../hooks/useCanvas";
import { fmtHz, fmtHzShort, si } from "../lib/units";
import { FORMAT_BY_ID } from "../lib/formats";
import { restartIfRunning } from "../controller";
import { ChartTools } from "./ChartTools";
import { ScaleTools } from "./ScaleTools";
import { useT, tr } from "../i18n";
import { XMap } from "../lib/sweepPlan";

const DIV_Y = 12, DIV_X = 10;
const M = { l: 62, r: 58, t: 40, b: 56 };
/** Plot margins, also used by the overlay chart to inscribe the Smith grid. */
export const RECT_MARGINS = M;

export function RectChart({ chartIndex, onMarkers, layer = false }: { chartIndex: number; onMarkers: () => void; layer?: boolean }) {
  const s = useStore();
  const tl = useT();
  const { data, traces, activeTrace, memories, refs, markers, activeMarker, deltaRef, sweepMode, maximizedChart, limit, lang } = s;
  // A gapped segmented plan disables TDR even when the stored switch is still on.
  const tdr = { ...s.tdr, enabled: tdrEnabled(s) };
  const { series, xKind } = useMemo(() => rectSeries(s, chartIndex),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, traces, activeTrace, memories, refs, s.tdr, s.segmentedSweep, s.segments, s.dataPlan, s.raw.length, lang, chartIndex]);
  // Frequency mapping of a custom segmented plan: unswept gaps are removed from the axis.
  const chartSegments = chartPlan(s);
  const chartKey = chartSegments.map((seg) => `${seg.start}/${seg.stop}/${seg.points}`).join(";");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const xmap = useMemo(() => new XMap(chartSegments), [chartKey]);
  const limitTrace = limit.enabled ? traces[limit.trace] : null;
  const limitHere = limitTrace != null && limitTrace.chart === chartIndex && !FORMAT_BY_ID[limitTrace.format].circular;
  const lim = useMemo(() => (limitHere ? limitOutcome(s) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [limitHere, limit, data, traces, memories]);
  const [hover, setHover] = useState<number | null>(null);
  const [zoom, setZoom] = useState<[number, number] | null>(null);
  const drag = useRef<"marker" | "zoom" | null>(null);
  const wrap = useRef<HTMLDivElement>(null);

  const xr = useMemo(() => {
    // A custom segmented plan drives the frequency axis: its bands bound the plot. A gapped
    // plan compresses the unswept bands away and uses its own ticker below.
    if (xKind === "freq" && xmap.isActive()) {
      const first = xmap.bands()[0], last = xmap.bands()[xmap.bands().length - 1];
      const lo = first.start, hi = last.stop;
      const log = !xmap.isCompressed() && sweepMode === "log" && lo > 0;
      return { lo, hi, log, zero: false };
    }
    // Zero span: CW mode (every point on the CW frequency) or start == stop. All samples then share
    // one frequency, so the plot spreads them across the width by sample index instead of collapsing
    // them onto a single pixel column.
    if (xKind === "freq" && (sweepMode === "cw" || s.stop <= s.start)) {
      const f = sweepMode === "cw" ? s.cwFreq : s.start;
      return { lo: f, hi: f, log: false, zero: true };
    }
    let lo: number, hi: number;
    if (xKind === "freq") { lo = s.start; hi = s.stop; }
    else {
      lo = Infinity; hi = -Infinity;
      for (const se of series) if (se.x.length) { lo = Math.min(lo, se.x[0]); hi = Math.max(hi, se.x[se.x.length - 1]); }
      if (!isFinite(lo)) { lo = 0; hi = 1; }
    }
    if (hi <= lo) hi = lo + 1;
    return { lo, hi, log: xKind === "freq" && sweepMode === "log" && lo > 0, zero: false };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [series, xKind, sweepMode, s.start, s.stop, s.cwFreq, xmap]);

  const geom = (w: number, h: number) => {
    const pw = w - M.l - M.r, ph = h - M.t - M.b;
    // On a gap-compressed segmented axis the frequency is mapped onto the gap-free display
    // coordinate first; otherwise this is the identity.
    const compressed = xKind === "freq" && xmap.isCompressed();
    const dlo = compressed ? xmap.display(xr.lo) : xr.lo;
    const dhi = compressed ? xmap.display(xr.hi) : xr.hi;
    // In zero span the draw loop derives x from the sample index; anything that asks for a real
    // frequency (markers, limit lines) lands in the middle of the plot.
    const xToPx = (x: number) => {
      if (xr.zero) return M.l + pw / 2;
      const v = compressed ? xmap.display(x) : x;
      return M.l + (xr.log ? Math.log(v / dlo) / Math.log(dhi / dlo) : (v - dlo) / (dhi - dlo)) * pw;
    };
    const pxToX = (px: number) => {
      if (xr.zero) return xr.lo;
      const t = Math.min(1, Math.max(0, (px - M.l) / pw));
      if (compressed) return xmap.freq(dlo + t * (dhi - dlo));
      return xr.log ? xr.lo * Math.pow(xr.hi / xr.lo, t) : xr.lo + t * (xr.hi - xr.lo);
    };
    return { pw, ph, xToPx, pxToX };
  };

  const xLabel = (x: number) => (xKind === "freq" ? fmtHzShort(x) : xKind === "distance" ? `${x.toFixed(x < 10 ? 2 : 1)} m` : si(x, "s", 3));

  const canvas = useCanvas((ctx, w, h) => {
    const { pw, ph, xToPx } = geom(w, h);
    const fg = cssVar("--chart-fg"), grid = cssVar("--grid"), gridStrong = cssVar("--grid-strong");
    ctx.clearRect(0, 0, w, h);
    ctx.font = "11px system-ui, sans-serif";
    // grid
    ctx.strokeStyle = grid; ctx.lineWidth = 1;
    for (let i = 0; i <= DIV_Y; i++) { const y = Math.round(M.t + (ph * i) / DIV_Y) + 0.5; ctx.beginPath(); ctx.moveTo(M.l, y); ctx.lineTo(M.l + pw, y); ctx.stroke(); }
    ctx.fillStyle = fg; ctx.textAlign = "center"; ctx.textBaseline = "top";
    if (xr.zero) {
      // Zero span: the x axis has no frequency range, so keep the division grid and label the axis
      // with the single frequency being swept.
      for (let i = 0; i <= DIV_X; i++) {
        const x = Math.round(M.l + (pw * i) / DIV_X) + 0.5;
        ctx.beginPath(); ctx.moveTo(x, M.t); ctx.lineTo(x, M.t + ph); ctx.stroke();
      }
      ctx.fillText(`${xLabel(xr.lo)} · ${tr("CW (zero span)")}`, M.l + pw / 2, M.t + ph + 6);
    } else if (xKind === "freq" && xmap.isCompressed()) {
      // Gap-compressed custom plan: one tick at every band edge. A real unswept gap labels
      // the two frequencies on its sides ("200M | 300M"); contiguous plans keep the normal
      // ticker (their separators are drawn with the traces below).
      const bands = xmap.bands();
      let removed = 0, prevStop = 0;
      const ticks: [number, string][] = [];
      bands.forEach((seg, i) => {
        if (i > 0) removed += Math.max(0, seg.start - prevStop);
        let label = fmtHzShort(seg.start);
        if (i > 0 && seg.start > prevStop + 1) label = `${fmtHzShort(prevStop)} | ${fmtHzShort(seg.start)}`;
        ticks.push([seg.start - removed, label]);
        if (i === bands.length - 1) ticks.push([seg.stop - removed, fmtHzShort(seg.stop)]);
        prevStop = seg.stop;
      });
      const dlo = xmap.display(xr.lo), dhi = xmap.display(xr.hi);
      const dxToPx = (dx: number) => M.l + (dhi > dlo ? (dx - dlo) / (dhi - dlo) : 0) * pw;
      const narrow = pw < 460 && ticks.length > 4;
      ticks.forEach(([dx, label], i) => {
        const x = Math.round(dxToPx(dx)) + 0.5;
        ctx.beginPath(); ctx.moveTo(x, M.t); ctx.lineTo(x, M.t + ph); ctx.stroke();
        const hide = narrow && i > 0 && i + 1 < ticks.length;
        if (!hide) ctx.fillText(label, x, M.t + ph + 6);
      });
    } else {
      const xt: number[] = [];
      if (xr.log) { for (let e = Math.floor(Math.log10(xr.lo)); e <= Math.ceil(Math.log10(xr.hi)); e++) for (const m of [1, 2, 5]) { const v = m * 10 ** e; if (v >= xr.lo && v <= xr.hi) xt.push(v); } }
      else for (let i = 0; i <= DIV_X; i++) xt.push(xr.lo + ((xr.hi - xr.lo) * i) / DIV_X);
      xt.forEach((v, i) => {
        const x = Math.round(xToPx(v)) + 0.5;
        ctx.beginPath(); ctx.moveTo(x, M.t); ctx.lineTo(x, M.t + ph); ctx.stroke();
        if (xr.log || i % 2 === 0 || pw > 700) ctx.fillText(xLabel(v), x, M.t + ph + 6);
      });
    }
    ctx.strokeStyle = gridStrong; ctx.strokeRect(M.l + 0.5, M.t + 0.5, pw, ph);

    if (!series.length) {
      ctx.fillStyle = fg; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(data.length ? tr("No rectangular traces enabled.") : tr("Connect and press Sweep (or use the simulator)."), M.l + pw / 2, M.t + ph / 2);
      return;
    }
    const yToPx = (se: Series, v: number) => M.t + ph - ((v - se.scale.ref) / se.scale.perDiv + se.scale.refPos) * (ph / DIV_Y);
    // y labels of the active trace (or first)
    const lab = series.find((se) => se.traceIndex === activeTrace && se.primary) ?? series[0];
    ctx.fillStyle = lab.color; ctx.textAlign = "right"; ctx.textBaseline = "middle";
    for (let i = 0; i <= DIV_Y; i++) {
      const v = lab.scale.ref + (i - lab.scale.refPos) * lab.scale.perDiv;
      const txt = lab.unit === "dB" || lab.unit === "°" ? `${+v.toFixed(3)}` : lab.unit ? si(v, lab.unit, 3) : `${+v.toPrecision(4)}`;
      ctx.fillText(txt, M.l - 5, M.t + ph - (ph * i) / DIV_Y);
    }
    // right axis: the first other primary trace with a different scale
    const lab2 = series.find((se) => se.primary && se !== lab && (se.unit !== lab.unit || se.scale.perDiv !== lab.scale.perDiv || se.scale.ref !== lab.scale.ref));
    if (lab2) {
      ctx.fillStyle = lab2.color; ctx.textAlign = "left";
      for (let i = 0; i <= DIV_Y; i++) {
        const v = lab2.scale.ref + (i - lab2.scale.refPos) * lab2.scale.perDiv;
        const txt = lab2.unit === "dB" || lab2.unit === "°" ? `${+v.toFixed(3)}` : lab2.unit ? si(v, lab2.unit, 3) : `${+v.toPrecision(4)}`;
        ctx.fillText(txt, M.l + pw + 5, M.t + ph - (ph * i) / DIV_Y);
      }
      ctx.textAlign = "right";
    }
    // reference marker ▶ at refPos
    ctx.fillStyle = lab.color;
    const ry = M.t + ph - lab.scale.refPos * (ph / DIV_Y);
    ctx.beginPath(); ctx.moveTo(M.l - 1, ry - 4); ctx.lineTo(M.l + 5, ry); ctx.lineTo(M.l - 1, ry + 4); ctx.fill();
    // VSWR 2 line on SWR traces
    for (const se of series) if (se.primary && traces[se.traceIndex].format === "swr" && !tdr.enabled) {
      const y = yToPx(se, 2);
      if (y > M.t && y < M.t + ph) { ctx.strokeStyle = cssVar("--ref-line"); ctx.setLineDash([5, 4]); ctx.beginPath(); ctx.moveTo(M.l, y); ctx.lineTo(M.l + pw, y); ctx.stroke(); ctx.setLineDash([]); }
    }
    // traces
    ctx.save();
    ctx.beginPath(); ctx.rect(M.l, M.t, pw, ph); ctx.clip();
    for (const se of series) {
      ctx.strokeStyle = se.color; ctx.lineWidth = se.primary ? 1.6 : 1.1;
      ctx.setLineDash(se.dashed ? [4, 3] : []);
      ctx.globalAlpha = se.primary ? 1 : 0.75;
      ctx.beginPath();
      let started = false;
      let prevF: number | null = null;
      const step = Math.max(1, Math.floor(se.x.length / (pw * 2)));
      for (let i = 0; i < se.x.length; i += step) {
        const v = se.y[i];
        if (Number.isNaN(v)) { started = false; prevF = null; continue; } // ±Infinity (e.g. SWR at |Γ| ≥ 1) is clipped at the edge
        // A custom segmented sweep has real gaps between bands: break the trace there instead
        // of drawing a straight link across the compressed boundary.
        if (xmap.isCompressed() && prevF != null && xmap.breaksBetween(prevF, se.x[i])) started = false;
        prevF = se.x[i];
        const x = xr.zero ? M.l + (pw * i) / Math.max(1, se.x.length - 1) : xToPx(se.x[i]), y = Math.max(-1e4, Math.min(1e4, yToPx(se, v)));
        if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    // segmented band separators (drawn for any multi-band plan, contiguous or gapped)
    if (xKind === "freq" && xmap.isMultiBand() && !xr.zero && !tdr.enabled) {
      const bands = xmap.bands();
      ctx.strokeStyle = gridStrong; ctx.lineWidth = 1; ctx.setLineDash([6, 4]);
      for (let i = 1; i < bands.length; i++) {
        const bx = Math.round(xToPx(bands[i - 1].stop)) + 0.5;
        ctx.beginPath(); ctx.moveTo(bx, M.t); ctx.lineTo(bx, M.t + ph); ctx.stroke();
      }
      ctx.setLineDash([]);
    }
    // limit lines (E5071C-style pass/fail mask)
    if (lim && limitHere) {
      const limSe = series.find((se) => se.traceIndex === limit.trace && se.primary);
      if (limSe) {
        ctx.strokeStyle = lim.outcome.pass ? cssVar("--ok") : cssVar("--err");
        ctx.lineWidth = 1.4;
        ctx.setLineDash([6, 4]);
        for (const pts of [limit.upper, limit.lower]) {
          if (!pts.length) continue;
          const sorted = [...pts].sort((a, b) => a.f - b.f);
          // Reference/limit samples in unswept gaps are dropped, and the line breaks at a real
          // gap instead of jumping across the compressed axis.
          let run: { x: number; y: number }[] = [];
          let prevF: number | null = null;
          const flush = () => {
            if (run.length > 1) {
              ctx.beginPath();
              run.forEach((p, i) => { if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y); });
              ctx.stroke();
            }
            run = [];
          };
          for (const p of sorted) {
            if (xmap.inGap(p.f)) { flush(); prevF = null; continue; }
            if (prevF != null && xmap.breaksBetween(prevF, p.f)) flush();
            run.push({ x: xToPx(p.f), y: Math.max(-1e5, Math.min(1e5, yToPx(limSe, p.value))) });
            prevF = p.f;
          }
          flush();
        }
        ctx.setLineDash([]);
      }
    }
    ctx.restore();
    ctx.setLineDash([]); ctx.globalAlpha = 1;
    // legend
    ctx.textAlign = "left"; ctx.textBaseline = "middle";
    let lx = M.l, ly = 10;
    for (const se of series) {
      const num = (v: number) => (se.unit === "dB" || se.unit === "°" ? `${+v.toFixed(3)}${se.unit}` : se.unit ? si(v, se.unit, 3) : `${+v.toPrecision(4)}`);
      const txt = tdr.enabled ? se.label : `${se.label}  ${num(se.scale.perDiv)}/  ${tr("ref {0}", num(se.scale.ref))}`;
      const tw = ctx.measureText(txt).width + 28;
      if (lx + tw > w - 80 && lx > M.l) { lx = M.l; ly += 14; }
      if (ly > 24) break;
      ctx.fillStyle = se.color;
      ctx.fillRect(lx, ly, 10, 3);
      ctx.fillText(txt, lx + 14, ly + 2);
      lx += tw;
    }
    // markers (frequency domain only)
    if (!tdr.enabled) {
      markers.forEach((m, mi) => {
        if (!m.enabled || m.f < xr.lo - 1 || m.f > xr.hi + 1) return;
        // Snap to the nearest measured sample: on a compressed segmented axis a marker
        // frequency inside a gap has no x position of its own.
        let x = xToPx(m.f);
        if (xmap.isCompressed()) {
          const se = series.find((q) => q.primary && q.x.length);
          if (se) {
            let lo = 0, hi = se.x.length - 1;
            while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (se.x[mid] <= m.f) lo = mid; else hi = mid; }
            const idx = Math.abs(se.x[lo] - m.f) <= Math.abs(se.x[hi] - m.f) ? lo : hi;
            x = xToPx(se.x[idx]);
          }
        }
        for (const se of series) {
          if (!se.primary) continue;
          let lo = 0, hi = se.x.length - 1;
          while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (se.x[mid] <= m.f) lo = mid; else hi = mid; }
          const i = Math.abs(se.x[lo] - m.f) <= Math.abs(se.x[hi] - m.f) ? lo : hi;
          const y = Math.max(M.t + 10, Math.min(M.t + ph, yToPx(se, se.y[i])));
          const act = mi === activeMarker;
          ctx.fillStyle = act ? se.color : cssVar("--chart-bg");
          ctx.strokeStyle = se.color; ctx.lineWidth = 1.2;
          ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 6, y - 10); ctx.lineTo(x + 6, y - 10); ctx.closePath(); ctx.fill(); ctx.stroke();
          // The label sits inside the triangle: invert it against whichever fill was just used.
          ctx.fillStyle = act ? cssVar("--chart-bg") : se.color; ctx.textAlign = "center"; ctx.font = "bold 9px system-ui";
          ctx.fillText(deltaRef === mi ? "Δ" : String(mi + 1), x, y - 6.5);
          ctx.font = "11px system-ui, sans-serif";
        }
      });
    }
    // hover crosshair + readout
    if (hover != null && hover >= xr.lo && hover <= xr.hi) {
      const x = xToPx(hover);
      ctx.strokeStyle = fg; ctx.globalAlpha = 0.5; ctx.setLineDash([2, 3]);
      ctx.beginPath(); ctx.moveTo(x, M.t); ctx.lineTo(x, M.t + ph); ctx.stroke();
      ctx.setLineDash([]); ctx.globalAlpha = 1;
      const lines = [xKind === "freq" ? fmtHz(hover) : xLabel(hover)];
      const cols = ["--fg"];
      for (const se of series) {
        if (!se.primary) continue;
        let lo = 0, hi = se.x.length - 1;
        while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (se.x[mid] <= hover) lo = mid; else hi = mid; }
        const v = se.y[Math.abs(se.x[lo] - hover) <= Math.abs(se.x[hi] - hover) ? lo : hi];
        const t = traces[se.traceIndex];
        lines.push(tdr.enabled ? `${se.unit ? si(v, se.unit) : v.toFixed(4)}` : `${t.channel.toUpperCase()} ${tr(FORMAT_BY_ID[t.format].label)}: ${valueText(t.format, v)}`);
        cols.push(se.color);
      }
      const bw = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 14, bh = lines.length * 15 + 8;
      const bx = x + bw + 12 > w ? x - bw - 8 : x + 8, by = M.t + 6;
      ctx.fillStyle = cssVar("--panel"); ctx.globalAlpha = 0.92; ctx.fillRect(bx, by, bw, bh); ctx.globalAlpha = 1;
      ctx.strokeStyle = gridStrong; ctx.strokeRect(bx + 0.5, by + 0.5, bw, bh);
      ctx.textAlign = "left"; ctx.textBaseline = "top";
      lines.forEach((l, i) => { ctx.fillStyle = i === 0 ? cssVar("--fg") : cols[i]; ctx.fillText(l, bx + 7, by + 5 + i * 15); });
    }
    // zoom box
    if (zoom) {
      const a = xToPx(zoom[0]), b = xToPx(zoom[1]);
      ctx.fillStyle = cssVar("--accent"); ctx.globalAlpha = 0.15;
      ctx.fillRect(Math.min(a, b), M.t, Math.abs(b - a), ph); ctx.globalAlpha = 1;
    }
  }, [series, markers, activeMarker, deltaRef, hover, zoom, xr, activeTrace, tdr.enabled, lang, lim, limit, limitHere, xmap]);

  const xAt = (e: React.PointerEvent) => {
    const c = canvas.current!;
    const r = c.getBoundingClientRect();
    return geom(r.width, r.height).pxToX(e.clientX - r.left);
  };
  const moveMarker = (x: number) => {
    if (xKind !== "freq") return;
    updateMarker(activeMarker, { f: x, enabled: true, tracking: null });
  };
  /** Nearest primary trace to the pointer (within a few pixels) → its trace index, else null. */
  const pickTrace = (e: React.PointerEvent): number | null => {
    const c = canvas.current;
    if (!c) return null;
    const r = c.getBoundingClientRect();
    const { ph, pxToX, xToPx } = geom(r.width, r.height);
    const px = e.clientX - r.left, py = e.clientY - r.top;
    const x = pxToX(px);
    let best: number | null = null, bestD = 24;
    for (const se of series) {
      if (!se.primary) continue;
      let lo = 0, hi = se.x.length - 1;
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (se.x[mid] <= x) lo = mid; else hi = mid; }
      const i = Math.abs(se.x[lo] - x) <= Math.abs(se.x[hi] - x) ? lo : hi;
      const v = se.y[i];
      if (!Number.isFinite(v)) continue;
      const sx = xToPx(se.x[i]);
      const sy = M.t + ph - ((v - se.scale.ref) / se.scale.perDiv + se.scale.refPos) * (ph / DIV_Y);
      const d = Math.hypot(sx - px, sy - py);
      if (d < bestD) { bestD = d; best = se.traceIndex; }
    }
    return best;
  };

  const canvasEl = (
    <canvas ref={canvas} className="pan-y"
      onPointerDown={(e) => {
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        const x = xAt(e);
        if (e.shiftKey && xKind === "freq" && !xmap.isActive()) { drag.current = "zoom"; setZoom([x, x]); }
        else {
          drag.current = "marker";
          moveMarker(x);
          const t = pickTrace(e);
          if (t != null) set({ activeTrace: t });
        }
      }}
      onPointerMove={(e) => {
        const x = xAt(e);
        setHover(x);
        if (drag.current === "marker") moveMarker(x);
        else if (drag.current === "zoom") setZoom((z) => (z ? [z[0], x] : null));
      }}
      onPointerUp={() => {
        if (drag.current === "zoom" && zoom) {
          const [a, b] = [Math.min(...zoom), Math.max(...zoom)];
          if (b - a > (xr.hi - xr.lo) / 200) { set({ start: Math.round(a), stop: Math.round(b) }); restartIfRunning(); }
        }
        drag.current = null; setZoom(null);
      }}
      onPointerLeave={() => { if (!drag.current) setHover(null); }}
      onPointerCancel={() => { drag.current = null; setZoom(null); setHover(null); }}
      onDoubleClick={onMarkers}
      aria-label={tl("Rectangular chart. Drag to move the active marker, Shift-drag to zoom, double-click to open the markers tab.")}
    />
  );

  // Overlay mode: the caller supplies the .chart container and the tool buttons.
  if (layer) return canvasEl;

  return (
    <div className="chart" ref={wrap}>
      <ChartTools target={wrap} canvas={canvas} name="rect" maximized={maximizedChart === chartIndex} onMaximize={() => set({ maximizedChart: maximizedChart === chartIndex ? null : chartIndex })} />
      {!tdr.enabled && <ScaleTools series={series} target={wrap} axisWidth={M.l} />}
      <div className="chart-no">{`C${chartIndex + 1}`}</div>
      {lim && (
        <div className={"limit-badge " + (lim.outcome.pass ? "pass" : "fail")}>
          {lim.outcome.pass ? tl("PASS") : `${tl("FAIL")} · ${lim.outcome.failed}`}
        </div>
      )}
      {canvasEl}
    </div>
  );
}
