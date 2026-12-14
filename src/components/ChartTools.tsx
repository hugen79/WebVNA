import type { RefObject } from "react";
import { download } from "../controller";
import { cssVar } from "../display";
import { useT } from "../i18n";

/** Save-as-PNG, fullscreen and "fill chart area" buttons for a chart. */
export function ChartTools({ target, canvas, sources, name, maximized, onMaximize }: {
  target: RefObject<HTMLDivElement | null>;
  canvas?: RefObject<HTMLCanvasElement | null>;
  /** Overlay charts draw several layers: composite them into one PNG. */
  sources?: () => HTMLCanvasElement[];
  name: string;
  maximized: boolean;
  onMaximize: () => void;
}) {
  const t = useT();
  const save = () => {
    const list = sources ? sources() : canvas?.current ? [canvas.current] : [];
    if (!list.length) return;
    const w = Math.max(...list.map((c) => c.width)), h = Math.max(...list.map((c) => c.height));
    if (!w || !h) return;
    const out = document.createElement("canvas");
    out.width = w; out.height = h;
    const ctx = out.getContext("2d")!;
    ctx.fillStyle = cssVar("--chart-bg");
    ctx.fillRect(0, 0, out.width, out.height);
    for (const c of list) ctx.drawImage(c, 0, 0);
    out.toBlob((b) => b && download(`webvna-${name}-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.png`, b));
  };
  const full = () => {
    const el = target.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void el.requestFullscreen?.();
  };
  return (
    <div className="chart-tools">
      <button className="small png-tool" onClick={save} title={t("Save chart as PNG")}>PNG</button>
      <button className={"small" + (maximized ? " on" : "")} onClick={onMaximize} title={t(maximized ? "Restore layout" : "Fill chart area")}>{maximized ? "❐" : "▣"}</button>
      <button className="small" onClick={full} title={t("Fullscreen")}>⛶</button>
    </div>
  );
}
