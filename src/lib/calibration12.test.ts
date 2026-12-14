import { describe, expect, it } from "vitest";
import { C, type Complex } from "./complex";
import { applyTwelveTerm, applyTwelveTermInterpolated, simulateTwelveTermMeasure, solveTwelveTerm, type FourPoint, type TwelveTermInput } from "./calibration12";
import { portExtensionMeasure } from "./analysis";
import { IDEAL_KIT, parseCal, serializeCal, type CalData } from "./calibration";

const frequencies = (n=3): number[] => Array.from({length:n},(_,i)=>1e8+i*1e6);
const standardPoint=(f:number,g:Complex):FourPoint=>({f,s11:g,s21:[0,0],s12:[0,0],s22:g});
function rawFromError(truth:FourPoint):FourPoint {
 const {f,s11,s21,s12,s22}=truth, one:Complex=[1,0];
 const edf=C.polar(.025,.1), esf=C.polar(.04,-.2), erf=C.polar(.91,.3), elf=C.polar(.03,.25), etf=C.polar(.77,.42), exf=C.polar(.001,.2);
 const edr=C.polar(.02,-.11), esr=C.polar(.035,.18), err=C.polar(.88,-.24), elr=C.polar(.025,-.3), etr=C.polar(.82,-.35), exr=C.polar(.0015,-.1);
 const denF=C.sub(C.mul(C.sub(one,C.mul(esf,s11)),C.sub(one,C.mul(elf,s22))),C.mul(C.mul(C.mul(esf,elf),s12),s21));
 const denR=C.sub(C.mul(C.sub(one,C.mul(esr,s22)),C.sub(one,C.mul(elr,s11))),C.mul(C.mul(C.mul(esr,elr),s12),s21));
 const rf=C.add(s11,C.div(C.mul(C.mul(elf,s21),s12),C.sub(one,C.mul(elf,s22))));
 const rr=C.add(s22,C.div(C.mul(C.mul(elr,s21),s12),C.sub(one,C.mul(elr,s11))));
 return {f,s11:C.add(edf,C.div(C.mul(erf,rf),C.sub(one,C.mul(esf,rf)))),s21:C.add(exf,C.div(C.mul(etf,s21),denF)),s12:C.add(exr,C.div(C.mul(etr,s12),denR)),s22:C.add(edr,C.div(C.mul(err,rr),C.sub(one,C.mul(esr,rr))))};
}
function fixture(n=3): {input:TwelveTermInput;truth:FourPoint[]} {
 const fs=frequencies(n), gammas={open:fs.map(()=>[1,0] as Complex),short:fs.map(()=>[-1,0] as Complex),load:fs.map(()=>[0,0] as Complex)};
 const standard=(a:Complex[])=>a.map((g,i)=>rawFromError(standardPoint(fs[i]!,g)));
 const thru=fs.map(f=>rawFromError({f,s11:[0,0],s21:[1,0],s12:[1,0],s22:[0,0]}));
 const truth=fs.map(f=>({f,s11:C.polar(.2,.3),s21:C.polar(.65,-.4),s12:C.polar(.55,.2),s22:C.polar(.13,-.5)}));
 return {input:{openP1:standard(gammas.open),shortP1:standard(gammas.short),loadP1:standard(gammas.load),openP2:standard(gammas.open),shortP2:standard(gammas.short),loadP2:standard(gammas.load),thru,gammas},truth};
}
describe("full two-port calibration",()=>{
 it("solves and corrects all four S parameters",()=>{
  const {input,truth}=fixture(), terms=solveTwelveTerm(input);
  const measured=truth.map(p=>simulateTwelveTermMeasure(p,terms)), got=applyTwelveTerm(measured,terms);
  for(let i=0;i<got.length;i++) for(const k of ["s11","s21","s12","s22"] as const) expect(C.abs(C.sub(got[i]![k] ?? [0,0],truth[i]![k]))).toBeLessThan(1e-8);
 });
 it("roundtrips optional reverse SOL data and the 12-term solution",()=>{
  const {input}=fixture(),twelveTerm=solveTwelveTerm(input),data:CalData={name:"full",created:"",freqs:twelveTerm.freqs,kit:IDEAL_KIT,enhancedResponse:false,port2:{open:input.openP2.map(p=>p.s22),short:input.shortP2.map(p=>p.s22),load:input.loadP2.map(p=>p.s22)},twelveTerm};
  const back=parseCal(serializeCal(data));
  expect(back.port2?.open).toEqual(data.port2?.open);
  expect(back.twelveTerm?.reverse.transmissionTracking).toEqual(twelveTerm.reverse.transmissionTracking);
 });
 it("estimates reflection delay",()=>{
  const f=frequencies(20),delay=3e-9,r=f.map(x=>C.polar(1,-2*Math.PI*x*delay));
  expect(portExtensionMeasure(r,f).delay).toBeCloseTo(delay,12);
 });
 it("estimates reflection delay on a logarithmic sweep",()=>{
  // The phase slope has to span the whole sweep; the first step alone is wrong by orders of magnitude.
  const f=Array.from({length:201},(_,i)=>1e6*Math.pow(1e3,i/200)),delay=3e-9,r=f.map(x=>C.polar(1,-2*Math.PI*x*delay));
  expect(portExtensionMeasure(r,f).delay).toBeCloseTo(delay,9);
 });
 it("rejects a through with no usable transmission",()=>{
  const {input}=fixture();
  const dead=input.thru.map(p=>({...p,s21:[0,0] as Complex,s12:[0,0] as Complex}));
  expect(()=>solveTwelveTerm({...input,thru:dead})).toThrow(/no usable transmission/i);
 });
 it("rejects non-finite standard data",()=>{
  const {input}=fixture();
  const open=input.openP1.map((p,i)=>i===1?{...p,s11:[NaN,0] as Complex}:p);
  expect(()=>solveTwelveTerm({...input,openP1:open})).toThrow(/non-finite/i);
 });
 it("leaves forward-only data without reverse parameters",()=>{
  const {input,truth}=fixture(),terms=solveTwelveTerm(input);
  const forwardOnly=truth.map(p=>({f:p.f,s11:p.s11,s21:p.s21}));
  const got=applyTwelveTerm(forwardOnly,terms);
  expect(got[0]!.s12).toBeUndefined();
  expect(got[0]!.s22).toBeUndefined();
 });
 it("rejects calibration files with no points or unsorted frequencies",()=>{
  expect(()=>parseCal(JSON.stringify({format:"webvna-cal",version:1,freqs:[]}))).toThrow(/no frequency points/i);
  const {input}=fixture(),twelveTerm=solveTwelveTerm(input);
  const data:CalData={name:"bad",created:"",freqs:[3e8,1e8,2e8],kit:IDEAL_KIT,enhancedResponse:false,twelveTerm};
  expect(()=>parseCal(serializeCal(data))).toThrow(/ascending/i);
 });
 it("keeps a CW calibration whose frequencies all repeat",()=>{
  const data:CalData={name:"cw",created:"",freqs:[1e8,1e8,1e8],kit:IDEAL_KIT,enhancedResponse:false,
    open:[[1,0],[1,0],[1,0]],short:[[-1,0],[-1,0],[-1,0]],load:[[0,0],[0,0],[0,0]]};
  expect(parseCal(serializeCal(data)).freqs).toEqual([1e8,1e8,1e8]);
 });
 it("indexes terms directly on the calibration grid, identically to interpolating them",()=>{
  // The on-grid fast path must be a pure shortcut: same numbers, only without the lookup.
  const {input,truth}=fixture(64),terms=solveTwelveTerm(input);
  const measured=truth.map(p=>simulateTwelveTermMeasure(p,terms));
  const fast=applyTwelveTerm(measured,terms), slow=applyTwelveTermInterpolated(measured,terms);
  expect(fast).toHaveLength(slow.length);
  for(let i=0;i<fast.length;i++) for(const k of ["s11","s21","s12","s22"] as const) {
    expect(C.abs(C.sub(fast[i]![k]??[0,0],slow[i]![k]??[0,0]))).toBeLessThan(1e-12);
  }
  // A shifted grid must still take the interpolating path.
  const shifted=measured.map(p=>({...p,f:p.f+333_333}));
  expect(applyTwelveTerm(shifted,terms)[0]!.s11).toEqual(applyTwelveTermInterpolated(shifted,terms)[0]!.s11);
 });
 it("matches the allocating C.* formulation point for point",()=>{
  // The hot path writes into scratch tuples instead of allocating; this pins it to the readable form.
  const {input,truth}=fixture(128),terms=solveTwelveTerm(input);
  const measured=truth.map(p=>simulateTwelveTermMeasure(p,terms));
  const F=terms.forward, R=terms.reverse, one:Complex=[1,0];
  const refl=(m:Complex,d:Complex,s:Complex,r:Complex)=>{const o=C.sub(m,d);return C.div(o,C.add(r,C.mul(s,o)));};
  const reference=measured.map((p,i)=>{
    const p1=refl(p.s11,F.directivity[i]!,F.sourceMatch[i]!,F.reflectionTracking[i]!);
    const p2=refl(p.s22??[0,0],R.directivity[i]!,R.sourceMatch[i]!,R.reflectionTracking[i]!);
    const x=C.div(C.sub(p.s21,F.isolation[i]!),F.transmissionTracking[i]!);
    const y=C.div(C.sub(p.s12??[0,0],R.isolation[i]!),R.transmissionTracking[i]!);
    const a=C.sub(one,C.mul(F.sourceMatch[i]!,p1)), b=C.sub(one,C.mul(R.sourceMatch[i]!,p2));
    const k=C.mul(C.mul(C.mul(C.mul(F.loadMatch[i]!,x),y),a),b), m=C.mul(C.mul(C.mul(C.mul(R.loadMatch[i]!,x),y),a),b);
    const s11=C.div(C.sub(p1,k),C.sub(one,C.mul(k,R.loadMatch[i]!))), s22=C.div(C.sub(p2,m),C.sub(one,C.mul(m,F.loadMatch[i]!)));
    return {f:p.f,s11,s21:C.mul(C.mul(x,C.sub(one,C.mul(F.loadMatch[i]!,s22))),a),
      s12:C.mul(C.mul(y,C.sub(one,C.mul(R.loadMatch[i]!,s11))),b),s22};
  });
  const got=applyTwelveTerm(measured,terms);
  for(let i=0;i<got.length;i++) for(const k of ["s11","s21","s12","s22"] as const) {
    expect(C.abs(C.sub(got[i]![k]!,reference[i]![k]!))).toBeLessThan(1e-12);
  }
 });
 it("interpolates off-grid terms the same way a plain lerp does",()=>{
  const {input,truth}=fixture(64),terms=solveTwelveTerm(input),fs=terms.freqs;
  const measured=truth.map(p=>simulateTwelveTermMeasure(p,terms)).map(p=>({...p,f:p.f+333_333}));
  // Reference: locate the bracketing pair by scanning, then lerp with C.*.
  const at=(a:Complex[],f:number):Complex=>{
    if(f<=fs[0]!)return a[0]!; if(f>=fs[fs.length-1]!)return a[a.length-1]!;
    let i=0; while(i<fs.length-2&&fs[i+1]!<f)i++;
    return C.lerp(a[i]!,a[i+1]!,(f-fs[i]!)/(fs[i+1]!-fs[i]!||1));
  };
  const F=terms.forward,R=terms.reverse,one:Complex=[1,0];
  const refl=(m:Complex,d:Complex,s:Complex,r:Complex)=>{const o=C.sub(m,d);return C.div(o,C.add(r,C.mul(s,o)));};
  const reference=measured.map(p=>{
    const df=at(F.directivity,p.f),sf=at(F.sourceMatch,p.f),rf=at(F.reflectionTracking,p.f),lf=at(F.loadMatch,p.f),tf=at(F.transmissionTracking,p.f),xf=at(F.isolation,p.f);
    const dr=at(R.directivity,p.f),sr=at(R.sourceMatch,p.f),rr=at(R.reflectionTracking,p.f),lr=at(R.loadMatch,p.f),tr=at(R.transmissionTracking,p.f),xr=at(R.isolation,p.f);
    const p1=refl(p.s11,df,sf,rf),p2=refl(p.s22??[0,0],dr,sr,rr);
    const x=C.div(C.sub(p.s21,xf),tf),y=C.div(C.sub(p.s12??[0,0],xr),tr);
    const a=C.sub(one,C.mul(sf,p1)),b=C.sub(one,C.mul(sr,p2));
    const k=C.mul(C.mul(C.mul(C.mul(lf,x),y),a),b),m=C.mul(C.mul(C.mul(C.mul(lr,x),y),a),b);
    const s11=C.div(C.sub(p1,k),C.sub(one,C.mul(k,lr))),s22=C.div(C.sub(p2,m),C.sub(one,C.mul(m,lf)));
    return {f:p.f,s11,s21:C.mul(C.mul(x,C.sub(one,C.mul(lf,s22))),a),s12:C.mul(C.mul(y,C.sub(one,C.mul(lr,s11))),b),s22};
  });
  const got=applyTwelveTermInterpolated(measured,terms);
  for(let i=0;i<got.length;i++) for(const k of ["s11","s21","s12","s22"] as const) {
    expect(C.abs(C.sub(got[i]![k]!,reference[i]![k]!))).toBeLessThan(1e-12);
  }
 });
 it("keeps the on-grid path from being slower than interpolating",()=>{
  const {input,truth}=fixture(4096),terms=solveTwelveTerm(input);
  const measured=truth.map(p=>simulateTwelveTermMeasure(p,terms));
  const time=(fn:()=>unknown)=>{const t0=performance.now();for(let i=0;i<3;i++)fn();return (performance.now()-t0)/3;};
  applyTwelveTerm(measured,terms);applyTwelveTermInterpolated(measured,terms);
  const fast=time(()=>applyTwelveTerm(measured,terms)), slow=time(()=>applyTwelveTermInterpolated(measured,terms));
  console.log(`applyTwelveTerm on-grid ${fast.toFixed(2)} ms vs interpolated ${slow.toFixed(2)} ms (4096 points)`);
  expect(fast).toBeLessThan(slow*1.5);
 });
});
