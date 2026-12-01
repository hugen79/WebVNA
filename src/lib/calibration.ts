// Calibration (docs/04-CALIBRATION.md): one-port SOL with cal-kit models, response/isolation/thru for S21,
// enhanced response, interpolation onto any sweep, electrical delay, JSON save/load.
import { C, ONE, ZERO, type Complex } from "./complex";
import type { SweepPoint } from "./litevna";

export const Z0 = 50;

export type Standard = "open" | "short" | "load" | "thru" | "isolation";
export const STANDARDS: Standard[] = ["open", "short", "load", "isolation", "thru"];

export interface CalKit {
  name: string;
  /** Open: C0 [fF], C1 [1e-27 F/Hz], C2 [1e-36 F/Hz²], C3 [1e-45 F/Hz³], offset delay [ps], offset loss [GΩ/s] */
  open: { c0: number; c1: number; c2: number; c3: number; delayPs: number; loss: number };
  /** Short: L0 [pH], L1 [1e-24 H/Hz], L2 [1e-33 H/Hz²], L3 [1e-42 H/Hz³], offset delay [ps], offset loss [GΩ/s] */
  short: { l0: number; l1: number; l2: number; l3: number; delayPs: number; loss: number };
  /** Load: resistance [Ω], series inductance [pH], parallel capacitance [pF], C-first flag, offset delay [ps], offset loss [GΩ/s] */
  load: { r: number; lPh: number; cParallel: number; cFirst: boolean; delayPs: number; loss: number };
  /** Thru: offset delay [ps], offset loss [GΩ/s] */
  thru: { delayPs: number; loss: number };
}

export const IDEAL_KIT: CalKit = {
  name: "Ideal",
  open: { c0: 0, c1: 0, c2: 0, c3: 0, delayPs: 0, loss: 0 },
  short: { l0: 0, l1: 0, l2: 0, l3: 0, delayPs: 0, loss: 0 },
  load: { r: 50, lPh: 0, cParallel: 0, cFirst: true, delayPs: 0, loss: 0 },
  thru: { delayPs: 0, loss: 0 },
};

/** Typical SMA kit shipped with LiteVNA / NanoVNA V2 (values from NanoVNA-Saver defaults). */
export const SMA_KIT: CalKit = {
  name: "Generic SMA",
  open: { c0: 50, c1: 0, c2: 0, c3: 0, delayPs: 0, loss: 0 },
  short: { l0: 0, l1: 0, l2: 0, l3: 0, delayPs: 0, loss: 0 },
  load: { r: 50, lPh: 0, cParallel: 0, cFirst: true, delayPs: 0, loss: 0 },
  thru: { delayPs: 0, loss: 0 },
};

const gammaZ = (z: Complex): Complex => C.div(C.sub(z, [Z0, 0]), C.add(z, [Z0, 0]));

/** Apply an offset transmission line (delay + loss) to a reflection coefficient, per the LibreVNA model. */
const withOffset = (g: Complex, f: number, delayPs: number, loss: number): Complex => {
  if (!delayPs && !loss) return g;
  const w = 2 * Math.PI * f;
  const delayS = delayPs * 1e-12;
  const lossO = loss * 1e9; // GΩ/s → Ω/s
  const fSqrt = Math.sqrt(f / 1e9);
  const x = (lossO / (2 * w)) * fSqrt;
  const Zc: Complex = [Z0 + x, -x];
  const a = (lossO * delayS / (2 * Z0)) * fSqrt;
  const gammaL: Complex = [a, w * delayS + a];
  const e2: Complex = C.scale(C.expj(-2 * gammaL[1]), Math.exp(-2 * gammaL[0]));
  const Zref: Complex = [Z0, 0];
  const Gamma1 = C.div(C.sub(Zc, Zref), C.add(Zc, Zref));
  const e2Gamma1 = C.mul(e2, Gamma1);
  const g1gT = C.mul(Gamma1, g);
  const num = C.add(C.mul(Gamma1, C.sub(C.sub(ONE, e2), g1gT)), C.mul(e2, g));
  const den = C.sub(ONE, C.mul(Gamma1, C.add(e2Gamma1, C.mul(g, C.sub(ONE, e2)))));
  return C.div(num, den);
};

