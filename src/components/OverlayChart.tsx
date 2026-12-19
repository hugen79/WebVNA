import { useMemo, useRef } from "react";
import { useStore, set, tdrEnabled } from "../store";
import { rectSeries, limitOutcome } from "../display";
import { FORMAT_BY_ID } from "../lib/formats";
import { RectChart, RECT_MARGINS } from "./RectChart";
import { SmithChart } from "./SmithChart";
import { ChartTools } from "./ChartTools";
import { ScaleTools } from "./ScaleTools";
import { useT } from "../i18n";

/**
 * One chart that shows the rectangular and the Smith/polar grid at the same time.
 *
 * Two stacked canvases keep the drawing code in one place: the rectangular layer draws the axes,
 * its traces and keeps the pointer interaction (marker drag, Shift-drag zoom); the Smith layer
 * draws the circle inscribed in the plot area and is pointer-transparent, so both grids share the
 * same chart without duplicating the drawing code.
 */
export function OverlayChart({ chartIndex, onMarkers }: { chartIndex: number; onMarkers: () => void }) {
  const s = useStore();
  const tl = useT();
  const wrap = useRef<HTMLDivElement>(null);
  const sources = () => Array.from(wrap.current?.querySelectorAll("canvas") ?? []);

  const series = useMemo(() => rectSeries(s, chartIndex).series,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [s.data, s.traces, s.activeTrace, s.memories, s.refs, s.tdr, s.lang, chartIndex]);
  const limitTrace = s.limit.enabled ? s.traces[s.limit.trace] : null;
  const limitHere = limitTrace != null && limitTrace.chart === chartIndex && !FORMAT_BY_ID[limitTrace.format].circular;
  const lim = useMemo(() => (limitHere ? limitOutcome(s) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [limitHere, s.limit, s.data, s.traces, s.memories]);

  return (
    <div className="chart" ref={wrap}>
      <ChartTools
        target={wrap}
        sources={sources}
        name="overlay"
        maximized={s.maximizedChart === chartIndex}
        onMaximize={() => set({ maximizedChart: s.maximizedChart === chartIndex ? null : chartIndex })}
      />
      {!tdrEnabled(s) && <ScaleTools series={series} target={wrap} axisWidth={RECT_MARGINS.l} />}
      <div className="chart-no">{`C${chartIndex + 1}`}</div>
      {lim && (
        <div className={"limit-badge " + (lim.outcome.pass ? "pass" : "fail")}>
          {lim.outcome.pass ? tl("PASS") : `${tl("FAIL")} · ${lim.outcome.failed}`}
        </div>
      )}
      <RectChart chartIndex={chartIndex} onMarkers={onMarkers} layer />
      <SmithChart chartIndex={chartIndex} onMarkers={onMarkers} layer inset={RECT_MARGINS} />
    </div>
  );
}
