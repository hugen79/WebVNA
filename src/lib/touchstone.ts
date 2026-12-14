// Touchstone .s1p/.s2p export and import (RI / MA / DB, Hz…GHz, any reference impedance), CSV export.
import { C, type Complex } from "./complex";
import { channelValue, type SweepPoint } from "./litevna";
import { Z0 } from "./calibration";
import { formatValue, impedance, swr } from "./formats";

export function writeTouchstone(data: SweepPoint[], ports: 1 | 2, comment = "WebVNA", format: "RI" | "MA" | "DB" = "RI"): string {
  const lines = [`! ${comment}`, `! ${new Date().toISOString()}`, `# Hz S ${format} R ${Z0}`];
  const e = (v: number) => v.toExponential(9);
  const pair = (s: Complex) => {
    if (format === "RI") return `${e(s[0])} ${e(s[1])}`;
    const m = C.abs(s), a = (C.arg(s) * 180) / Math.PI;
    return format === "MA" ? `${e(m)} ${e(a)}` : `${e(20 * Math.log10(Math.max(m, 1e-15)))} ${e(a)}`;
  };
  const hasReverse = data.length > 0 && data.every((p) => p.s12 != null && p.s22 != null);
  if (ports === 2) lines.splice(1, 0, `! WebVNA ${hasReverse ? "four measured parameters" : "forward-only data"}`);
  for (const p of data) {
    const f = Math.round(p.f);
    // Preserve legacy forward-only export convention: S12=S21, S22=0.
    const s12 = hasReverse ? channelValue(p, "s12") : p.s21;
    const s22 = hasReverse ? channelValue(p, "s22") : [0, 0] as Complex;
    lines.push(ports === 1 ? `${f} ${pair(p.s11)}` : `${f} ${pair(p.s11)} ${pair(p.s21)} ${pair(s12)} ${pair(s22)}`);
  }
  return lines.join("\n") + "\n";
}

export interface TouchstoneFile { ports: number; z0: number; data: SweepPoint[]; comments: string[]; legacyForwardOnly: boolean }