export function kitGamma(kit: CalKit, std: "open" | "short" | "load", f: number): Complex {
  const w = 2 * Math.PI * f;
  if (std === "open") {
    const o = kit.open;
    const c = (o.c0 * 1e-15) + (o.c1 * 1e-27) * f + (o.c2 * 1e-36) * f * f + (o.c3 * 1e-45) * f * f * f;
    const g: Complex = c > 0 ? gammaZ([0, -1 / (w * c)]) : [1, 0];
    return withOffset(g, f, o.delayPs, o.loss);
  }
  if (std === "short") {
    const s = kit.short;
    const l = (s.l0 * 1e-12) + (s.l1 * 1e-24) * f + (s.l2 * 1e-33) * f * f + (s.l3 * 1e-42) * f * f * f;
    return withOffset(gammaZ([0, w * l]), f, s.delayPs, s.loss);
  }
  const l = kit.load;
  // Load model (LibreVNA): build the impedance from the resistor toward the port.
  let z: Complex = [l.r, 0];
  if (l.cFirst) z = C.add(z, [0, w * l.lPh * 1e-12]);        // series L (pH → H)
  if (l.cParallel > 0) {
    const zc: Complex = [0, -1 / (w * l.cParallel * 1e-12)]; // parallel C (pF → F)
    z = C.div(C.mul(z, zc), C.add(z, zc));
  }
  if (!l.cFirst) z = C.add(z, [0, w * l.lPh * 1e-12]);       // series L
  return withOffset(gammaZ(z), f, l.delayPs, l.loss);
}

export interface CalData {
  name: string;
  created: string;
  freqs: number[];
  kit: CalKit;
  enhancedResponse: boolean;
  /** Raw measurements per standard. For thru, s11 during the thru is kept for enhanced response. */
  open?: Complex[];
  short?: Complex[];
  load?: Complex[];
  isolation?: Complex[];
  thru?: Complex[];
  thru11?: Complex[];
  /** Direct per-frequency standard reflections (used by electronic calibration instead of kitGamma). */
  stdRefl?: { open?: Complex[]; short?: Complex[]; load?: Complex[] };
  /** Direct per-frequency true thru S21 (used by electronic calibration). */
  stdThru?: Complex[];
}

export interface ErrorTerms {
  freqs: number[];
  e00: Complex[] | null; // directivity
  e11: Complex[] | null; // source match
  T: Complex[] | null;   // reflection tracking (e01e10)
  iso: Complex[] | null; // isolation (e30)
  tr: Complex[] | null;  // transmission tracking (e10e32)
  e22: Complex[] | null; // port-2 load match (enhanced response)
  thruTrue: Complex[] | null;
}

/** Solve 3×3 complex linear system A·x = b by Gaussian elimination with partial pivoting. */
function solve3(A: Complex[][], b: Complex[]): Complex[] {
  const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < 3; c++) {
    let p = c;
    for (let r = c + 1; r < 3; r++) if (C.abs(M[r][c]) > C.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < 3; r++) {
      if (r === c) continue;
      const k = C.div(M[r][c], M[c][c]);
      for (let j = c; j < 4; j++) M[r][j] = C.sub(M[r][j], C.mul(k, M[c][j]));
    }
  }
  return [0, 1, 2].map((i) => C.div(M[i][3], M[i][i]));
}

/** General SOL: M = e00 + T·Γ/(1 − e11·Γ)  ⇔  e00 + (Γ·M)·e11 − Γ·Δe = M, with Δe = e00·e11 − T. */
export function solveSOLGeneral(meas: [Complex, Complex, Complex], gam: [Complex, Complex, Complex]) {
  const A = meas.map((m, i) => [ONE, C.mul(gam[i], m), C.neg(gam[i])]);
  const [e00, e11, de] = solve3(A, meas);
  return { e00, e11, T: C.sub(C.mul(e00, e11), de) };
}

/** Ideal-standard SOL (closed form, same as src/core.js). */
export function solveSOL(open: Complex[], short: Complex[], load: Complex[]) {
  return open.map((_, i) => {
    const a = C.sub(open[i], load[i]), b = C.sub(short[i], load[i]), amb = C.sub(a, b);
    return { e00: load[i], e11: C.div(C.add(a, b), amb), T: C.div(C.scale(C.mul(a, b), -2), amb) };
  });
}

const isIdeal = (k: CalKit) =>
  !k.open.c0 && !k.open.c1 && !k.open.c2 && !k.open.c3 && !k.open.delayPs && !k.open.loss &&
  !k.short.l0 && !k.short.l1 && !k.short.l2 && !k.short.l3 && !k.short.delayPs && !k.short.loss &&
  k.load.r === 50 && !k.load.lPh && !k.load.cParallel && !k.load.delayPs && !k.load.loss;

