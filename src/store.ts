// Application state (zustand). Device I/O lives in controller.ts; this file only holds data and pure setters.
import { create } from "zustand";
import type { SweepPoint } from "./lib/litevna";
import type { DeviceInfo } from "./lib/protocol";
import { IDEAL_KIT, NO_CORRECTION, type CalData, type CalKit, type Correction, type ErrorTerms, type Standard } from "./lib/calibration";
import type { Channel, FormatId } from "./lib/formats";
import { FORMAT_BY_ID } from "./lib/formats";
import type { SearchMode } from "./lib/analysis";
import { DEFAULT_TDR, type TdrSettings } from "./lib/tdr";
import { MIN_HZ } from "./lib/protocol";
import { planNormal, planSweepSegments, planHasGaps, sanitizeSegments, SweepPlanError, MAX_SWEEP_POINTS, type SweepSegment, type SweepPlan } from "./lib/sweepPlan";
import type { Dut, SimFile } from "./lib/mock";
import type { Complex } from "./lib/complex";
import type { SmithReadout } from "./display";
import type { Lang } from "./i18n";
import { familyForModel, type DeviceFamily } from "./profiles";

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
export type Layout4 = "grid2";
export type ChartLayout = "one" | Layout2 | Layout3 | Layout4;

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
  full?: Partial<Record<Standard | "open2" | "short2" | "load2", import("./lib/calibration12").FourPoint[]>>;
}

export interface State {
  lang: Lang;
  /** Follow the browser's language instead of reusing the stored one (cleared by an explicit choice). */
  langAuto: boolean;
  /** Most recently attached recognized hardware family. */
  lastFamily: DeviceFamily | null;
  /** Currently active family; settings are switched from this profile on device attach. */
  activeFamily: DeviceFamily | null;
  /** Family-specific instrument and stimulus configuration, excluding shared UI preferences. */
  familySettings: Partial<Record<DeviceFamily, Partial<Pick<State, "start" | "stop" | "points" | "sweepMode" | "cwFreq" | "swAverage" | "ifAverage" | "nanoIfbw" | "powerHf" | "powerLf" | "power" | "channelsMode" | "deviceCal" | "kit" | "enhancedResponse" | "correction" | "calEnabled" | "startContinuous" | "segmentedSweep" | "segments">>>>;
  // connection
  status: ConnStatus;
  linkKind: string;
  offerUsb: boolean;
  bootloader: boolean;
  /** Firmware dialog open (kept open after a flash or an unplug so its result stays visible). */
  firmwareOpen: boolean;
  /** Device kind the firmware dialog was opened for: true = LibreVNA, false = LiteVNA. */
  firmwareLibre: boolean;
  /** True when the LibreVNA firmware dialog is locked to a protocol mismatch. */
  firmwareMismatch: boolean;
  /** Firmware upload outcome: null = unknown/running, true = success, false = failure. */
  firmwareOk: boolean | null;
  /** The device disappeared while the firmware dialog was open. */
  firmwareDeviceGone: boolean;
  firmwareMessage: string;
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
  /** Start the continuous sweep automatically as soon as a device connects (per family). */
  startContinuous: boolean;
  /** A custom segmented sweep replaces the start/stop range while enabled. */
  segmentedSweep: boolean;
  /** Bands of the custom segmented sweep, in Hz (at most MAX_SWEEP_SEGMENTS). */
  segments: SweepSegment[];
  /** Bands of the custom segmented plan that produced `raw` (empty for normal sweeps). Runtime. */
  dataPlan: SweepSegment[];
  swAverage: number;
  ifAverage: number;
  /** nanoVNA only: IF bandwidth in Hz (firmware `bandwidth` command). */
  nanoIfbw: number;
  /** LibreVNA IF bandwidth in Hz. */
  libreIfbw: number;
  /** LibreVNA source power in dBm. */
  librePower: number;
  /** LibreVNA source temperature in °C (not persisted). */
  libreTemperature: number | null;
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
  /** Selected chart layout; selecting it also sets the visible chart count. */
  chartLayout: ChartLayout;
  /** Preferred layout when 4 charts are open, retained for migration compatibility. */
  layout4: Layout4;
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
  lang: "en", langAuto: true, lastFamily: null, activeFamily: null, familySettings: {},
  status: "disconnected", linkKind: "", offerUsb: false, bootloader: false, firmwareOpen: false, firmwareLibre: false, firmwareMismatch: false, firmwareOk: null, firmwareDeviceGone: false, firmwareMessage: "", flashing: false, flashProgress: 0, dfuOpen: false, aboutOpen: false, ecalOpen: false, info: null, serial: "", vbat: null, simDut: "antenna", simFile: null,
  start: 10e6, stop: 900e6, points: 201, sweepMode: "linear", cwFreq: 435e6, startContinuous: false, segmentedSweep: false, segments: [], dataPlan: [], swAverage: 1, ifAverage: 1, nanoIfbw: 1000, libreIfbw: 1000, librePower: -10, libreTemperature: null, powerHf: 3, powerLf: 1, power: 255, channelsMode: 0, deviceCal: false,
  running: false, continuous: false, progress: 0, sweepCount: 0, lastSweepMs: 0, raw: [], data: [], frozen: false,
  calWork: { freqs: null, meas: {}, thru11: null }, cal: null, terms: null, calInterp: false, calEnabled: true, kit: IDEAL_KIT, enhancedResponse: false, correction: NO_CORRECTION,
  traces: defaultTraces(), activeTrace: 0, memories: {}, refs: [], markers: defaultMarkers(), activeMarker: 0, deltaRef: null,
  tdr: DEFAULT_TDR, smithAdmittance: false, smithReadout: "rlc", charts: defaultCharts(), maximizedChart: null, layout2: "lr", layout3: "top2", layout4: "grid2", chartLayout: "lr", showLog: false, measure: "off", measureVf: 0.66,
  limit: { enabled: false, trace: 0, upper: [], lower: [] },
  log: [], commsMonitor: false, autoSave: false, autoSaveName: "sweep", screenshot: null,
};

