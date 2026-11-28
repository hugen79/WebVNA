import { useStore, set, updateTrace, setTraceFormat, setTraceChart, setTraceChannel, setChartKind, chartShows, formatAllowed, MEMORY_SLOTS, type MemorySlot, type ChartKind, type Layout3, type ChartLayout } from "../store";
import { FORMATS, FORMAT_BY_ID, type FormatId } from "../lib/formats";
import { Check, Num, Section, Select, Field, SIInput } from "./inputs";
import { storeMemory, clearMemory } from "../controller";
import { rectSeries } from "../display";
import type { TdrMode, TdrWindow } from "../lib/tdr";
import { useT } from "../i18n";

const LAYOUT3_OPTIONS: [Layout3, string][] = [
  ["top2", "Two on top, one below"],
  ["top1", "One on top, two below"],
  ["left2", "Two on the left, one on the right"],
  ["left1", "One on the left, two on the right"],
];

/** Tiny box diagram for a chart arrangement (used by the layout picker). */
function LayoutIcon({ kind }: { kind: ChartLayout }) {
  const shapes: Record<ChartLayout, [number, number, number, number][]> = {
    lr: [[0.5, 0.5, 9, 15], [12.5, 0.5, 9, 15]],
    tb: [[0.5, 0.5, 21, 6.5], [0.5, 9, 21, 6.5]],
    top2: [[0.5, 0.5, 9, 6.5], [12.5, 0.5, 9, 6.5], [0.5, 9, 21, 6.5]],
    top1: [[0.5, 0.5, 21, 6.5], [0.5, 9, 9, 6.5], [12.5, 9, 9, 6.5]],
    left2: [[0.5, 0.5, 9, 6.5], [0.5, 9, 9, 6.5], [12.5, 0.5, 9, 15]],
    left1: [[0.5, 0.5, 9, 15], [12.5, 0.5, 9, 6.5], [12.5, 9, 9, 6.5]],
  };
  return (
    <svg width="24" height="18" viewBox="0 0 22 16" fill="none" stroke="currentColor" strokeWidth={1.2} aria-hidden="true">
      {shapes[kind].map(([x, y, w, h], i) => <rect key={i} x={x} y={y} width={w} height={h} rx={1} />)}
    </svg>
  );
}

