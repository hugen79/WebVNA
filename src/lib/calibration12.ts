// Full 12-term two-port SOLT calibration, port extensions and correction helpers.
import { C, ONE, ZERO, type Complex } from "./complex";
import type { SweepPoint } from "./litevna";

export interface FourPoint { f: number; s11: Complex; s21: Complex; s12: Complex; s22: Complex }
export interface SyntheticCalibrationResult { standards: TwelveTermInput; terms: TwelveTerm; measuredDut: FourPoint[] }
export interface StandardGammas { open: Complex[]; short: Complex[]; load: Complex[] }
export interface TwelveTermInput {
  openP1: FourPoint[]; shortP1: FourPoint[]; loadP1: FourPoint[];
  openP2: FourPoint[]; shortP2: FourPoint[]; loadP2: FourPoint[];
  thru: FourPoint[]; isolation?: FourPoint[];
  gammas: StandardGammas; gammasP2?: StandardGammas; thruTrue?: FourPoint[];
}
export interface DirectionTerms { directivity: Complex[]; sourceMatch: Complex[]; reflectionTracking: Complex[]; loadMatch: Complex[]; transmissionTracking: Complex[]; isolation: Complex[] }
export interface TwelveTerm { freqs: number[]; forward: DirectionTerms; reverse: DirectionTerms }
export class Calibration12Error extends Error {
  readonly index?: number;
  constructor(message: string, index?: number) { super(message); this.index = index; this.name = "Calibration12Error"; }
}

