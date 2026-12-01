// Application state (zustand). Device I/O lives in controller.ts; this file only holds data and pure setters.
import { create } from "zustand";
import type { SweepPoint } from "./lib/litevna";
import type { DeviceInfo } from "./lib/protocol";
import { IDEAL_KIT, NO_CORRECTION, type CalData, type CalKit, type Correction, type ErrorTerms, type Standard } from "./lib/calibration";
import type { Channel, FormatId } from "./lib/formats";
import { FORMAT_BY_ID } from "./lib/formats";
import type { SearchMode } from "./lib/analysis";
import { DEFAULT_TDR, type TdrSettings } from "./lib/tdr";
import type { Dut, SimFile } from "./lib/mock";
import type { Complex } from "./lib/complex";
import type { SmithReadout } from "./display";
import type { Lang } from "./i18n";

export type ConnStatus = "disconnected" | "connecting" | "connected";
export type SweepMode = "linear" | "log" | "cw";
export type MeasureMode = "off" | "lcmatch" | "cable" | "serieslc" | "shuntlc" | "xtal" | "filter" | "resonance";
export type MemorySlot = "A" | "B" | "C" | "D";
export const MEMORY_SLOTS: MemorySlot[] = ["A", "B", "C", "D"];

export interface TraceScale { auto: boolean; perDiv: number; ref: number; refPos: number }

export type ChartKind = "rect" | "smith" | "both" | "off";
export interface ChartSlot { kind: ChartKind }
export const CHART_COUNT = 4;

/** Two-chart arrangements: left-right (side by side) or top-bottom (stacked). */
export type Layout2 = "lr" | "tb";
/** Three-chart arrangements: two-on-top, one-on-top, two-left, one-left. */
export type Layout3 = "top2" | "top1" | "left2" | "left1";
export type ChartLayout = Layout2 | Layout3;

/** A point on a limit line (stimulus in Hz, response in the trace's format units). */
export interface LimitPoint { f: number; value: number }
/** Limit test: piecewise-linear upper/lower limit lines for one trace (E5071C-style pass/fail). */
export interface LimitTest {
  enabled: boolean;
  trace: number;
  /** The trace must stay at or below this line (empty = no upper limit). */
  upper: LimitPoint[];
  /** The trace must stay at or above this line (empty = no lower limit). */
  lower: LimitPoint[];
}

export interface Trace {
  /** Chart slot (0..CHART_COUNT-1) the trace is shown in; null = hidden. */
  chart: number | null;
  channel: Channel;
  format: FormatId;
  color: string;
  scale: TraceScale;
  /** Overlay a stored memory (A–D) or an imported reference file (index into refs). */
  memory: MemorySlot | null;
  /** Show data/memory (dB subtraction) instead of the live data. */
  math: "off" | "subtract";
}

export interface Marker { enabled: boolean; f: number; trace: number; tracking: SearchMode | null }

export interface RefFile { name: string; data: SweepPoint[]; ports: number; visible: boolean; color: string }

export interface LogEntry { t: number; msg: string; level: "info" | "error" | "comms" }

export const TRACE_COLORS = ["#e8c547", "#3fb7e8", "#e8579b", "#6ae86a", "#c39bd3", "#f0a35e", "#48c9b0", "#d98880"];
export const TRACE_COUNT = 8;
export const MARKER_COUNT = 8;

const scaleFor = (format: FormatId): TraceScale => {
  const d = FORMAT_BY_ID[format];
  return { auto: format !== "logmag" && format !== "phase" && format !== "swr", perDiv: d.perDiv, ref: d.ref, refPos: d.refPos };
};

export const newTrace = (channel: Channel, format: FormatId, color: string, chart: number | null = 0): Trace =>
  ({ chart, channel, format, color, scale: scaleFor(format), memory: null, math: "off" });

const defaultCharts = (): ChartSlot[] => [{ kind: "rect" }, { kind: "smith" }, { kind: "off" }, { kind: "off" }];

export interface CalWork {
  freqs: number[] | null;
  meas: Partial<Record<Standard, Complex[]>>;
  thru11: Complex[] | null;
}