export function correctS11(m: Complex, e00: Complex, e11: Complex, T: Complex): Complex {
  const d = C.sub(m, e00);
  return C.div(d, C.add(T, C.mul(e11, d)));
}

export function computeErrorTerms(cal: CalData): ErrorTerms {
  const n = cal.freqs.length;
  const t: ErrorTerms = { freqs: cal.freqs, e00: null, e11: null, T: null, iso: null, tr: null, e22: null, thruTrue: null };
  const { open, short, load, kit } = cal;
  if (open && short && load) {
    t.e00 = []; t.e11 = []; t.T = [];
    const ecalRefl = cal.stdRefl?.open && cal.stdRefl?.short && cal.stdRefl?.load
      ? [cal.stdRefl.open, cal.stdRefl.short, cal.stdRefl.load]
      : null;
    if (ecalRefl) {
      for (let i = 0; i < n; i++) {
        const e = solveSOLGeneral([open[i], short[i], load[i]], [ecalRefl[0][i], ecalRefl[1][i], ecalRefl[2][i]]);
        t.e00.push(e.e00); t.e11.push(e.e11); t.T.push(e.T);
      }
    } else if (isIdeal(kit)) {
      for (const e of solveSOL(open, short, load)) { t.e00.push(e.e00); t.e11.push(e.e11); t.T.push(e.T); }
    } else {
      for (let i = 0; i < n; i++) {
        const f = cal.freqs[i];
        const e = solveSOLGeneral([open[i], short[i], load[i]], [kitGamma(kit, "open", f), kitGamma(kit, "short", f), kitGamma(kit, "load", f)]);
        t.e00.push(e.e00); t.e11.push(e.e11); t.T.push(e.T);
      }
    }
  } else if (open || short) {
    // Response-only reflection calibration (with directivity if a load was measured).
    t.e00 = load ? load.slice() : Array.from({ length: n }, () => ZERO);
    t.e11 = Array.from({ length: n }, () => ZERO);
    t.T = Array.from({ length: n }, (_, i) => {
      const f = cal.freqs[i];
      return open ? C.div(C.sub(open[i], t.e00![i]), kitGamma(kit, "open", f)) : C.div(C.sub(short![i], t.e00![i]), kitGamma(kit, "short", f));
    });
  }
  if (cal.isolation) t.iso = cal.isolation.slice();
  if (cal.thru) {
    // True thru S21: direct per-frequency data (ECAL) or the kit thru model (delay + loss).
    t.thruTrue = cal.stdThru ?? cal.freqs.map((f) => {
      const w = 2 * Math.PI * f;
      const delayS = kit.thru.delayPs * 1e-12;
      const lossO = kit.thru.loss * 1e9; // GΩ/s → Ω/s
      const a = (lossO * delayS / (2 * Z0)) * Math.sqrt(f / 1e9);
      return C.scale(C.expj(-(w * delayS + a)), Math.exp(-a));
    });
    t.tr = []; t.e22 = [];
    for (let i = 0; i < n; i++) {
      const x = t.iso ? C.sub(cal.thru[i], t.iso[i]) : cal.thru[i];
      const s21t = t.thruTrue[i];
      if (cal.enhancedResponse && t.e00 && t.e11 && t.T && cal.thru11) {
        const e22 = correctS11(cal.thru11[i], t.e00[i], t.e11[i], t.T[i]);
        t.e22.push(e22);
        // M21 − e30 = e10e32·S21/(1 − e11·e22·S21²) for a matched thru
        t.tr.push(C.div(C.mul(x, C.sub(ONE, C.mul(C.mul(t.e11[i], e22), C.mul(s21t, s21t)))), s21t));
      } else {
        t.e22.push(ZERO);
        t.tr.push(C.div(x, s21t));
      }
    }
    if (!cal.enhancedResponse) t.e22 = null;
  }
  return t;
}

/** Linear interpolation of a complex array defined at sorted freqs. */
function interp(freqs: number[], arr: Complex[], f: number, hint: { i: number }): Complex {
  const n = freqs.length;
  if (n === 1 || f <= freqs[0]) return arr[0];
  if (f >= freqs[n - 1]) return arr[n - 1];
  let i = Math.min(Math.max(hint.i, 0), n - 2);
  while (i > 0 && freqs[i] > f) i--;
  while (i < n - 2 && freqs[i + 1] < f) i++;
  hint.i = i;
  const t = (f - freqs[i]) / (freqs[i + 1] - freqs[i] || 1);
  return C.lerp(arr[i], arr[i + 1], t);
}