function solve3(a0: Complex[][], b0: Complex[]): Complex[] | null {
  const m = a0.map((r, i) => [...r, b0[i]]);
  for (let c = 0; c < 3; c++) {
    let p = c; for (let r = c + 1; r < 3; r++) if (C.abs(m[r][c]) > C.abs(m[p][c])) p = r;
    if (C.abs(m[p][c]) < 1e-12) return null;
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = 0; r < 3; r++) if (r !== c) {
      const k = C.div(m[r][c], m[c][c]);
      for (let j = c; j < 4; j++) m[r][j] = C.sub(m[r][j], C.mul(k, m[c][j]));
    }
  }
  return [0, 1, 2].map((i) => C.div(m[i][3], m[i][i]));
}
function solveOnePort(g: Complex[], measured: Complex[], index: number) {
  const a = measured.map((m, i) => [ONE, C.mul(g[i], m), C.neg(g[i])]);
  const x = solve3(a, measured);
  if (!x) throw new Calibration12Error("Degenerate SOL standard set", index);
  const [directivity, sourceMatch, de] = x, reflectionTracking = C.sub(C.mul(directivity, sourceMatch), de);
  return { directivity, sourceMatch, reflectionTracking };
}
const correctReflection = (m: Complex, d: Complex, s: Complex, r: Complex) => { const x = C.sub(m, d); return C.div(x, C.add(r, C.mul(s, x))); };
const solveLoad = (r: Complex, t11: Complex, t21: Complex, t12: Complex, t22: Complex) => {
  const off = C.sub(r, t11), den = C.add(C.mul(t21, t12), C.mul(t22, off));
  if (C.abs(den) < 1e-12) throw new Error("Degenerate through reflection");
  return C.div(off, den);
};
const emptyDirection = (): DirectionTerms => ({ directivity: [], sourceMatch: [], reflectionTracking: [], loadMatch: [], transmissionTracking: [], isolation: [] });
function verifyLengths(input: TwelveTermInput, n: number) {
  const required: [string, FourPoint[]][] = [["shortP1",input.shortP1],["loadP1",input.loadP1],["openP2",input.openP2],["shortP2",input.shortP2],["loadP2",input.loadP2],["thru",input.thru]];
  for (const [name, a] of required) if (a.length !== n) throw new Calibration12Error(`Missing or mismatched ${name}`);
  if ([input.gammas.open,input.gammas.short,input.gammas.load].some(a => a.length !== n)) throw new Calibration12Error("Mismatched standard gamma arrays");
  if (input.gammasP2 && [input.gammasP2.open,input.gammasP2.short,input.gammasP2.load].some(a => a.length !== n)) throw new Calibration12Error("Mismatched port 2 standard gamma arrays");
  if (input.isolation && input.isolation.length !== n) throw new Calibration12Error("Mismatched isolation array");
  if (input.thruTrue && input.thruTrue.length !== n) throw new Calibration12Error("Mismatched true through array");
}
const finite = (c: Complex | undefined) => !!c && Number.isFinite(c[0]) && Number.isFinite(c[1]);
/** Solve independent forward/reverse SOL sets, then load match, through tracking and isolation. */
export function solveTwelveTerm(input: TwelveTermInput): TwelveTerm {
  const n = input.openP1.length;
  if (!n) throw new Calibration12Error("No standards provided");
  verifyLengths(input,n);
  const out: TwelveTerm = { freqs: input.openP1.map(p=>p.f), forward: emptyDirection(), reverse: emptyDirection() };
  for (let i=0;i<n;i++) {
    const gam = [input.gammas.open[i],input.gammas.short[i],input.gammas.load[i]];
    const g2 = input.gammasP2 ?? input.gammas;
    const th=input.thru[i], truth=input.thruTrue?.[i] ?? {f:th.f,s11:ZERO,s21:ONE,s12:ONE,s22:ZERO};
    // NaN would sail through every magnitude comparison below and produce a silently invalid calibration.
    const values=[input.openP1[i].s11,input.shortP1[i].s11,input.loadP1[i].s11,input.openP2[i].s22,input.shortP2[i].s22,input.loadP2[i].s22,th.s11,th.s21,th.s12,th.s22,...gam,...[g2.open[i],g2.short[i],g2.load[i]]];
    if(!values.every(finite)) throw new Calibration12Error("Non-finite standard data",i);
    if (th.f !== input.openP1[i].f) throw new Calibration12Error("Through grid differs from the standards",i);
    const p1 = solveOnePort(gam,[input.openP1[i].s11,input.shortP1[i].s11,input.loadP1[i].s11],i);
    const p2 = solveOnePort([g2.open[i],g2.short[i],g2.load[i]],[input.openP2[i].s22,input.shortP2[i].s22,input.loadP2[i].s22],i);
    for (const term of [p1,p2]) if (C.abs(term.directivity) > 1 || C.abs(term.sourceMatch) > 1) throw new Calibration12Error("Implausible SOL error terms", i);
    let lf:Complex, lr:Complex;
    try {
      const r1=correctReflection(th.s11,p1.directivity,p1.sourceMatch,p1.reflectionTracking);
      const r2=correctReflection(th.s22,p2.directivity,p2.sourceMatch,p2.reflectionTracking);
      lf=solveLoad(r1,truth.s11,truth.s21,truth.s12,truth.s22);
      lr=solveLoad(r2,truth.s22,truth.s12,truth.s21,truth.s11);
    } catch { throw new Calibration12Error("Degenerate through data",i); }
    const isoF=input.isolation?.[i].s21 ?? ZERO, isoR=input.isolation?.[i].s12 ?? ZERO;
    const oneMinus=(a:Complex,b:Complex)=>C.sub(ONE,C.mul(a,b));
    const df=C.sub(C.mul(oneMinus(p1.sourceMatch,truth.s11),oneMinus(lf,truth.s22)),C.mul(C.mul(p1.sourceMatch,lf),C.mul(truth.s12,truth.s21)));
    const dr=C.sub(C.mul(oneMinus(p2.sourceMatch,truth.s22),oneMinus(lr,truth.s11)),C.mul(C.mul(p2.sourceMatch,lr),C.mul(truth.s12,truth.s21)));
    if (C.abs(truth.s21)<1e-9 || C.abs(truth.s12)<1e-9) throw new Calibration12Error("Degenerate through transmission",i);
    const tf=C.div(C.mul(C.sub(th.s21,isoF),df),truth.s21), tr=C.div(C.mul(C.sub(th.s12,isoR),dr),truth.s12);
    // An unplugged or lossy through would otherwise be "calibrated" into a zero correction.
    if (C.abs(tf) < 1e-3 || C.abs(tr) < 1e-3) throw new Calibration12Error("Through measurement has no usable transmission", i);
    for(const [d,vals] of [[out.forward,[p1.directivity,p1.sourceMatch,p1.reflectionTracking,lf,tf,isoF]],[out.reverse,[p2.directivity,p2.sourceMatch,p2.reflectionTracking,lr,tr,isoR]]] as [DirectionTerms,Complex[]][]) {
      d.directivity.push(vals[0]); d.sourceMatch.push(vals[1]); d.reflectionTracking.push(vals[2]); d.loadMatch.push(vals[3]); d.transmissionTracking.push(vals[4]); d.isolation.push(vals[5]);
    }
  }
  return out;
}
function termIndex(freqs:number[],f:number):number {
  let lo=0,hi=freqs.length;
  while(lo<hi){const mid=(lo+hi)>>>1;if(freqs[mid]<f)lo=mid+1;else hi=mid;}
  if(lo<freqs.length&&Math.abs(freqs[lo]-f)<=1e-6)return lo;
  return -lo-1;
}
function interp(freqs:number[], a:Complex[], f:number):Complex {
  if(freqs.length===1||f<=freqs[0]) return a[0]; if(f>=freqs[freqs.length-1]) return a[a.length-1];
  let lo=0,hi=freqs.length-1;
  while(hi-lo>1){const mid=(lo+hi)>>>1;if(freqs[mid]<=f)lo=mid;else hi=mid;}
  return C.lerp(a[lo],a[hi],(f-freqs[lo])/(freqs[hi]-freqs[lo]||1));
}
function termsAt(terms:TwelveTerm, dir:DirectionTerms, f:number): Complex[] {
  const i=termIndex(terms.freqs,f);
  return [dir.directivity,dir.sourceMatch,dir.reflectionTracking,dir.loadMatch,dir.transmissionTracking,dir.isolation].map(a=>i>=0?a[i]:interp(terms.freqs,a,f));
}
/** Write the six error terms of one direction at `f` into `out` (starting at `at`), without allocating. */
function fillTermsAt(terms:TwelveTerm, dir:DirectionTerms, f:number, out:Complex[], at:number): void {
  const i=termIndex(terms.freqs,f), freqs=terms.freqs;
  const vectors=[dir.directivity,dir.sourceMatch,dir.reflectionTracking,dir.loadMatch,dir.transmissionTracking,dir.isolation];
  for (let k=0;k<6;k++) {
    const a=vectors[k], slot=out[at+k];
    if (i>=0) { slot[0]=a[i][0]; slot[1]=a[i][1]; continue; }
    const n=freqs.length;
    const lo0=a[0], hi0=a[n-1];
    if (n===1||f<=freqs[0]) { slot[0]=lo0[0]; slot[1]=lo0[1]; continue; }
    if (f>=freqs[n-1]) { slot[0]=hi0[0]; slot[1]=hi0[1]; continue; }
    let lo=0, hi=n-1;
    while(hi-lo>1){const mid=(lo+hi)>>1;if(freqs[mid]<=f)lo=mid;else hi=mid;}
    const t=(f-freqs[lo])/(freqs[hi]-freqs[lo]||1), A=a[lo], B=a[hi];
    slot[0]=A[0]+(B[0]-A[0])*t; slot[1]=A[1]+(B[1]-A[1])*t;
  }
}
/** True when every point sits exactly on a calibration point, so the terms can be indexed directly. */
function onCalGrid(terms:TwelveTerm, raw:SweepPoint[]): boolean {
  const n=terms.freqs.length;
  if (n!==raw.length) return false;
  const f=terms.forward, r=terms.reverse;
  if ([f.directivity,f.sourceMatch,f.reflectionTracking,f.loadMatch,f.transmissionTracking,f.isolation,
    r.directivity,r.sourceMatch,r.reflectionTracking,r.loadMatch,r.transmissionTracking,r.isolation].some(v=>v.length!==n)) return false;
  for (let i=0;i<n;i++) if (Math.abs(raw[i].f-terms.freqs[i])>1e-6) return false;
  return true;
}