/** Keys persisted to localStorage (user settings, not data). */
const FAMILY_KEYS = ["start", "stop", "points", "sweepMode", "cwFreq", "startContinuous", "segmentedSweep", "segments", "swAverage", "ifAverage", "nanoIfbw", "libreIfbw", "librePower", "powerHf", "powerLf", "power", "channelsMode", "deviceCal", "kit", "enhancedResponse", "correction", "calEnabled", "traces", "activeTrace", "markers", "activeMarker", "deltaRef", "tdr", "smithAdmittance", "smithReadout", "charts", "layout2", "layout3", "layout4", "chartLayout", "measure", "measureVf", "limit"] as const;
type FamilySettingKey = typeof FAMILY_KEYS[number];
type FamilySettings = Pick<State, FamilySettingKey>;
const SHARED_PERSIST: (keyof State)[] = ["showLog", "simDut", "simFile", "commsMonitor", "autoSaveName", "lang", "langAuto"];
const PERSIST: (keyof State)[] = [...FAMILY_KEYS, ...SHARED_PERSIST, "lastFamily", "familySettings"];

function familySnapshot(s: Partial<State>): Partial<FamilySettings> {
  return Object.fromEntries(FAMILY_KEYS.filter((key) => key in s).map((key) => [key, s[key]]));
}

