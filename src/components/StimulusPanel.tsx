import { useStore, set } from "../store";
import { FreqInput, Num, Section, Select, Field, Check } from "./inputs";
import { restartIfRunning, setSegmentedSweep } from "../controller";
import { MIN_HZ } from "../lib/protocol";
import { fmtHz } from "../lib/units";
import { SweepPlanError, planErrorText } from "../lib/sweepPlan";
import { maxPointsPerPass, normalPointLimit, segmentPlan, defaultSegment } from "../store";
import { useT } from "../i18n";

const BANDS: [string, number, number, boolean?][] = [
  ["160 m", 1.8e6, 2.0e6], ["80 m", 3.5e6, 4.0e6], ["60 m", 5.3e6, 5.4e6], ["40 m", 7.0e6, 7.3e6], ["30 m", 10.1e6, 10.15e6],
  ["20 m", 14.0e6, 14.35e6], ["17 m", 18.068e6, 18.168e6], ["15 m", 21.0e6, 21.45e6], ["12 m", 24.89e6, 24.99e6], ["10 m", 28.0e6, 29.7e6],
  ["6 m", 50e6, 54e6], ["4 m", 70e6, 70.5e6], ["2 m", 144e6, 148e6], ["1.25 m", 222e6, 225e6], ["70 cm", 420e6, 450e6],
  ["LoRa / ISM 433", 433.05e6, 434.79e6], ["ISM 868", 863e6, 870e6], ["ISM 915", 902e6, 928e6], ["23 cm", 1240e6, 1300e6],
  ["GPS L1", 1565e6, 1585e6], ["13 cm / Wi-Fi 2.4", 2300e6, 2500e6], ["9 cm", 3300e6, 3500e6], ["Wi-Fi 5", 5150e6, 5850e6],
  ["HF 1–30 MHz", 1e6, 30e6], ["Full range", 50e3, 6.3e9, true],
];

const POINTS = [11, 51, 101, 201, 401, 801, 1001, 1601, 2001, 4001, 10001, 20001, 65535];

/** Clamp and round an entered frequency to the device's supported integer-Hz range. */
function normalizeHz(value: number, maxHz: number, minHz = MIN_HZ): number {
  return Math.round(Math.max(minHz, Math.min(value, maxHz)));
}