// Scratch tuples for the correction below. The C.* helpers allocate a fresh tuple per operation and
// the 12-term inversion runs about sixty of them per point, which dominated the per-sweep cost.
const P1: Complex=[0,0], P2: Complex=[0,0], X: Complex=[0,0], Y: Complex=[0,0];
const A: Complex=[0,0], B: Complex=[0,0], K: Complex=[0,0], M: Complex=[0,0];
const S11: Complex=[0,0], S22: Complex=[0,0], T1: Complex=[0,0], T2: Complex=[0,0];
// Each writes both parts only after reading its inputs, so `out` may alias `a` or `b`.
function mulInto(out:Complex, a:Complex, b:Complex): void { const r=a[0]*b[0]-a[1]*b[1], i=a[0]*b[1]+a[1]*b[0]; out[0]=r; out[1]=i; }
function addInto(out:Complex, a:Complex, b:Complex): void { const r=a[0]+b[0], i=a[1]+b[1]; out[0]=r; out[1]=i; }
function subInto(out:Complex, a:Complex, b:Complex): void { const r=a[0]-b[0], i=a[1]-b[1]; out[0]=r; out[1]=i; }
function divInto(out:Complex, a:Complex, b:Complex): void { const d=b[0]*b[0]+b[1]*b[1]||1e-30, r=(a[0]*b[0]+a[1]*b[1])/d, i=(a[1]*b[0]-a[0]*b[1])/d; out[0]=r; out[1]=i; }
/** Invert the measurement model for one point, given its twelve error terms. */
function correctPoint(p:SweepPoint, df:Complex, sf:Complex, rf:Complex, lf:Complex, tf:Complex, xf:Complex,
  dr:Complex, sr:Complex, rr:Complex, lr:Complex, tr:Complex, xr:Complex): SweepPoint {
  const m22=p.s22??ZERO, m12=p.s12??ZERO;
  // p1 = (m11 - df) / (rf + sf (m11 - df)), p2 = (m22 - dr) / (rr + sr (m22 - dr))
  subInto(T1,p.s11,df); mulInto(T2,sf,T1); addInto(T2,rf,T2); divInto(P1,T1,T2);
  subInto(T1,m22,dr); mulInto(T2,sr,T1); addInto(T2,rr,T2); divInto(P2,T1,T2);
  // x = (m21 - xf) / tf,  y = (m12 - xr) / tr
  subInto(T1,p.s21,xf); divInto(X,T1,tf);
  subInto(T1,m12,xr); divInto(Y,T1,tr);
  // a = 1 - sf p1,  b = 1 - sr p2
  mulInto(T1,sf,P1); subInto(A,ONE,T1);
  mulInto(T1,sr,P2); subInto(B,ONE,T1);
  // k = lf x y a b,  m = lr x y a b  (same association as the C.* chain)
  mulInto(K,lf,X); mulInto(K,K,Y); mulInto(K,K,A); mulInto(K,K,B);
  mulInto(M,lr,X); mulInto(M,M,Y); mulInto(M,M,A); mulInto(M,M,B);
  // s11 = (p1 - k) / (1 - k lr),  s22 = (p2 - m) / (1 - m lf)
  subInto(T1,P1,K); mulInto(T2,K,lr); subInto(T2,ONE,T2); divInto(S11,T1,T2);
  subInto(T1,P2,M); mulInto(T2,M,lf); subInto(T2,ONE,T2); divInto(S22,T1,T2);
  // s21 = x (1 - lf s22) a
  mulInto(T1,lf,S22); subInto(T1,ONE,T1); mulInto(T1,X,T1); mulInto(T1,T1,A);
  const out: SweepPoint = {f:p.f,s11:[S11[0],S11[1]],s21:[T1[0],T1[1]]};
  // Forward-only input has no reverse parameters to correct; don't invent them.
  if (p.s12) { mulInto(T2,lr,S11); subInto(T2,ONE,T2); mulInto(T2,Y,T2); mulInto(T2,T2,B); out.s12=[T2[0],T2[1]]; }
  if (p.s22) out.s22=[S22[0],S22[1]];
  return out;
}
/** General path: locate and interpolate the terms at each point's own frequency. */
export function applyTwelveTermInterpolated(raw: SweepPoint[], terms: TwelveTerm): SweepPoint[] {
  // One scratch set for the whole sweep; the terms are consumed by the point they belong to.
  const buf: Complex[] = Array.from({length:12},()=>[0,0] as Complex);
  const out: SweepPoint[] = new Array(raw.length);
  for (let i=0;i<raw.length;i++) {
    const p=raw[i];
    fillTermsAt(terms,terms.forward,p.f,buf,0);
    fillTermsAt(terms,terms.reverse,p.f,buf,6);
    out[i]=correctPoint(p,buf[0],buf[1],buf[2],buf[3],buf[4],buf[5],buf[6],buf[7],buf[8],buf[9],buf[10],buf[11]);
  }
  return out;
}
/** Exact inverse of the RustVNA full two-port measurement model. */
export function applyTwelveTerm(raw: SweepPoint[], terms: TwelveTerm): SweepPoint[] {
  // Sweep settings rarely change between calibration and measurement, so the on-grid case is the
  // common one: index the terms directly instead of locating and interpolating them per point.
  if (!onCalGrid(terms, raw)) return applyTwelveTermInterpolated(raw, terms);
  const f=terms.forward, r=terms.reverse, out:SweepPoint[]=new Array(raw.length);
  for (let i=0;i<raw.length;i++) {
    out[i]=correctPoint(raw[i], f.directivity[i],f.sourceMatch[i],f.reflectionTracking[i],f.loadMatch[i],f.transmissionTracking[i],f.isolation[i],
      r.directivity[i],r.sourceMatch[i],r.reflectionTracking[i],r.loadMatch[i],r.transmissionTracking[i],r.isolation[i]);
  }
  return out;
}