export interface State {
  lang: Lang;
  /** Follow the browser's language instead of reusing the stored one (cleared by an explicit choice). */
  langAuto: boolean;
  // connection
  status: ConnStatus;
  linkKind: string;
  offerUsb: boolean;
  bootloader: boolean;
  flashing: boolean;
  flashProgress: number;
  dfuOpen: boolean;
  aboutOpen: boolean;
  ecalOpen: boolean;
  info: DeviceInfo | null;
  serial: string;
  vbat: number | null;
  simDut: Dut;
  /** Imported .s1p/.s2p used when simDut is "file". */
  simFile: SimFile | null;
  // stimulus
  start: number;
  stop: number;
  points: number;
  sweepMode: SweepMode;
  cwFreq: number;
  swAverage: number;
  ifAverage: number;
  /** nanoVNA only: IF bandwidth in Hz (firmware `bandwidth` command). */
  nanoIfbw: number;
  powerHf: number;
  powerLf: number;
  power: number;
  channelsMode: number;
  deviceCal: boolean;
  // sweep state
  running: boolean;
  continuous: boolean;
  progress: number;
  sweepCount: number;
  lastSweepMs: number;
  raw: SweepPoint[];
  data: SweepPoint[];
  frozen: boolean;
  // calibration
  calWork: CalWork;
  cal: CalData | null;
  terms: ErrorTerms | null;
  /** True while the applied calibration is interpolated onto the current sweep grid (derived, not saved). */
  calInterp: boolean;
  calEnabled: boolean;
  kit: CalKit;
  enhancedResponse: boolean;
  correction: Correction;
  // display
  traces: Trace[];
  activeTrace: number;
  memories: Partial<Record<MemorySlot, SweepPoint[]>>;
  refs: RefFile[];
  markers: Marker[];
  activeMarker: number;
  deltaRef: number | null;
  tdr: TdrSettings;
  smithAdmittance: boolean;
  smithReadout: SmithReadout;
  charts: ChartSlot[];
  /** Chart slot temporarily expanded to fill the whole chart area (null = normal grid). */
  maximizedChart: number | null;
  /** Preferred layout when 2 charts are open. */
  layout2: Layout2;
  /** Preferred layout when 3 charts are open. */
  layout3: Layout3;
  showLog: boolean;
  measure: MeasureMode;
  measureVf: number;
  limit: LimitTest;
  // misc
  log: LogEntry[];
  commsMonitor: boolean;
  autoSave: boolean;
  autoSaveName: string;
  screenshot: { width: number; height: number; url: string } | null;
}

export const defaultTraces = (): Trace[] => {
  const logScale = (): TraceScale => ({ auto: false, perDiv: 10, ref: 0, refPos: 11 });
  return [
    { ...newTrace("s11", "logmag", TRACE_COLORS[0], 0), scale: logScale() },   // TR1: S11 LOGMAG
    newTrace("s11", "swr", TRACE_COLORS[1], null),                             // TR2: S11 SWR (hidden)
    newTrace("s11", "smith", TRACE_COLORS[2], 1),                              // TR3: S11 SMITH
    { ...newTrace("s21", "logmag", TRACE_COLORS[3], 0), scale: logScale() },   // TR4: S21 LOGMAG
    newTrace("s11", "phase", TRACE_COLORS[4], null),                           // TR5: S11 PHASE (hidden)
    newTrace("s11", "smith", TRACE_COLORS[5], null),                           // TR6: S11 SMITH (hidden)
    newTrace("s21", "logmag", TRACE_COLORS[6], null),                          // TR7: S21 LOGMAG (hidden)
    newTrace("s21", "smith", TRACE_COLORS[7], null),                           // TR8: S21 SMITH (hidden)
  ];
};

const defaultMarkers = (): Marker[] =>
  Array.from({ length: MARKER_COUNT }, (_, i) => ({ enabled: i === 0, f: 0, trace: 0, tracking: i === 0 ? "min" : null }));