export interface Correction {
  s11Delay: number; // seconds (electrical delay / port extension, applied as e^{+jωτ})
  s21Delay: number;
  s21OffsetDb: number;
  s11DcLossDb: number; // one-way DC loss (dB), de-embedded from S11
  s11LossDb: number;   // one-way frequency-dependent loss (dB) at s11LossFreq
  s11LossFreq: number; // reference frequency (Hz) for s11LossDb; 0 = no √f loss term
}

export const NO_CORRECTION: Correction = { s11Delay: 0, s21Delay: 0, s21OffsetDb: 0, s11DcLossDb: 0, s11LossDb: 0, s11LossFreq: 0 };

/** Apply error terms (interpolated when the sweep differs from the cal grid) and electrical delay. */
/** True when the error terms have to be interpolated onto these sweep points (different grid). */
export function calInterpolates(raw: SweepPoint[], terms: ErrorTerms | null): boolean {
  if (!terms) return false;
  const freqs = terms.freqs;
  return !(freqs.length === raw.length && raw.every((p, i) => Math.abs(p.f - freqs[i]) < 1));
}

export function applyCalibration(raw: SweepPoint[], terms: ErrorTerms | null, corr: Correction = NO_CORRECTION): SweepPoint[] {
  const same = !!terms && !calInterpolates(raw, terms);
  const freqs = terms?.freqs ?? [];
  const h = { i: 0 };
  const off = Math.pow(10, corr.s21OffsetDb / 20);
  // One closure for the whole sweep: an inline one per point allocated N closures every recompute.
  const pick = (a: Complex[] | null, i: number, f: number): Complex | null => (a ? (same ? a[i] : interp(freqs, a, f, h)) : null);
  const out: SweepPoint[] = new Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    const p = raw[i];
    let s11 = p.s11, s21 = p.s21;
    if (terms) {
      const e00 = pick(terms.e00, i, p.f), e11 = pick(terms.e11, i, p.f), T = pick(terms.T, i, p.f);
      const iso = pick(terms.iso, i, p.f), tr = pick(terms.tr, i, p.f), e22 = pick(terms.e22, i, p.f);
      if (e00 && e11 && T) s11 = correctS11(p.s11, e00, e11, T);
      let x = iso ? C.sub(p.s21, iso) : p.s21;
      if (tr) {
        x = C.div(x, tr);
        if (e22 && e11) x = C.mul(x, C.sub(ONE, C.mul(e11, s11)));
      }
      s21 = x;
    }
    const w = 2 * Math.PI * p.f;
    if (corr.s11Delay) s11 = C.mul(s11, C.expj(w * corr.s11Delay));
    const s11LossDb = (corr.s11DcLossDb || 0) + (corr.s11LossFreq ? (corr.s11LossDb || 0) * Math.sqrt(p.f / corr.s11LossFreq) : 0);
    if (s11LossDb) s11 = C.scale(s11, Math.pow(10, s11LossDb / 10));
    if (corr.s21Delay) s21 = C.mul(s21, C.expj(w * corr.s21Delay));
    if (off !== 1) s21 = C.scale(s21, off);
    out[i] = { f: p.f, s11, s21 };
  }
  return out;
}

export function calSummary(cal: CalData | null): string {
  if (!cal) return "none";
  const have = STANDARDS.filter((s) => cal[s]);
  const f0 = cal.freqs[0], f1 = cal.freqs[cal.freqs.length - 1];
  return `${have.map((s) => s.toUpperCase()).join(" ")} · ${(f0 / 1e6).toFixed(3)}–${(f1 / 1e6).toFixed(3)} MHz · ${cal.freqs.length} pts`;
}

export function calCovers(cal: CalData, start: number, stop: number): boolean {
  return start >= cal.freqs[0] - 1 && stop <= cal.freqs[cal.freqs.length - 1] + 1;
}

export function serializeCal(cal: CalData): string { return JSON.stringify({ format: "webvna-cal", version: 1, ...cal }); }

export function parseCal(text: string): CalData {
  const o = JSON.parse(text);
  if (o.format !== "webvna-cal" || !Array.isArray(o.freqs)) throw new Error("Not a WebVNA calibration file.");
  delete o.format; delete o.version;
  return { kit: IDEAL_KIT, enhancedResponse: false, ...o } as CalData;
}