export function DisplayPanel() {
  const s = useStore();
  const tl = useT();
  const t = s.traces[s.activeTrace];
  const fd = FORMAT_BY_ID[t.format];
  const openCount = s.charts.filter((c) => c.kind !== "off").length;
  const gridSupported = typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("display", "grid");
  const autoNow = () => {
    const se = rectSeries(s).series.find((x) => x.traceIndex === s.activeTrace && x.primary);
    if (se) updateTrace(s.activeTrace, { scale: { ...se.scale, auto: false } });
  };

  // Formats the channel can use (SWR/return loss/mismatch loss are S11-only, gain is S21-only).
  const formatsForChannel = (ch: "s11" | "s21"): [FormatId, string][] =>
    FORMATS.filter((f) => formatAllowed(ch, f.id)).map((f) => [f.id, tl(f.label)] as [FormatId, string]);

  // Charts that can display the given format: "off" plus matching slots (C1..C4).
  const chartOptionsFor = (format: FormatId): [number | "off", string][] => {
    const out: [number | "off", string][] = [["off", tl("Off")]];
    s.charts.forEach((c, ci) => { if (chartShows(c.kind, format)) out.push([ci, `C${ci + 1}`]); });
    return out;
  };

  return (
    <div>
      <Section title="Traces">
        {s.traces.map((tr, i) => (
          <div key={i} className="row trace-row" style={{ background: i === s.activeTrace ? "var(--panel2)" : undefined, borderRadius: 6, padding: "2px 4px" }}>
            <button className={"small" + (i === s.activeTrace ? " on" : "")} onClick={() => set({ activeTrace: i })}>TR{i + 1}</button>
            <Select value={tr.channel} options={[["s11", "S11"], ["s21", "S21"]]} onChange={(v) => setTraceChannel(i, v)} ariaLabel={tl("Trace {0} channel", i + 1)} />
            <Select className="fmt" value={tr.format} options={formatsForChannel(tr.channel)} onChange={(v) => setTraceFormat(i, v)} ariaLabel={tl("Trace {0} format", i + 1)} />
            <Select value={(tr.chart != null && chartShows(s.charts[tr.chart]?.kind, tr.format) ? tr.chart : "off") as number | "off"} options={chartOptionsFor(tr.format)} onChange={(v) => setTraceChart(i, v === "off" ? null : v)} ariaLabel={tl("Trace {0} chart", i + 1)} />
            <input type="color" value={tr.color} onChange={(e) => updateTrace(i, { color: e.target.value })} aria-label={tl("Trace {0} colour", i + 1)} />
          </div>
        ))}
      </Section>

      {!fd.circular && (
        <Section title={tl("Scale — TR{0}", s.activeTrace + 1)}>
          <div className="row">
            <Check checked={t.scale.auto} onChange={(v) => (v ? updateTrace(s.activeTrace, { scale: { ...t.scale, auto: true } }) : autoNow())}>{tl("Auto scale")}</Check>
            <button className="small" onClick={autoNow}>{tl("Auto once")}</button>
            <button className="small" onClick={() => setTraceFormat(s.activeTrace, t.format)}>{tl("Default")}</button>
          </div>
          <div className="grid3">
            <Field label={tl("Scale/div {0}", fd.unit)}><SIInput value={t.scale.perDiv} onChange={(v) => v > 0 && updateTrace(s.activeTrace, { scale: { ...t.scale, perDiv: v, auto: false } })} ariaLabel="Scale per division" /></Field>
            <Field label={tl("Ref value {0}", fd.unit)}><SIInput value={t.scale.ref} onChange={(v) => updateTrace(s.activeTrace, { scale: { ...t.scale, ref: v, auto: false } })} ariaLabel="Reference value" /></Field>
            <Field label="Ref position (div)"><Num value={t.scale.refPos} min={0} max={12} step={1} onChange={(v) => updateTrace(s.activeTrace, { scale: { ...t.scale, refPos: v, auto: false } })} ariaLabel="Reference position" /></Field>
          </div>
        </Section>
      )}

      <Section title="Memory (stored traces)">
        <div className="grid4">
          {MEMORY_SLOTS.map((m) => (
            <div key={m} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              <button className="small" onClick={() => storeMemory(m)} title={tl("Store current data in memory {0}", m)}>{tl("Store {0}", m)}</button>
              <button className="small" disabled={!s.memories[m]} onClick={() => clearMemory(m)}>{tl("Clear {0}", m)}</button>
            </div>
          ))}
        </div>
        <div className="row" style={{ marginTop: 6 }}>
          <label>{tl("TR{0} shows", s.activeTrace + 1)}</label>
          <Select value={t.memory ?? "-"} ariaLabel="Memory overlay"
            options={[["-", tl("No memory")], ...MEMORY_SLOTS.filter((m) => s.memories[m]).map((m) => [m, tl("Memory {0}", m)] as [string, string])]}
            onChange={(v) => updateTrace(s.activeTrace, { memory: v === "-" ? null : (v as MemorySlot), math: v === "-" ? "off" : t.math })} />
          <Select value={t.math} ariaLabel="Trace math" options={[["off", tl("Data + memory")], ["subtract", tl("Data / memory")]]}
            onChange={(v) => updateTrace(s.activeTrace, { math: t.memory ? v : "off" })} />
        </div>
      </Section>

      <Section title="Reference files">
        {s.refs.length === 0 && <p className="hint">{tl("Import .s1p/.s2p files on the Files tab to overlay them on the active trace.")}</p>}
        {s.refs.map((r, i) => (
          <div key={i} className="row">
            <input type="checkbox" checked={r.visible} onChange={(e) => set({ refs: s.refs.map((x, k) => (k === i ? { ...x, visible: e.target.checked } : x)) })} aria-label={tl("Show {0}", r.name)} />
            <input type="color" value={r.color} onChange={(e) => set({ refs: s.refs.map((x, k) => (k === i ? { ...x, color: e.target.value } : x)) })} aria-label={tl("{0} colour", r.name)} />
            <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis" }} title={r.name}>{r.name}</span>
            <button className="small danger" onClick={() => set({ refs: s.refs.filter((_, k) => k !== i) })}>✕</button>
          </div>
        ))}
      </Section>

      <Section title="Time domain (TDR / DTF)">
        <Check checked={s.tdr.enabled} onChange={(v) => set({ tdr: { ...s.tdr, enabled: v } })}>{tl("Transform rectangular traces to time domain")}</Check>
        <div className="grid2" style={{ marginTop: 6 }}>
          <Field label="Mode">
            <Select value={s.tdr.mode} ariaLabel="Transform mode" options={[["lowpass_impulse", tl("Low-pass impulse")], ["lowpass_step", tl("Low-pass step")], ["bandpass", tl("Band-pass")]] as [TdrMode, string][]}
              onChange={(v) => set({ tdr: { ...s.tdr, mode: v } })} />
          </Field>
          <Field label="Window">
            <Select value={s.tdr.window} ariaLabel="Window" options={[["minimum", tl("Minimum (rect)")], ["normal", tl("Normal (Kaiser 6)")], ["maximum", tl("Maximum (Kaiser 13)")]] as [TdrWindow, string][]}
              onChange={(v) => set({ tdr: { ...s.tdr, window: v } })} />
          </Field>
          <Field label="Velocity factor"><Num value={s.tdr.velocityFactor} min={0.1} max={1} step={0.01} onChange={(v) => set({ tdr: { ...s.tdr, velocityFactor: v } })} /></Field>
          <Field label="Max distance (m, 0 = all)"><Num value={s.tdr.maxDistance} min={0} step={1} onChange={(v) => set({ tdr: { ...s.tdr, maxDistance: v } })} /></Field>
          <Field label="X axis">
            <Select value={s.tdr.xAxis} ariaLabel="X axis" options={[["distance", tl("Distance")], ["time", tl("Time")]]} onChange={(v) => set({ tdr: { ...s.tdr, xAxis: v } })} />
          </Field>
          <Field label="Y axis">
            <Select value={s.tdr.yAxis} ariaLabel="Y axis" options={[["linear", tl("Linear ρ")], ["db", "dB"], ["impedance", tl("Impedance (step)")]]} onChange={(v) => set({ tdr: { ...s.tdr, yAxis: v } })} />
          </Field>
        </div>
        <p className="hint">{tl("Low-pass modes need a sweep that starts near 0 Hz with evenly spaced points (e.g. 50 kHz – 1 GHz); the data is resampled onto a harmonic grid.")}</p>
      </Section>

      <Section title="Charts">
        {s.charts.map((c, i) => (
          <div key={i} className="row">
            <label>{tl("Chart {0}", i + 1)}</label>
            <Select value={c.kind} options={[["off", tl("Off")], ["rect", tl("Rectangular")], ["smith", tl("Smith / polar")], ["both", tl("Rectangular + Smith (overlay)")]] as [ChartKind, string][]}
              onChange={(v) => setChartKind(i, v)} ariaLabel={tl("Chart {0} type", i + 1)} />
          </div>
        ))}
        {gridSupported && openCount === 2 && (
          <div className="row">
            <label>{tl("Layout")}</label>
            <div className="layout-picker">
              <button type="button" className={"layout-btn" + (s.layout2 === "lr" ? " on" : "")} onClick={() => set({ layout2: "lr" })} title={tl("Left-right")} aria-label={tl("Left-right")}><LayoutIcon kind="lr" /></button>
              <button type="button" className={"layout-btn" + (s.layout2 === "tb" ? " on" : "")} onClick={() => set({ layout2: "tb" })} title={tl("Top-bottom")} aria-label={tl("Top-bottom")}><LayoutIcon kind="tb" /></button>
            </div>
          </div>
        )}
        {gridSupported && openCount === 3 && (
          <div className="row">
            <label>{tl("Layout")}</label>
            <div className="layout-picker">
              {LAYOUT3_OPTIONS.map(([k, label]) => (
                <button key={k} type="button" className={"layout-btn" + (s.layout3 === k ? " on" : "")} onClick={() => set({ layout3: k })} title={tl(label)} aria-label={tl(label)}><LayoutIcon kind={k} /></button>
              ))}
            </div>
          </div>
        )}
      </Section>
    </div>
  );
}
