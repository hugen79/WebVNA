import { useMemo, useState } from "react";
import { useStore, set } from "../store";
import {
  measureStandard, finishCalibration, resetCalibration, clearCalWork, refreshCalTerms, stimulusFromCal, listCalSlots, saveCalSlot,
  loadCalSlot, deleteCalSlot, exportCal, exportKit, importCalFile, setDeviceCal, recompute, measurePortExtension, isTwoPortVNA,
} from "../controller";
import { calCovers, calSummary, IDEAL_KIT, parseLibreVnaCalkit, type CalKit, type Standard } from "../lib/calibration";
import { Check, Num, Section, Field, SIInput } from "./inputs";
import { SPEED_OF_LIGHT, si } from "../lib/units";
import { useT } from "../i18n";

const STD_LABEL: Record<Standard, string> = { open: "OPEN", short: "SHORT", load: "LOAD", isolation: "ISOLATION", thru: "THRU" };
const STD_HINT: Record<Standard, string> = {
  open: "Open standard on port 1",
  short: "Short standard on port 1",
  load: "50 Ω load on port 1",
  isolation: "Loads on both ports (S21 leakage)",
  thru: "Cable/adapter from port 1 to port 2",
};

export function CalibrationPanel() {
  const s = useStore();
  const t = useT();
  const [slotTick, refreshSlots] = useState(0);
  const family = s.activeFamily ?? s.lastFamily;
  // Reading the slot list parses the whole calibration store; only redo it when it can have changed.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const slots = useMemo(() => listCalSlots(), [family, slotTick]);
  const [slotName, setSlotName] = useState("");
  const connected = s.status === "connected" && !s.bootloader;
  const full = isTwoPortVNA();
  const work = s.calWork;
  const workMatches = work.freqs && work.freqs.length === s.points && Math.abs(work.freqs[0] - s.start) < 2;

  // Grey while the device calibration is used; otherwise the same colour as the top-bar calibration badge.
  const calTextColor = s.deviceCal || !s.cal
    ? undefined
    : s.calEnabled && calCovers(s.cal, s.start, s.stop)
      ? "var(--ok)"
      : "var(--warn)";

  const kitPatch = (patch: (k: CalKit) => CalKit) => { set({ kit: patch(s.kit) }); setTimeout(refreshCalTerms, 0); };

  const [kitChoice, setKitChoice] = useState<{ name: string; male: CalKit; female: CalKit } | null>(null);
  const [kitError, setKitError] = useState<string | null>(null);
  const [vf, setVf] = useState(0.66);
  const s11Len = (s.correction.s11Delay / 2) * SPEED_OF_LIGHT * vf;
  const chooseKit = (k: CalKit) => { set({ kit: k }); setKitChoice(null); setTimeout(refreshCalTerms, 0); };
  const importKitFile = async (f: File | undefined) => {
    if (!f) return;
    try {
      setKitError(null);
      const parsed = parseLibreVnaCalkit(await f.text());
      if (parsed.male && parsed.female) setKitChoice({ name: parsed.name, male: parsed.male, female: parsed.female });
      else chooseKit(parsed.kit ?? parsed.male!);
    } catch (e) {
      setKitError(e instanceof Error ? e.message : String(e));
    }
  };

  /** ISOLATION and THRU share one full-width row in both the one-port and the two-port flow. */
  const secondaryStd = (std: "isolation" | "thru", captured: boolean) => (
    <button key={std} disabled={!connected || (s.running && !s.continuous)} title={t(STD_HINT[std])} onClick={() => void measureStandard(std)}
      className={captured ? "on" : ""}>
      {captured ? "✓ " : ""}{t(STD_LABEL[std])}
      {std === "isolation" ? <span className="opt">({t("Optional")})</span> : null}
    </button>
  );

  return (
    <div>
      <Section title="Calibrate">
        <p className="hint">{full ? t("Measure OPEN, SHORT and LOAD on each port. Measure THRU as well for a full two-port calibration.") : t("Connect each standard and press its button. The calibration uses the current sweep settings ({0} points). OPEN, SHORT and LOAD give a full one-port (S11) calibration; add THRU (and ISOLATION) for S21.", s.points)}</p>
        {work.freqs && !workMatches && <p className="hint err-text">{t("The sweep settings changed since the first standard was measured; measuring again starts a new set.")}</p>}
        {full ? <>
          {([1, 2] as const).map((port) => <div key={port}>
            <h4>{t(port === 1 ? "Port 1" : "Port 2")}</h4>
            <div className="grid3">{(["open", "short", "load"] as const).map((std) => {
              const captured = work.full?.[port === 1 ? std : `${std}2` as const];
              return <button key={std} disabled={!connected || (s.running && !s.continuous)} onClick={() => void measureStandard(std, port)}
                className={captured ? "on" : ""}>{captured ? "✓ " : ""}{t(STD_LABEL[std])}</button>;
            })}</div>
          </div>)}
          <div className="cal-std-row">
            {secondaryStd("isolation", !!work.full?.isolation)}
            {secondaryStd("thru", !!work.full?.thru)}
          </div>
        </> : <>
          <div className="grid3">
            {(["open", "short", "load"] as const).map((std) => (
              <button key={std} disabled={!connected || (s.running && !s.continuous)} title={t(STD_HINT[std])} onClick={() => void measureStandard(std)}
                className={work.meas[std] ? "on" : ""}>
                {work.meas[std] ? "✓ " : ""}{t(STD_LABEL[std])}
              </button>
            ))}
          </div>
          <div className="cal-std-row">
            {secondaryStd("isolation", !!work.meas.isolation)}
            {secondaryStd("thru", !!work.meas.thru)}
          </div>
        </>}
        <div className="row" style={{ marginTop: 6 }}>
          <button className="primary" disabled={!work.freqs} onClick={() => finishCalibration()}>{t("Done (apply)")}</button>
          <button disabled={!work.freqs} onClick={() => clearCalWork()}>{t("Discard")}</button>
          <button className="danger" disabled={!s.cal} onClick={() => resetCalibration()}>{t("Reset")}</button>
        </div>
        <div className="row" style={{ marginTop: 6 }}>
          <button disabled={!connected || (s.running && !s.continuous)} onClick={() => set({ ecalOpen: true })}>🔌 {t("Electronic calibration")}</button>
        </div>
        {!full && <Check checked={s.enhancedResponse} onChange={(v) => { set({ enhancedResponse: v }); setTimeout(refreshCalTerms, 0); }}>{t("Enhanced response (corrects S21 for port-1 source match)")}</Check>}
      </Section>

      <Section title="Active calibration">
        <p className="hint" style={calTextColor ? { color: calTextColor } : undefined}>{s.cal ? calSummary(s.cal) : t("none")}{s.cal?.enhancedResponse ? ` · ${t("enhanced response")}` : ""}</p>
        {s.cal && !calCovers(s.cal, s.start, s.stop) && <p className="hint err-text">{t("The sweep goes outside the calibrated range: error terms at the edges are held constant.")}</p>}
        {s.cal && s.cal.freqs.length !== s.points && calCovers(s.cal, s.start, s.stop) && <p className="hint">{t("Error terms are interpolated onto the current sweep.")}</p>}
        <div className="row">
          <Check checked={s.calEnabled} onChange={(v) => { set({ calEnabled: v }); recompute(); }}>{t("Apply calibration")}</Check>
          <button className="small" disabled={!s.cal} onClick={() => stimulusFromCal()}>{t("Cal range → sweep")}</button>
        </div>
        {!full && <Check checked={s.deviceCal} onChange={(v) => void setDeviceCal(v)}>{t("Use device's own calibration")}</Check>}
        {s.deviceCal && s.cal && <p className="hint">{t("The device calibration is on, so the app calibration is not applied.")}</p>}
      </Section>

      <Section title="Save / recall">
        <div className="row">
          <input type="text" placeholder={t("Name")} value={slotName} onChange={(e) => setSlotName(e.target.value)} aria-label={t("Calibration name")} style={{ flex: 1 }} />
          <button disabled={!s.cal || !slotName} onClick={() => { saveCalSlot(slotName); refreshSlots((n) => n + 1); }}>{t("Save")}</button>
        </div>
        {slots.map((slot) => (
          <div className="row" key={slot}>
            <span style={{ flex: 1 }}>{slot}</span>
            <button className="small" onClick={() => loadCalSlot(slot)}>{t("Recall")}</button>
            <button className="small danger" onClick={() => { deleteCalSlot(slot); refreshSlots((n) => n + 1); }}>✕</button>
          </div>
        ))}
        <div className="row">
          <button disabled={!s.cal} onClick={() => exportCal()}>{t("Export file")}</button>
          <label className="button-like">
            <input type="file" accept=".json,application/json" style={{ display: "none" }} onChange={(e) => { const f = e.target.files?.[0]; if (f) void importCalFile(f); e.target.value = ""; }} />
            <span style={{ border: "1px solid var(--line)", borderRadius: 6, padding: "5px 10px", cursor: "pointer", color: "var(--fg)", fontSize: 14 }}>{t("Import file")}</span>
          </label>
        </div>
      </Section>

      <Section title="Calibration coefficients" right={
        <span className="row" style={{ margin: 0 }}>
          <button className="small" onClick={() => kitPatch(() => IDEAL_KIT)}>{t("Ideal")}</button>
          <button className="small" onClick={() => exportKit()}>{t("Export coefficients")}</button>
          <label className="button-like">
            <input type="file" accept=".calkit,.json,application/json" style={{ display: "none" }} onChange={(e) => { const f = e.target.files?.[0]; if (f) void importKitFile(f); e.target.value = ""; }} />
            <span style={{ border: "1px solid var(--line)", borderRadius: 6, padding: "2px 7px", cursor: "pointer", color: "var(--fg)", fontSize: 12 }}>{t("Import coefficients")}</span>
          </label>
        </span>}>
        <div className="grid2">
          <Field label="Open C0 (fF)"><Num value={s.kit.open.c0} onChange={(v) => kitPatch((k) => ({ ...k, name: "Custom", open: { ...k.open, c0: v } }))} /></Field>
          <Field label="Open C1 (1e-27 F/Hz)"><Num value={s.kit.open.c1} onChange={(v) => kitPatch((k) => ({ ...k, name: "Custom", open: { ...k.open, c1: v } }))} /></Field>
          <Field label="Open C2 (1e-36 F/Hz²)"><Num value={s.kit.open.c2} onChange={(v) => kitPatch((k) => ({ ...k, name: "Custom", open: { ...k.open, c2: v } }))} /></Field>
          <Field label="Open C3 (1e-45 F/Hz³)"><Num value={s.kit.open.c3} onChange={(v) => kitPatch((k) => ({ ...k, name: "Custom", open: { ...k.open, c3: v } }))} /></Field>
          <Field label="Open delay (ps)"><Num value={s.kit.open.delayPs} onChange={(v) => kitPatch((k) => ({ ...k, name: "Custom", open: { ...k.open, delayPs: v } }))} /></Field>
          <Field label="Open loss (GΩ/s)"><Num value={s.kit.open.loss} step={0.01} onChange={(v) => kitPatch((k) => ({ ...k, name: "Custom", open: { ...k.open, loss: v } }))} /></Field>
          <Field label="Short L0 (pH)"><Num value={s.kit.short.l0} onChange={(v) => kitPatch((k) => ({ ...k, name: "Custom", short: { ...k.short, l0: v } }))} /></Field>
          <Field label="Short L1 (1e-24 H/Hz)"><Num value={s.kit.short.l1} onChange={(v) => kitPatch((k) => ({ ...k, name: "Custom", short: { ...k.short, l1: v } }))} /></Field>
          <Field label="Short L2 (1e-33 H/Hz²)"><Num value={s.kit.short.l2} onChange={(v) => kitPatch((k) => ({ ...k, name: "Custom", short: { ...k.short, l2: v } }))} /></Field>
          <Field label="Short L3 (1e-42 H/Hz³)"><Num value={s.kit.short.l3} onChange={(v) => kitPatch((k) => ({ ...k, name: "Custom", short: { ...k.short, l3: v } }))} /></Field>
          <Field label="Short delay (ps)"><Num value={s.kit.short.delayPs} onChange={(v) => kitPatch((k) => ({ ...k, name: "Custom", short: { ...k.short, delayPs: v } }))} /></Field>
          <Field label="Short loss (GΩ/s)"><Num value={s.kit.short.loss} step={0.01} onChange={(v) => kitPatch((k) => ({ ...k, name: "Custom", short: { ...k.short, loss: v } }))} /></Field>
          <Field label="Load R (Ω)"><Num value={s.kit.load.r} min={0.1} onChange={(v) => kitPatch((k) => ({ ...k, name: "Custom", load: { ...k.load, r: v } }))} /></Field>
          <Field label="Load L (pH)"><Num value={s.kit.load.lPh} onChange={(v) => kitPatch((k) => ({ ...k, name: "Custom", load: { ...k.load, lPh: v } }))} /></Field>
          <Field label="Load C∥ (pF)"><Num value={s.kit.load.cParallel} step={0.01} onChange={(v) => kitPatch((k) => ({ ...k, name: "Custom", load: { ...k.load, cParallel: v } }))} /></Field>
          <Field label="Load delay (ps)"><Num value={s.kit.load.delayPs} onChange={(v) => kitPatch((k) => ({ ...k, name: "Custom", load: { ...k.load, delayPs: v } }))} /></Field>
          <Field label="Load loss (GΩ/s)"><Num value={s.kit.load.loss} step={0.01} onChange={(v) => kitPatch((k) => ({ ...k, name: "Custom", load: { ...k.load, loss: v } }))} /></Field>
          <Field label="Thru delay (ps)"><Num value={s.kit.thru.delayPs} onChange={(v) => kitPatch((k) => ({ ...k, name: "Custom", thru: { ...k.thru, delayPs: v } }))} /></Field>
          <Field label="Thru loss (GΩ/s)"><Num value={s.kit.thru.loss} step={0.01} onChange={(v) => kitPatch((k) => ({ ...k, name: "Custom", thru: { ...k.thru, loss: v } }))} /></Field>
        </div>
        <Check checked={s.kit.load.cFirst} onChange={(v) => kitPatch((k) => ({ ...k, name: "Custom", load: { ...k.load, cFirst: v } }))}>{t("Load C first (C∥ before L)")}</Check>
        <p className="hint">{t("Coefficients: {0}. Changing the coefficients recomputes the active calibration.", t(s.kit.name))}</p>
        {kitError && <p className="hint err-text">{kitError}</p>}
      </Section>

      <Section title="Port extension / electrical delay">
        <h4 style={{ margin: "2px 0 4px", fontSize: 13, color: "var(--fg)" }}>S11</h4>
        <div className="grid2">
          <Field label="S11 delay"><SIInput value={s.correction.s11Delay} unit="s" onChange={(v) => { set({ correction: { ...s.correction, s11Delay: v } }); recompute(); }} ariaLabel="S11 electrical delay" /></Field>
          <Field label="S11 port extension (m)"><Num value={+s11Len.toFixed(4)} step={0.01} onChange={(m) => { set({ correction: { ...s.correction, s11Delay: (2 * m) / (SPEED_OF_LIGHT * vf) } }); recompute(); }} ariaLabel="Port extension length in meters" /></Field>
          <Field label="Velocity factor"><Num value={vf} min={0.1} max={1} step={0.01} onChange={setVf} ariaLabel="Velocity factor" /></Field>
          <Field label="S11 DC loss (dB)"><Num value={s.correction.s11DcLossDb} step={0.01} onChange={(v) => { set({ correction: { ...s.correction, s11DcLossDb: v } }); recompute(); }} ariaLabel="S11 DC loss" /></Field>
          <Field label="S11 loss (dB)"><Num value={s.correction.s11LossDb} step={0.01} onChange={(v) => { set({ correction: { ...s.correction, s11LossDb: v } }); recompute(); }} ariaLabel="S11 loss" /></Field>
          <Field label="S11 loss freq (Hz)"><SIInput value={s.correction.s11LossFreq} unit="Hz" onChange={(v) => { set({ correction: { ...s.correction, s11LossFreq: v } }); recompute(); }} ariaLabel="S11 loss frequency" /></Field>
        </div>
        <p className="hint">{t("S11 delay is the round-trip time ({0} one way).", si(s.correction.s11Delay / 2, "s"))}</p>
        <p className="hint" style={{ marginTop: 8, fontWeight: 600 }}>{t("Auto-determined")}</p>
        <p className="hint">{t("Assumes an ideal open/short.")}</p>
        <div className="row" style={{ marginTop: 6 }}>
          <button disabled={!connected || (s.running && !s.continuous)} onClick={() => void measurePortExtension("open")}>{t("Measure open")}</button>
          <button disabled={!connected || (s.running && !s.continuous)} onClick={() => void measurePortExtension("short")}>{t("Measure short")}</button>
        </div>
        <div className="row" style={{ marginTop: 6 }}>
          <button onClick={() => { set({ correction: { ...s.correction, s11Delay: 0, s11DcLossDb: 0, s11LossDb: 0, s11LossFreq: 0 } }); recompute(); }}>{t("Reset")}</button>
        </div>

        {full && <>
          <h4 style={{ margin: "10px 0 4px", fontSize: 13, color: "var(--fg)" }}>S22</h4>
          <div className="grid2">
            <Field label="S22 delay"><SIInput value={s.correction.s22Delay ?? 0} unit="s" onChange={(v) => { set({ correction: { ...s.correction, s22Delay: v } }); recompute(); }} ariaLabel="S22 electrical delay" /></Field>
            <Field label="S22 port extension (m)"><Num value={+(((s.correction.s22Delay ?? 0) / 2) * SPEED_OF_LIGHT * vf).toFixed(4)} step={0.01} onChange={(m) => { set({ correction: { ...s.correction, s22Delay: (2 * m) / (SPEED_OF_LIGHT * vf) } }); recompute(); }} ariaLabel="S22 port extension length in meters" /></Field>
            <Field label="S22 DC loss (dB)"><Num value={s.correction.s22DcLossDb ?? 0} step={0.01} onChange={(v) => { set({ correction: { ...s.correction, s22DcLossDb: v } }); recompute(); }} ariaLabel="S22 DC loss" /></Field>
            <Field label="S22 loss (dB)"><Num value={s.correction.s22LossDb ?? 0} step={0.01} onChange={(v) => { set({ correction: { ...s.correction, s22LossDb: v } }); recompute(); }} ariaLabel="S22 loss" /></Field>
            <Field label="S22 loss freq (Hz)"><SIInput value={s.correction.s22LossFreq ?? 0} unit="Hz" onChange={(v) => { set({ correction: { ...s.correction, s22LossFreq: v } }); recompute(); }} ariaLabel="S22 loss frequency" /></Field>
          </div>
          <div className="row" style={{ marginTop: 6 }}>
            <button disabled={!connected || (s.running && !s.continuous)} onClick={() => void measurePortExtension("open", 2)}>{t("Measure open")}</button>
            <button disabled={!connected || (s.running && !s.continuous)} onClick={() => void measurePortExtension("short", 2)}>{t("Measure short")}</button>
            <button onClick={() => { set({ correction: { ...s.correction, s22Delay: 0, s22DcLossDb: 0, s22LossDb: 0, s22LossFreq: 0 } }); recompute(); }}>{t("Reset")}</button>
          </div>
        </>}
        <h4 style={{ margin: "10px 0 4px", fontSize: 13, color: "var(--fg)" }}>S21</h4>
        <div className="grid2">
          <Field label="S21 delay"><SIInput value={s.correction.s21Delay} unit="s" onChange={(v) => { set({ correction: { ...s.correction, s21Delay: v } }); recompute(); }} ariaLabel="S21 electrical delay" /></Field>
          <Field label="S21 offset (dB)"><Num value={s.correction.s21OffsetDb} step={0.1} onChange={(v) => { set({ correction: { ...s.correction, s21OffsetDb: v } }); recompute(); }} ariaLabel="S21 offset" /></Field>
        </div>
      </Section>

      {kitChoice && (
        <div className="firmware-overlay" role="dialog" aria-modal="true" aria-label={t("Import which standards?")}>
          <div className="card firmware-card">
            <h3>{t("Import which standards?")}</h3>
            <p className="hint">{kitChoice.name}</p>
            <div className="row" style={{ marginTop: 10 }}>
              <button className="primary" onClick={() => chooseKit(kitChoice.male)}>{t("Male")} — {kitChoice.male.name}</button>
              <button onClick={() => chooseKit(kitChoice.female)}>{t("Female")} — {kitChoice.female.name}</button>
            </div>
            <div className="row" style={{ marginTop: 12 }}>
              <button onClick={() => setKitChoice(null)}>{t("Cancel")}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