export function parseTouchstone(text: string, nameHint = ""): TouchstoneFile {
  let unit = 1e9, fmt = "MA", z0 = 50, ports = /\.s2p$/i.test(nameHint) ? 2 : /\.s1p$/i.test(nameHint) ? 1 : 0;
  const comments: string[] = [];
  const nums: number[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const ci = raw.indexOf("!");
    if (ci >= 0) comments.push(raw.slice(ci + 1).trim());
    const line = (ci >= 0 ? raw.slice(0, ci) : raw).trim();
    if (!line) continue;
    if (line.startsWith("#")) {
      const t = line.slice(1).trim().toUpperCase().split(/\s+/);
      for (let i = 0; i < t.length; i++) {
        const k = t[i];
        if (k === "HZ") unit = 1; else if (k === "KHZ") unit = 1e3; else if (k === "MHZ") unit = 1e6; else if (k === "GHZ") unit = 1e9;
        else if (k === "RI" || k === "MA" || k === "DB") fmt = k;
        else if (k === "R" && t[i + 1]) { z0 = parseFloat(t[i + 1]); i++; }
      }
      continue;
    }
    if (line.startsWith("[")) continue; // Touchstone 2.0 keywords
    for (const tok of line.split(/\s+/)) nums.push(parseFloat(tok));
  }
  if (!ports) {
    // Guess from the row width of the data: 3 → 1-port, 9 → 2-port.
    const firstRow = text.split(/\r?\n/).map((l) => l.split("!")[0].trim()).find((l) => l && !l.startsWith("#") && !l.startsWith("["));
    ports = firstRow && firstRow.split(/\s+/).length >= 9 ? 2 : 1;
  }
  const per = ports === 1 ? 3 : 9;
  const toC = (a: number, b: number): Complex => {
    if (fmt === "RI") return [a, b];
    const m = fmt === "DB" ? Math.pow(10, a / 20) : a;
    return C.polar(m, (b * Math.PI) / 180);
  };
  const data: SweepPoint[] = [];
  for (let i = 0; i + per <= nums.length; i += per) {
    const f = nums[i] * unit;
    const s11 = toC(nums[i + 1], nums[i + 2]);
    const s21 = ports === 2 ? toC(nums[i + 3], nums[i + 4]) : ([0, 0] as Complex);
    const s12 = ports === 2 ? toC(nums[i + 5], nums[i + 6]) : ([0, 0] as Complex);
    const s22 = ports === 2 ? toC(nums[i + 7], nums[i + 8]) : ([0, 0] as Complex);
    // Renormalise to 50 Ω if the file uses another reference impedance.
    if (!Number.isFinite(f) || f < 0 || [s11, s21, s12, s22].some((v) => v.some((n) => !Number.isFinite(n)))) {
      throw new Error("Invalid Touchstone data point.");
    }
    data.push(ports === 2 ? { f, s11, s21, s12, s22 } : { f, s11, s21 });
  }
  if (!data.length || nums.length % per !== 0 || !(z0 > 0)) throw new Error("Invalid or incomplete Touchstone data.");
  // Everything downstream (interpolation, TDR, marker search) assumes a sorted axis. Equal
  // frequencies are allowed: a CW sweep exports the same frequency on every row.
  for (let i = 1; i < data.length; i++) if (!(data[i].f >= data[i - 1].f)) throw new Error("Touchstone frequencies must be in ascending order.");
  // Older WebVNA exports duplicated S21 into S12 and filled S22 with zeros.
  const legacyForwardOnly = ports === 2 && (comments.includes("WebVNA forward-only data")
    || (comments.some((line) => /^WebVNA(?:\s|$)/i.test(line)) && !comments.includes("WebVNA four measured parameters")
      && data.every((p) => C.abs(C.sub(channelValue(p, "s12"), p.s21)) < 1e-12 && C.abs(channelValue(p, "s22")) < 1e-12)));
  if (legacyForwardOnly) for (const p of data) { delete p.s12; delete p.s22; }
  if (z0 !== Z0) for (const p of data) {
    if (!p.s12 || !p.s22) {
      // Single port: Γ' = (Γ − g)/(1 − gΓ) with g = (Z0 − z)/(Z0 + z). Going through the impedance
      // instead would turn an ideal open (Γ = 1, infinite Z) into a short.
      const g = (Z0 - z0) / (Z0 + z0);
      p.s11 = C.div(C.sub(p.s11, [g, 0]), C.sub([1, 0], C.scale(p.s11, g)));
      continue;
    }
    // For an equal real reference impedance on both ports, S' = (S − gI)(I − gS)^−1.
    const g = (Z0 - z0) / (Z0 + z0);
    const a = C.sub([1, 0], C.scale(p.s11, g)), d = C.sub([1, 0], C.scale(p.s22, g));
    const cross = C.mul(p.s12, p.s21);
    const det = C.sub(C.mul(a, d), C.scale(cross, g * g));
    const s11 = C.div(C.add(C.mul(C.sub(p.s11, [g, 0]), d), C.scale(cross, g)), det);
    const s22 = C.div(C.add(C.mul(C.sub(p.s22, [g, 0]), a), C.scale(cross, g)), det);
    p.s12 = C.div(C.scale(p.s12, 1 - g * g), det);
    p.s21 = C.div(C.scale(p.s21, 1 - g * g), det);
    p.s11 = s11;
    p.s22 = s22;
  }
  return { ports, z0, data, comments, legacyForwardOnly };
}

export function writeCsv(data: SweepPoint[]): string {
  const hasReverse = data.length > 0 && data.every((p) => p.s12 != null && p.s22 != null);
  const header = "frequency_hz,s11_re,s11_im,s21_re,s21_im,s11_db,s11_phase_deg,vswr,r_ohm,x_ohm,s21_db,s21_phase_deg";
  const rows = [header + (hasReverse ? ",s12_re,s12_im,s22_re,s22_im,s12_db,s12_phase_deg,s22_db,s22_phase_deg" : "")];
  for (const p of data) {
    const z = impedance(p.s11, "s11");
    const row = [
      Math.round(p.f), p.s11[0], p.s11[1], p.s21[0], p.s21[1],
      formatValue("logmag", p.s11, p.f, "s11").toFixed(4), formatValue("phase", p.s11, p.f, "s11").toFixed(3),
      swr(p.s11).toFixed(4), z[0].toFixed(4), z[1].toFixed(4),
      formatValue("logmag", p.s21, p.f, "s21").toFixed(4), formatValue("phase", p.s21, p.f, "s21").toFixed(3),
    ];
    if (hasReverse) {
      const s12 = channelValue(p, "s12"), s22 = channelValue(p, "s22");
      row.push(...s12, ...s22, formatValue("logmag", s12, p.f, "s12").toFixed(4), formatValue("phase", s12, p.f, "s12").toFixed(3),
        formatValue("logmag", s22, p.f, "s22").toFixed(4), formatValue("phase", s22, p.f, "s22").toFixed(3));
    }
    rows.push(row.join(","));
  }
  return rows.join("\n") + "\n";
}