export const initialState: State = {
  lang: "en", langAuto: true,
  status: "disconnected", linkKind: "", offerUsb: false, bootloader: false, flashing: false, flashProgress: 0, dfuOpen: false, aboutOpen: false, ecalOpen: false, info: null, serial: "", vbat: null, simDut: "antenna", simFile: null,
  start: 10e6, stop: 900e6, points: 201, sweepMode: "linear", cwFreq: 435e6, swAverage: 1, ifAverage: 1, nanoIfbw: 1000, powerHf: 3, powerLf: 1, power: 255, channelsMode: 0, deviceCal: false,
  running: false, continuous: false, progress: 0, sweepCount: 0, lastSweepMs: 0, raw: [], data: [], frozen: false,
  calWork: { freqs: null, meas: {}, thru11: null }, cal: null, terms: null, calInterp: false, calEnabled: true, kit: IDEAL_KIT, enhancedResponse: false, correction: NO_CORRECTION,
  traces: defaultTraces(), activeTrace: 0, memories: {}, refs: [], markers: defaultMarkers(), activeMarker: 0, deltaRef: null,
  tdr: DEFAULT_TDR, smithAdmittance: false, smithReadout: "rlc", charts: defaultCharts(), maximizedChart: null, layout2: "lr", layout3: "top2", showLog: false, measure: "off", measureVf: 0.66,
  limit: { enabled: false, trace: 0, upper: [], lower: [] },
  log: [], commsMonitor: false, autoSave: false, autoSaveName: "sweep", screenshot: null,
};

/** Keys persisted to localStorage (user settings, not data). */
const PERSIST: (keyof State)[] = [
  "start", "stop", "points", "sweepMode", "cwFreq", "swAverage", "ifAverage", "nanoIfbw", "powerHf", "powerLf", "power", "channelsMode", "deviceCal",
  "kit", "enhancedResponse", "correction", "traces", "activeTrace", "markers", "activeMarker", "deltaRef", "tdr", "smithAdmittance", "smithReadout", "charts", "layout2", "layout3", "showLog", "measure", "measureVf", "simDut", "simFile", "commsMonitor",
  "calEnabled", "autoSaveName", "lang", "langAuto", "limit",
];
const STORAGE_KEY = "webvna.settings.v1";

function migrateCharts(o: Record<string, unknown>): ChartSlot[] {
  const src = Array.isArray(o.charts) ? (o.charts as { kind?: string }[]) : null;
  if (src) {
    return Array.from({ length: CHART_COUNT }, (_, i) => {
      const k = src[i]?.kind;
      return { kind: k === "rect" || k === "smith" || k === "both" ? k : "off" };
    });
  }
  // Older saved settings used two boolean flags.
  const rect = o.showRect !== false;
  const smith = o.showSmith !== false;
  return [{ kind: rect ? "rect" : "off" }, { kind: smith ? "smith" : "off" }, { kind: "off" }, { kind: "off" }];
}

function migrateTraces(src: unknown): Trace[] {
  if (!Array.isArray(src)) return defaultTraces();
  return (src as Record<string, unknown>[]).map((row) => {
    const t = row as unknown as Trace & { enabled?: boolean };
    if (t.chart === undefined) {
      const circular = FORMAT_BY_ID[t.format]?.circular;
      return { ...t, chart: t.enabled === false ? null : circular ? 1 : 0 };
    }
    return t;
  });
}

/** Extend an older trace list up to TRACE_COUNT with hidden default traces. */
function padTraces(traces: Trace[]): Trace[] {
  if (traces.length >= TRACE_COUNT) return traces;
  return [...traces, ...defaultTraces().slice(traces.length)];
}