export interface PortExtension { delay: number; dcLossDb: number; lossDb: number; lossFreq: number }
/** Forward model used by deterministic simulator fixtures; exact inverse of applyTwelveTerm. */
export function simulateTwelveTermMeasure(truth: FourPoint, terms: TwelveTerm): FourPoint {
  const [df,sf,rf,lf,tf,xf]=termsAt(terms,terms.forward,truth.f), [dr,sr,rr,lr,tr,xr]=termsAt(terms,terms.reverse,truth.f);
  const one=ONE, s11=truth.s11,s21=truth.s21,s12=truth.s12,s22=truth.s22;
  const denF=C.sub(C.mul(C.sub(one,C.mul(sf,s11)),C.sub(one,C.mul(lf,s22))),C.mul(C.mul(C.mul(sf,lf),s12),s21));
  const denR=C.sub(C.mul(C.sub(one,C.mul(sr,s22)),C.sub(one,C.mul(lr,s11))),C.mul(C.mul(C.mul(sr,lr),s12),s21));
  const reflF=C.add(s11,C.div(C.mul(C.mul(lf,s21),s12),C.sub(one,C.mul(lf,s22))));
  const reflR=C.add(s22,C.div(C.mul(C.mul(lr,s21),s12),C.sub(one,C.mul(lr,s11))));
  return {f:truth.f,
    s11:C.add(df,C.div(C.mul(rf,reflF),C.sub(one,C.mul(sf,reflF)))),
    s21:C.add(xf,C.div(C.mul(tf,s21),denF)),
    s12:C.add(xr,C.div(C.mul(tr,s12),denR)),
    s22:C.add(dr,C.div(C.mul(rr,reflR),C.sub(one,C.mul(sr,reflR))))};
}