function familyDefaults(family: DeviceFamily): FamilySettings {
  // Each family gets its own copies: sharing object references across profiles would let one
  // family's kit/traces leak into another through any in-place mutation.
  const defaults = structuredClone(familySnapshot(initialState)) as FamilySettings;
  if (family === "nanovna") return { ...defaults, start: 100e3 };
  if (family === "litevna") return { ...defaults, stop: 6.3e9 };
  const traces = defaultTraces();
  traces[4] = newTrace("s12", "logmag", TRACE_COLORS[4], 0);
  traces[5] = newTrace("s22", "logmag", TRACE_COLORS[5], 0);
  traces[6] = newTrace("s22", "smith", TRACE_COLORS[6], 1);
  // The LibreVNA is meant to sweep by itself once it is connected.
  return { ...defaults, stop: 6e9, traces, startContinuous: true };
}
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
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    o = parsed as Record<string, unknown>;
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
  for (const k of SHARED_PERSIST) {
    if (k === "charts" || k === "traces") continue;
    if (k in o) {
      if (k === "correction") out.correction = { ...NO_CORRECTION, ...((o.correction as Correction) ?? {}) };
      else if (k === "limit") out.limit = { ...initialState.limit, ...((o.limit as LimitTest) ?? {}) };
      else (out as Record<string, unknown>)[k] = o[k];
    }
  }
  const activeFamily = familyForModel(typeof o.activeFamily === "string" ? o.activeFamily : null)
    ?? (o.activeFamily === "litevna" || o.activeFamily === "nanovna" || o.activeFamily === "librevna" ? o.activeFamily : null);
  const lastFamily = familyForModel(typeof o.lastFamily === "string" ? o.lastFamily : null)
    ?? (o.lastFamily === "litevna" || o.lastFamily === "nanovna" || o.lastFamily === "librevna" ? o.lastFamily : activeFamily);
  out.activeFamily = activeFamily;
  out.lastFamily = lastFamily as DeviceFamily | null;
  const familySettings: State["familySettings"] = {};
  if (o.familySettings && typeof o.familySettings === "object") {
    for (const family of ["litevna", "nanovna", "librevna"] as const) {
      const profile = (o.familySettings as State["familySettings"])[family];
      if (profile && typeof profile === "object") familySettings[family] = familySnapshot(profile);
    }
  }
  // Migrate the flat instrument settings into the last family or the legacy LiteVNA profile.
  const legacy = FAMILY_KEYS.some((key) => key in o);
  const family = lastFamily ?? "litevna";
  if (legacy && !familySettings[family]) familySettings[family] = { ...familySnapshot(o), ...familySnapshot(out) };
  out.familySettings = familySettings;
  const selected = familySettings[family];
  if (selected) {
    // A stored profile bypasses the flat-key migration above, so sanitise its own traces/charts too.
    const safe: Partial<FamilySettings> = { ...selected };
    try {
      if ("traces" in safe) safe.traces = padTraces(migrateTraces(safe.traces));
      if ("charts" in safe) safe.charts = migrateCharts(safe as unknown as Record<string, unknown>);
    } catch { delete safe.traces; delete safe.charts; }
    Object.assign(out, familyDefaults(family), safe);
    out.activeFamily = family;
    out.lastFamily = family;
  } else {
    // No profile for this family: leaving activeFamily set would make the next family switch
    // overwrite another family's stored profile with the current defaults.
    out.activeFamily = null;
  }
  out.correction = { ...NO_CORRECTION, ...out.correction };
  const validLayout = (value: unknown): value is ChartLayout => value === "one" || value === "lr" || value === "tb" || value === "top2" || value === "top1" || value === "left2" || value === "left1" || value === "grid2";
  if (!validLayout(out.chartLayout)) {
    // Older releases persisted per-count choices. Recover the widest selected layout, or the
    // current chart arrangement when those preferences were never saved.
    const visibleCount = (out.charts ?? initialState.charts).filter((chart) => chart.kind !== "off").length;
    const oldLayout: ChartLayout | null = visibleCount === 4 && o.layout4 === "grid2" ? "grid2"
      : visibleCount === 3 && (o.layout3 === "top2" || o.layout3 === "top1" || o.layout3 === "left2" || o.layout3 === "left1") ? o.layout3
      : visibleCount === 2 && (o.layout2 === "lr" || o.layout2 === "tb") ? o.layout2
      : visibleCount === 1 ? "one" : null;
    out.chartLayout = oldLayout ?? (visibleCount === 4 ? "grid2" : visibleCount === 3 ? "top2" : visibleCount === 2 ? "lr" : "one");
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
  // Older profiles have no start_continuous / segmented bands: the family default above
  // already supplied the LibreVNA setting, and malformed segments are dropped/clamped.
  out.startContinuous = out.startContinuous === true;
  out.segmentedSweep = out.segmentedSweep === true;
  out.segments = sanitizeSegments(out.segments);
  const traces = out.traces ?? initialState.traces;
  const count = chartCount(out.chartLayout ?? initialState.chartLayout);
  out.traces = traces.map((trace) => trace.chart != null && trace.chart >= count ? { ...trace, chart: 0 } : trace);
  out.charts = chartsFor(out.traces, count);
  return out;
}