export function StimulusPanel() {
  const s = useStore();
  const t = useT();
  const minHz = s.info?.minHz ?? MIN_HZ;
  const maxHz = s.info?.maxHz ?? 6.3e9;
  // Rated sweep width: the "Full range" preset stops here even when hand entry goes further
  // (LiteVNA harmonics above 6.3 GHz, a nanoVNA that tolerates 2 GHz).
  const sweepMaxHz = s.info?.sweepMaxHz ?? 6.3e9;
  // The device's single-pass limit (custom bands and auto-splice) and the normal-sweep point
  // limit (a nanoVNA may ask for more and gets contiguous passes spliced automatically).
  const perPass = maxPointsPerPass(s);
  const maxPts = normalPointLimit(s);
  const apply = (patch: Partial<typeof s>) => { set(patch); restartIfRunning(); };
  const center = (s.start + s.stop) / 2, span = s.stop - s.start;
  const setRange = (a: number, b: number) => {
    a = normalizeHz(a, maxHz, minHz); b = normalizeHz(b, maxHz, minHz);
    if (b < a) [a, b] = [b, a];
    apply({ start: Math.round(a), stop: Math.round(b) });
  };
  const step = s.points > 1 ? span / (s.points - 1) : 0;

  let planError: string | null = null;
  let planTotal = 0, planCount = 0;
  if (s.segmentedSweep) {
    try {
      const plan = segmentPlan(s);
      planTotal = plan.totalPoints;
      planCount = plan.segments.length;
    } catch (e) {
      if (e instanceof SweepPlanError) planError = planErrorText(t, e);
      else throw e;
    }
  }
  const updateSegment = (i: number, patch: Partial<typeof s.segments[number]>) => {
    apply({ segments: s.segments.map((seg, k) => (k === i ? { ...seg, ...patch } : seg)) });
  };

  return (
    <div>
      <div className="row" style={{ marginBottom: 4 }}>
        <Check checked={s.segmentedSweep} onChange={setSegmentedSweep}>{t("Segmented sweep")}</Check>
      </div>
      <p className="hint">{t("Define up to 9 sweep segments, each with its own start/stop and points")}</p>
      {s.segmentedSweep && <Section title="Sweep">
          {s.segments.map((seg, i) => (
            <div key={i} className="grid2" style={{ alignItems: "end", marginBottom: 4 }}>
              <Field label={`${i + 1} ${t("Start")}`}>
                <FreqInput value={seg.start} min={minHz} max={maxHz} onChange={(v) => updateSegment(i, { start: normalizeHz(v, maxHz, minHz) })} ariaLabel="Start frequency" />
              </Field>
              <Field label={t("Stop")}>
                <FreqInput value={seg.stop} min={minHz} max={maxHz} onChange={(v) => updateSegment(i, { stop: normalizeHz(v, maxHz, minHz) })} ariaLabel="Stop frequency" />
              </Field>
              <Field label={t("Points")}>
                <Num value={seg.points} min={2} max={perPass} onChange={(v) => updateSegment(i, { points: Math.round(v) })} ariaLabel="Points" />
              </Field>
              <div className="row" style={{ marginTop: 18 }}>
                <button className="small danger" disabled={s.segments.length <= 1} onClick={() => apply({ segments: s.segments.filter((_, k) => k !== i) })} title={t("Remove this segment")} aria-label={t("Remove this segment")}>×</button>
              </div>
            </div>
          ))}
          <div className="row" style={{ marginTop: 4 }}>
            <button className="small" disabled={s.segments.length >= 9} onClick={() => apply({ segments: [...s.segments, defaultSegment(s)] })}>{t("Add segment")}</button>
          </div>
          <p className="hint">{t("Up to 9 segments; each new segment defaults to 101 points.")}</p>
          {planError
            ? <p className="hint warn-text">{planError}</p>
            : <p className="hint">{t("Total: {0} points in {1} segment(s).", planTotal, planCount)}</p>}
      </Section>}

      {s.segmentedSweep ? null : (
        <>
          <Section title="Frequency">
            <div className="grid2">
              <Field label="Start"><FreqInput value={s.start} min={minHz} max={maxHz} onChange={(v) => setRange(v, Math.max(v, s.stop))} ariaLabel="Start frequency" /></Field>
              <Field label="Stop"><FreqInput value={s.stop} min={minHz} max={maxHz} onChange={(v) => setRange(Math.min(v, s.start), v)} ariaLabel="Stop frequency" /></Field>
              <Field label="Center"><FreqInput value={center} min={minHz} max={maxHz} onChange={(v) => setRange(v - span / 2, v + span / 2)} ariaLabel="Center frequency" /></Field>
              <Field label="Span"><FreqInput value={span} min={0} max={maxHz - minHz} onChange={(v) => setRange(center - v / 2, center + v / 2)} ariaLabel="Span" /></Field>
            </div>
            <p className="hint">{t("Type values like 435M, 1.2G or 500k. Step {0}. Range {1} – {2}.", fmtHz(step), fmtHz(minHz), fmtHz(maxHz))}</p>
            <div className="row">
              <button className="small" onClick={() => setRange(center - span, center + span)}>{t("Span ×2")}</button>
              <button className="small" onClick={() => setRange(center - span / 4, center + span / 4)}>{t("Span /2")}</button>
              <button className="small" onClick={() => setRange(s.start - span / 4, s.stop - span / 4)}>◀</button>
              <button className="small" onClick={() => setRange(s.start + span / 4, s.stop + span / 4)}>▶</button>
            </div>
          </Section>
          <Section title="Sweep">
            <div className="grid2">
              <Field label="Points">
                <Select value={POINTS.includes(s.points) ? s.points : -1} ariaLabel="Points"
                  options={[...POINTS.filter((p) => p <= maxPts).map((p) => [p, String(p)] as [number, string]), [-1, t("Custom…")]]}
                  onChange={(v) => { if (v > 0) apply({ points: v }); }} />
              </Field>
              <Field label="Custom points"><Num value={s.points} min={2} max={maxPts} onChange={(v) => apply({ points: Math.round(v) })} ariaLabel="Custom points" /></Field>
              <Field label="Mode">
                <Select value={s.sweepMode} ariaLabel="Sweep mode" options={[["linear", t("Linear")], ["log", t("Logarithmic")], ["cw", t("CW (zero span)")]]}
                  onChange={(v) => apply({ sweepMode: v })} />
              </Field>
            </div>
            {s.sweepMode === "cw" && (
              <div className="row"><label>{t("CW frequency")}</label><FreqInput value={s.cwFreq} min={minHz} max={maxHz} onChange={(v) => apply({ cwFreq: normalizeHz(v, maxHz, minHz) })} ariaLabel="CW frequency" /></div>
            )}
            {s.sweepMode === "log" && <p className="hint">{t("The device sweeps linearly; log sweeps are made from short linear segments and take longer.")}</p>}
            {s.points > perPass
              ? <p className="hint warn-text">{t("Spliced sweep: the device's single-pass limit is {0} points; multiple passes are stitched automatically.", perPass)}</p>
              : s.points > 1024 && <p className="hint">{t("More than 1024 points are swept in 1024-point segments.")}</p>}
          </Section>
          <Section title="Band presets">
            <div className="grid3">
              {BANDS.filter(([, a]) => a < maxHz).map(([name, a, b, exact]) => {
                // Rated end (what "Full range" reaches) versus the entry limit.
                const limit = exact ? sweepMaxHz : maxHz;
                const m = exact ? 0 : (b - a) * 0.1;
                return (
                  <button key={name} className="small" onClick={() => {
                    // Bands get a 10% margin so the sweep shows a little context around them. "Full range"
                    // is exact, so it ends at the rated sweep width instead of overshooting it.
                    setRange(a - m, Math.min(b + m, limit));
                  }} title={`${fmtHz(a)} – ${fmtHz(Math.min(b, limit))}`}>{t(name)}</button>
                );
              })}
            </div>
          </Section>
        </>
      )}
      <Section title="Sweep averaging">
        <div className="row">
          <Select value={s.swAverage} ariaLabel="Software averaging" options={[1, 2, 4, 8, 16, 32].map((n) => [n, n === 1 ? t("Off") : t("{0} sweeps", n)] as [number, string])}
            onChange={(v) => apply({ swAverage: v })} />
        </div>
      </Section>
    </div>
  );
}