function loadPersisted(): Partial<State> {
  let o: Record<string, unknown>;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    o = JSON.parse(raw) as Record<string, unknown>;
  } catch { return {}; }
  const out: Partial<State> = {};
  // Charts/traces are migrated in isolation: one corrupt entry must not discard every other setting.
  try {
    if ("charts" in o || "showRect" in o || "showSmith" in o) out.charts = migrateCharts(o);
  } catch { /* keep default charts */ }
  try {
    if ("traces" in o) {
      const charts = out.charts ?? initialState.charts;
      out.traces = padTraces(migrateTraces(o.traces)).map((tr) => {
        let t: Trace = !formatAllowed(tr.channel, tr.format) ? { ...tr, format: "logmag" as FormatId, scale: scaleFor("logmag") } : tr;
        if (t.chart != null && !chartShows(charts[t.chart]?.kind, t.format)) t = { ...t, chart: null };
        return t;
      });
    }
    if (out.traces && typeof out.activeTrace === "number") out.activeTrace = Math.max(0, Math.min(out.activeTrace, out.traces.length - 1));
  } catch { /* keep default traces */ }
  for (const k of PERSIST) {
    if (k === "charts" || k === "traces") continue;
    if (k in o) {
      // Fill in any new correction fields that older saved settings don't have.
      if (k === "correction") out.correction = { ...NO_CORRECTION, ...((o.correction as Correction) ?? {}) };
      else if (k === "limit") out.limit = { ...initialState.limit, ...((o.limit as LimitTest) ?? {}) };
      else (out as Record<string, unknown>)[k] = o[k];
    }
  }
  // The simulator's imported DUT: keep it only when the stored shape is usable, and never leave the
  // "file" DUT selected without data.
  if (out.simFile != null) {
    const f = out.simFile as Partial<SimFile>;
    const usable = !!f && typeof f.name === "string"
      && Array.isArray(f.f) && Array.isArray(f.s11) && Array.isArray(f.s21)
      && f.f.length > 1 && f.s11.length === f.f.length && f.s21.length === f.f.length
      && f.f.every((n) => typeof n === "number" && isFinite(n))
      && f.s11.every((p) => Array.isArray(p) && p.length === 2)
      && f.s21.every((p) => Array.isArray(p) && p.length === 2);
    if (!usable) delete out.simFile;
  }
  if (out.simDut === "file" && !out.simFile) out.simDut = "antenna";
  return out;
}

export const useStore = create<State>()(() => ({ ...initialState, ...loadPersisted() }));

// Marker tracking rewrites markers[].f on most sweeps; defer those writes so a continuous sweep
// doesn't hit localStorage every frame. Everything else is saved immediately.
const TRACKED_KEYS = new Set<keyof State>(["markers", "activeMarker", "deltaRef"]);
let slowTimer: ReturnType<typeof setTimeout> | null = null;

useStore.subscribe((s, prev) => {
  // Sweep data (raw/data/progress/…) is not persisted: skip those high-frequency updates.
  if (prev && PERSIST.every((k) => s[k] === prev[k])) return;
  const onlyTracked = PERSIST.every((k) => TRACKED_KEYS.has(k) || s[k] === prev[k]);
  if (onlyTracked) {
    if (!slowTimer) slowTimer = setTimeout(() => { slowTimer = null; saveNow(); }, 1500);
    return;
  }
  saveNow();
});

/** Write every persisted setting to localStorage immediately. */
function saveNow() {
  if (slowTimer) { clearTimeout(slowTimer); slowTimer = null; }
  try {
    const s = useStore.getState();
    const o: Record<string, unknown> = {};
    for (const k of PERSIST) o[k] = s[k];
    localStorage.setItem(STORAGE_KEY, JSON.stringify(o));
  } catch { /* storage unavailable */ }
}

// Safety net: flush on unload so the last change is never lost to timing.
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", saveNow);
  window.addEventListener("beforeunload", saveNow);
}

export const set = useStore.setState;
export const get = useStore.getState;

export function log(msg: string, level: LogEntry["level"] = "info") {
  set((s) => ({ log: [...s.log.slice(-499), { t: Date.now(), msg, level }] }));
}

export function updateTrace(i: number, patch: Partial<Trace>) {
  set((s) => ({ traces: s.traces.map((t, k) => (k === i ? { ...t, ...patch } : t)) }));
}

export function updateMarker(i: number, patch: Partial<Marker>) {
  set((s) => ({ markers: s.markers.map((m, k) => (k === i ? { ...m, ...patch } : m)) }));
}

/** Format forced to be compatible with a chart kind (used when a chart's kind changes). */
function compatFormat(kind: ChartKind | undefined, format: FormatId): FormatId {
  if (kind === "smith" && !FORMAT_BY_ID[format].circular) return "smith";
  if (kind === "rect" && FORMAT_BY_ID[format].circular) return "logmag";
  return format;
}