// A corrupted settings blob must never keep the app from booting: fall back to the defaults.
function safePersisted(): Partial<State> {
  try { return loadPersisted(); } catch { return {}; }
}

export const useStore = create<State>()(() => ({ ...initialState, ...safePersisted() }));

// Marker tracking rewrites markers[].f on most sweeps; defer those writes so a continuous sweep
// doesn't hit localStorage every frame. Everything else is saved immediately.
const TRACKED_KEYS = new Set<keyof State>(["markers", "activeMarker", "deltaRef"]);
let slowTimer: ReturnType<typeof setTimeout> | null = null;
let mirroring = false;

useStore.subscribe((s, prev) => {
  // Sweep data (raw/data/progress/…) is not persisted: skip those high-frequency updates.
  if (prev && PERSIST.every((k) => s[k] === prev[k])) return;
  if (prev) {
    const changedFamilyKeys = FAMILY_KEYS.filter((key) => s[key] !== prev[key]);
    if (changedFamilyKeys.length && s.activeFamily) {
      const familySettings = { ...s.familySettings, [s.activeFamily]: { ...s.familySettings[s.activeFamily] } };
      for (const key of changedFamilyKeys) (familySettings[s.activeFamily] as Record<string, unknown>)[key] = s[key];
      if (familySettings !== s.familySettings) {
        // The mirror write re-enters this subscriber; don't let it serialise the settings twice.
        mirroring = true;
        try { set({ familySettings }); } finally { mirroring = false; }
      }
    }
  }
  if (mirroring) return;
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

function chartCount(layout: ChartLayout): number {
  return layout === "one" ? 1 : layout === "lr" || layout === "tb" ? 2 : layout === "grid2" ? 4 : 3;
}

function chartsFor(traces: Trace[], count: number): ChartSlot[] {
  return Array.from({ length: CHART_COUNT }, (_, i) => {
    if (i >= count) return { kind: "off" };
    const assigned = traces.filter((t) => t.chart === i);
    const circular = assigned.some((t) => FORMAT_BY_ID[t.format]?.circular);
    const rectangular = assigned.some((t) => !FORMAT_BY_ID[t.format]?.circular);
    return { kind: circular ? rectangular ? "both" : "smith" : "rect" };
  });
}

export function updateTrace(i: number, patch: Partial<Trace>) {
  set((s) => {
    const traces = s.traces.map((t, k) => k === i ? { ...t, ...patch } : t);
    const charts = patch.chart !== undefined || patch.format !== undefined ? chartsFor(traces, chartCount(s.chartLayout)) : s.charts;
    return { traces, charts };
  });
}

export function updateMarker(i: number, patch: Partial<Marker>) {
  set((s) => ({ markers: s.markers.map((m, k) => (k === i ? { ...m, ...patch } : m)) }));
}

/** True when a chart kind can display a format ("both" shows the rectangular and the Smith grid). */
export function chartShows(kind: ChartKind | undefined, format: FormatId): boolean {
  const def = FORMAT_BY_ID[format];
  if (!def) return false;
  if (kind === "both") return true;
  return kind === "smith" ? !!def.circular : kind === "rect" ? !def.circular : false;
}

/** Formats that only make sense for one channel. */
const S11_ONLY_FORMATS: FormatId[] = ["swr", "rl", "mismatch"];
const S21_ONLY_FORMATS: FormatId[] = ["s21gain"];

/** True when a channel can use a format (SWR/return loss/mismatch loss are S11-only, gain is S21-only). */
export function formatAllowed(ch: Channel, format: FormatId): boolean {
  return ch === "s11" || ch === "s22" ? !S21_ONLY_FORMATS.includes(format) : !S11_ONLY_FORMATS.includes(format);
}

/** Change a trace's channel; a format the channel can't use falls back to LOGMAG. */
export function setTraceChannel(i: number, channel: Channel) {
  const s = get();
  const tr = s.traces[i];
  if (!tr) return;
  if (formatAllowed(channel, tr.format)) { updateTrace(i, { channel }); return; }
  const format: FormatId = "logmag";
  updateTrace(i, { channel, format, scale: scaleFor(format) });
}

/** Change a trace's format; when its current chart can't display it, move to the first compatible chart. */
export function setTraceFormat(i: number, format: FormatId) {
  if (!get().traces[i]) return;
  updateTrace(i, { format, scale: scaleFor(format) });
}

/** Move a trace to a chart slot (or null to hide it); slots that can't show its format are ignored. */
export function setTraceChart(i: number, chart: number | null) {
  const s = get();
  const tr = s.traces[i];
  if (!tr) return;
  if (chart != null && (chart < 0 || chart >= chartCount(s.chartLayout))) return;
  updateTrace(i, { chart });
}

/** Change a chart slot's kind; hides its traces when turned off and fixes incompatible formats. */
export function setChartLayout(layout: ChartLayout) {
  const s = get();
  const count = chartCount(layout);
  const traces = s.traces.map((trace) => {
    if (trace.chart == null || trace.chart < count) return trace;
    const compatible = s.charts.slice(0, count).findIndex((chart) => chartShows(chart.kind, trace.format));
    return { ...trace, chart: compatible >= 0 ? compatible : 0 };
  });
  const patch: Partial<State> = { chartLayout: layout, charts: chartsFor(traces, count), traces };
  if (layout === "lr" || layout === "tb") patch.layout2 = layout;
  else if (layout === "top2" || layout === "top1" || layout === "left2" || layout === "left1") patch.layout3 = layout;
  else if (layout === "grid2") patch.layout4 = layout;
  if (s.maximizedChart != null && s.maximizedChart >= count) patch.maximizedChart = null;
  set(patch);
}

export function setFamilySettings(family: DeviceFamily, patch: Partial<Pick<State, FamilySettingKey>>) {
  set((s) => {
    const next = { ...s.familySettings, [family]: { ...s.familySettings[family], ...patch } };
    return { familySettings: next, ...(s.activeFamily === family ? patch : {}) };
  });
}

export function activateFamily(family: DeviceFamily) {
  const s = get();
  if (s.activeFamily === family) return;
  const next = { ...s.familySettings, ...(s.activeFamily ? { [s.activeFamily]: familySnapshot(s) } : {}) };
  const selected = { ...familyDefaults(family), ...next[family] };
  selected.correction = { ...NO_CORRECTION, ...selected.correction };
  set({ ...selected, familySettings: next, activeFamily: family, lastFamily: family,
    calWork: initialState.calWork, raw: [], data: [], dataPlan: [], memories: {}, maximizedChart: null });
}

export function resetSettings() {
  const s = get();
  const family = s.activeFamily ?? s.lastFamily;
  const defaults = family ? familyDefaults(family) : familySnapshot(initialState);
  const profiles = { ...s.familySettings };
  if (family) profiles[family] = defaults;
  set({ ...defaults, familySettings: profiles, simDut: initialState.simDut, simFile: null,
    autoSaveName: initialState.autoSaveName, commsMonitor: false, showLog: false,
    calWork: initialState.calWork, cal: null, terms: null, calInterp: false, raw: [], data: [], dataPlan: [],
    memories: {}, refs: [], maximizedChart: null });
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
  if ("segments" in patch) patch.segments = sanitizeSegments(patch.segments);
  if ("segmentedSweep" in patch) patch.segmentedSweep = patch.segmentedSweep === true;
  if ("startContinuous" in patch) patch.startContinuous = patch.startContinuous === true;
  // Imported family profiles go through the same sanitising as the stored ones.
  if (patch.familySettings && typeof patch.familySettings === "object") {
    const next: State["familySettings"] = {};
    for (const family of ["litevna", "nanovna", "librevna"] as const) {
      const profile = patch.familySettings[family];
      if (!profile || typeof profile !== "object") continue;
      const clean = { ...profile, segments: sanitizeSegments(profile.segments) };
      if ("segmentedSweep" in profile) clean.segmentedSweep = profile.segmentedSweep === true;
      if ("startContinuous" in profile) clean.startContinuous = profile.startContinuous === true;
      next[family] = clean;
    }
    patch.familySettings = next;
  }
  set(patch);
}


/** Device family currently on screen (or the last recognized family). */
export function activeDeviceFamily(s: State): DeviceFamily | null {
  return s.activeFamily ?? s.lastFamily ?? familyForModel(s.info?.model);
}

/** Per-pass point limit of the connected device. While disconnected the family's profile
 * default stands in (nanoVNA 401, LibreVNA 4501, LiteVNA 65535). */
export function maxPointsPerPass(s: State): number {
  if (s.info) return Math.max(2, Math.min(Math.floor(s.info.maxPoints), MAX_SWEEP_POINTS));
  const family = activeDeviceFamily(s);
  if (family === "nanovna") return 401;
  if (family === "librevna") return 4501;
  return MAX_SWEEP_POINTS;
}

/** Normal-sweep point limit: a nanoVNA family device may ask for more points than one
 * device pass carries (up to 2001) and the sweep is spliced automatically. */
export function normalPointLimit(s: State): number {
  const device = maxPointsPerPass(s);
  const family = activeDeviceFamily(s);
  const nano = family === "nanovna" || (s.info?.model ?? "").toLowerCase().includes("nanovna");
  return nano ? Math.max(device, 2001) : device;
}

/** Frequency range the connected device accepts (app-wide range when disconnected). */
export function deviceFrequencyRange(s: State): [number, number] {
  if (s.info && s.info.minHz > 0 && s.info.maxHz >= s.info.minHz) return [s.info.minHz, s.info.maxHz];
  return [MIN_HZ, 9e9];
}

/** Validate and plan the configured custom segmented sweep against the device limits. */
export function segmentPlan(s: State): SweepPlan {
  const [lo, hi] = deviceFrequencyRange(s);
  for (const seg of s.segments) {
    if (seg.start < lo || seg.stop > hi) throw new SweepPlanError("A sweep segment lies outside the device's frequency range.");
  }
  return planSweepSegments(s.segments, maxPointsPerPass(s));
}

/** The plan the current stimulus settings ask for: custom bands while segmented mode is
 * on, otherwise a normal linear/log/zero-span plan for the device's per-pass limit. */
export function currentSweepPlan(s: State): SweepPlan {
  if (s.segmentedSweep) return segmentPlan(s);
  const cwHz = s.sweepMode === "cw" ? s.cwFreq : s.start;
  return planNormal(s.start, s.stop, s.points, s.sweepMode, cwHz, maxPointsPerPass(s));
}

export function segmentedGapped(s: State): boolean {
  if (!s.segmentedSweep) return false;
  try { return planHasGaps(segmentPlan(s)); } catch { return false; }
}

/** Effective TDR switch: a gapped segmented plan disables TDR because it would
 * interpolate the unmeasured bands. */
export function tdrEnabled(s: State): boolean {
  return s.tdr.enabled && !segmentedGapped(s);
}

/** Bands that drive the compressed chart x axis. Only a custom segmented plan removes
 * unswept gaps; the plan of the trace on screen is used once data exists, so editing the
 * editor never remaps the displayed trace. */
export function chartPlan(s: State): SweepSegment[] {
  if (!s.segmentedSweep) return [];
  if (s.raw.length) return s.dataPlan;
  try { return currentSweepPlan(s).segments; } catch { return []; }
}

/** A new band for the segmented editor: the current range clamped to the device and the
 * default point count. */
export function defaultSegment(s: State): SweepSegment {
  const [lo, hi] = deviceFrequencyRange(s);
  let start = Math.min(Math.max(s.start, lo), hi);
  let stop = Math.min(Math.max(s.stop, lo), hi);
  if (start >= stop) { start = lo; stop = Math.max(lo + 1, hi); }
  return { start, stop, points: Math.max(2, Math.min(101, maxPointsPerPass(s))) };
}