/** A LibreVNA .calkit file parsed into WebVNA's CalKit representation. */
export interface LibreVnaKit {
  name: string;
  /** true when the file carries separate male and female standards. */
  separate: boolean;
  male?: CalKit;
  female?: CalKit;
  /** The single kit when standards are shared (not separate). */
  kit?: CalKit;
}

/** Parse a LibreVNA calibration-kit JSON (.calkit) into one or two WebVNA CalKits. */
export function parseLibreVnaCalkit(text: string): LibreVnaKit {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let j: any;
  try { j = JSON.parse(text); } catch { throw new Error("Not valid JSON."); }
  const standards: unknown[] = j?.standards;
  if (!Array.isArray(standards)) throw new Error("Not a LibreVNA calibration kit (missing \"standards\").");

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ofType = (t: string): any[] => standards
    .filter((s) => (s as { type?: string })?.type === t)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    .map((s) => ((s as { params?: any })?.params ?? {}) as any);

  const open = ofType("Open"), short = ofType("Short"), load = ofType("Load"), thru = ofType("Through");
  if (!open.length || !short.length || !load.length) throw new Error("Calibration kit is missing OPEN / SHORT / LOAD standards.");

  // LibreVNA stores the same scaled units as WebVNA: C in fF (1e-15 F), L in pH (1e-12 H),
  // delay in ps. Only the load's series inductance is stored in Henries, so convert it to pH.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const toKit = (o: any, s: any, l: any, t: any, nm: string): CalKit => ({
    name: nm,
    open: { c0: o.C0 ?? 0, c1: o.C1 ?? 0, c2: o.C2 ?? 0, c3: o.C3 ?? 0, delayPs: o.delay ?? 0, loss: o.loss ?? 0 },
    short: { l0: s.L0 ?? 0, l1: s.L1 ?? 0, l2: s.L2 ?? 0, l3: s.L3 ?? 0, delayPs: s.delay ?? 0, loss: s.loss ?? 0 },
    load: { r: l.resistance ?? 50, lPh: (l.Lseries ?? 0) / 1e-12, cParallel: (l.Cparallel ?? 0) / 1e-12, cFirst: l.Cfirst ?? true, delayPs: l.delay ?? 0, loss: l.loss ?? 0 },
    thru: { delayPs: t?.delay ?? 0, loss: t?.loss ?? 0 },
  });

  const separate = open.length > 1 || short.length > 1 || load.length > 1;
  const name = typeof j.Description === "string" && j.Description ? j.Description : "Imported kit";

  if (!separate) return { name, separate, kit: toKit(open[0], short[0], load[0], thru[0], name) };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const isFemale = (p: any) => /female/i.test(String(p?.name ?? ""));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pick = (arr: any[], female: boolean): any => arr.find((p) => isFemale(p) === female) ?? arr[female ? 1 : 0];
  const mo = pick(open, false), fo = pick(open, true);
  return {
    name,
    separate,
    male: toKit(mo, pick(short, false), pick(load, false), thru[0], String(mo?.name ?? "Male")),
    female: toKit(fo, pick(short, true), pick(load, true), thru[0], String(fo?.name ?? "Female")),
  };
}

/** Serialize a WebVNA CalKit into a LibreVNA .calkit JSON document (reverse of parseLibreVnaCalkit). */
export function serializeLibreVnaCalkit(kit: CalKit): string {
  const standards = [
    { type: "Open", params: { name: "Default", Z0: 50, delay: kit.open.delayPs, loss: kit.open.loss, C0: kit.open.c0, C1: kit.open.c1, C2: kit.open.c2, C3: kit.open.c3 } },
    { type: "Short", params: { name: "Default", Z0: 50, delay: kit.short.delayPs, loss: kit.short.loss, L0: kit.short.l0, L1: kit.short.l1, L2: kit.short.l2, L3: kit.short.l3 } },
    { type: "Load", params: { name: "Default", Z0: 50, delay: kit.load.delayPs, loss: kit.load.loss, resistance: kit.load.r, Cparallel: kit.load.cParallel * 1e-12, Lseries: kit.load.lPh * 1e-12, Cfirst: kit.load.cFirst } },
    { type: "Through", params: { name: "Default", Z0: 50, delay: kit.thru.delayPs, loss: kit.thru.loss } },
  ];
  return JSON.stringify({
    Description: kit.name,
    Manufacturer: "WebVNA",
    Serialnumber: "",
    standards,
    version: "WebVNA",
  }, null, 2);
}