/** True when a chart kind can display a format ("both" shows the rectangular and the Smith grid). */
export function chartShows(kind: ChartKind | undefined, format: FormatId): boolean {
  const def = FORMAT_BY_ID[format];
  if (!def) return false;
  if (kind === "both") return true;
  return kind === "smith" ? !!def.circular : kind === "rect" ? !def.circular : false;
}

/** First open chart that can display `format`, or null. */
function compatibleChart(charts: ChartSlot[], format: FormatId): number | null {
  const idx = charts.findIndex((c) => chartShows(c.kind, format));
  return idx >= 0 ? idx : null;
}

/** Formats that only make sense for one channel. */
const S11_ONLY_FORMATS: FormatId[] = ["swr", "rl", "mismatch"];
const S21_ONLY_FORMATS: FormatId[] = ["s21gain"];

/** True when a channel can use a format (SWR/return loss/mismatch loss are S11-only, gain is S21-only). */
export function formatAllowed(ch: Channel, format: FormatId): boolean {
  return ch === "s11" ? !S21_ONLY_FORMATS.includes(format) : !S11_ONLY_FORMATS.includes(format);
}

/** Change a trace's channel; a format the channel can't use falls back to LOGMAG. */
export function setTraceChannel(i: number, channel: Channel) {
  const s = get();
  const tr = s.traces[i];
  if (!tr) return;
  if (formatAllowed(channel, tr.format)) { updateTrace(i, { channel }); return; }
  const format: FormatId = "logmag";
  let chart = tr.chart;
  if (chart != null && !chartShows(s.charts[chart]?.kind, format)) chart = compatibleChart(s.charts, format);
  updateTrace(i, { channel, format, chart, scale: scaleFor(format) });
}

/** Change a trace's format; when its current chart can't display it, move to the first compatible chart. */
export function setTraceFormat(i: number, format: FormatId) {
  const s = get();
  const tr = s.traces[i];
  if (!tr) return;
  let chart = tr.chart;
  if (chart != null && !chartShows(s.charts[chart]?.kind, format)) chart = compatibleChart(s.charts, format);
  updateTrace(i, { format, chart, scale: scaleFor(format) });
}

/** Move a trace to a chart slot (or null to hide it); slots that can't show its format are ignored. */
export function setTraceChart(i: number, chart: number | null) {
  const s = get();
  const tr = s.traces[i];
  if (!tr) return;
  if (chart != null && !chartShows(s.charts[chart]?.kind, tr.format)) return;
  updateTrace(i, { chart });
}

/** Change a chart slot's kind; hides its traces when turned off and fixes incompatible formats. */
export function setChartKind(i: number, kind: ChartKind) {
  const s = get();
  const charts = s.charts.map((c, k) => (k === i ? { kind } : c));
  const traces = s.traces.map((tr) => {
    if (tr.chart !== i) return tr;
    if (kind === "off") return { ...tr, chart: null };
    const f = compatFormat(kind, tr.format);
    return f !== tr.format ? { ...tr, format: f, scale: scaleFor(f) } : tr;
  });
  const patch: Partial<State> = { charts, traces };
  if (kind === "off" && s.maximizedChart === i) patch.maximizedChart = null;
  set(patch);
}

export function resetSettings() {
  try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
  const s = get();
  // If a LiteVNA is connected, default its stop frequency to the hardware spec 6.3 GHz.
  const stop = s.info?.model === "LiteVNA" ? 6.3e9 : initialState.stop;
  set({ ...initialState, lang: s.lang, status: s.status, info: s.info, linkKind: s.linkKind, stop });
}

/** Collect the user-configurable settings (the keys that persist) as a plain object. */
export function collectSettings(): Record<string, unknown> {
  const s = get();
  const out: Record<string, unknown> = {};
  for (const k of PERSIST) out[k] = s[k];
  return out;
}

/** Apply previously collected settings (a subset of State, with defaults filled in). */
export function applySettings(settings: Record<string, unknown>) {
  const patch: Partial<State> = {};
  for (const k of PERSIST) if (k in settings) (patch as Record<string, unknown>)[k] = settings[k];
  if (patch.correction) patch.correction = { ...NO_CORRECTION, ...(patch.correction as Correction) };
  set(patch);
}
