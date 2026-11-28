import { useEffect, type RefObject } from "react";
import { useStore, set } from "../store";
import { FORMAT_BY_ID } from "../lib/formats";
import type { Series } from "../display";
import { adjustScale } from "../scale";
import { useT } from "../i18n";

/** On-chart scale controls for the active rectangular trace, plus mouse-wheel zoom over the Y-axis labels. */
export function ScaleTools({ series, target, axisWidth = 62 }: { series: Series[]; target: RefObject<HTMLDivElement | null>; axisWidth?: number }) {
  const tl = useT();
  const traces = useStore((s) => s.traces);
  const active = useStore((s) => s.activeTrace);
  // Only the traces drawn in this chart (series is already filtered by chart slot).
  const rect = series.filter((se) => se.primary).map((se) => ({ t: traces[se.traceIndex], i: se.traceIndex }));
  const cur = rect.find((x) => x.i === active) ?? rect[0];

  useEffect(() => {
    const el = target.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!cur || e.ctrlKey) return;
      // Only the Y-axis tick area (left margin) changes the scale; elsewhere the wheel scrolls the page.
      const r = el.getBoundingClientRect();
      if (e.clientX - r.left >= axisWidth) return;
      e.preventDefault();
      const down = e.deltaY > 0;
      adjustScale(series, cur.i, e.shiftKey ? (down ? "down" : "up") : down ? "zoomOut" : "zoomIn");
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [series, cur, target, axisWidth]);

  if (!cur) return null;
  const { t, i } = cur;
  return (
    <div className="scale-tools" role="group" aria-label={tl("Trace scale")}>
      <select aria-label={tl("Trace to scale")} value={i} onChange={(e) => set({ activeTrace: +e.target.value })} style={{ color: t.color }}>
        {rect.map(({ t: x, i: k }) => <option key={k} value={k}>TR{k + 1} {tl(FORMAT_BY_ID[x.format].label)}</option>)}
      </select>
      <button className="small" title={tl("Zoom out (scale/div up) · wheel down")} onClick={() => adjustScale(series, i, "zoomOut")}>−</button>
      <button className="small" title={tl("Zoom in (scale/div down) · wheel up")} onClick={() => adjustScale(series, i, "zoomIn")}>+</button>
      <button className="small" title={tl("Move trace up · Shift+wheel")} onClick={() => adjustScale(series, i, "up")}>▲</button>
      <button className="small" title={tl("Move trace down · Shift+wheel")} onClick={() => adjustScale(series, i, "down")}>▼</button>
      <button className={"small" + (t.scale.auto ? " on" : "")} title={tl("Auto scale")} onClick={() => adjustScale(series, i, "auto")}>{tl("Auto")}</button>
    </div>
  );
}
