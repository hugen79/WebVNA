import { useRef } from "react";
import { useStore, set, log } from "../store";
import { Check, Section, Select, SIInput } from "./inputs";
import { libreVnaInfo, setLibreIfbw, setLibrePower, hasWebUsb } from "../controller";
import { setIfAverage, setPower, setNanoPower, setNanoIfbw, nanoIfbwChoices, setChannelsMode, readVbat, syncClock, screenshot, setSimDut, setSimFile, isSimulator, isNanoVNA, getStats, download, reconnectKnown, hasWebSerial } from "../controller";
import { DUTS } from "../lib/mock";
import { parseTouchstone } from "../lib/touchstone";
import { si } from "../lib/units";
import { useT, tr } from "../i18n";

export function DevicePanel() {
  const s = useStore();
  const t = useT();
  const connected = s.status === "connected";
  const stats = getStats();
  const libre = libreVnaInfo();
  const simFileInput = useRef<HTMLInputElement>(null);

  /** Import an .s1p/.s2p as the simulated DUT. Points are capped so the settings still fit in localStorage. */
  const loadSimFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const parsed = parseTouchstone(await file.text(), file.name);
      const pts = [...parsed.data].sort((a, b) => a.f - b.f);
      const step = Math.max(1, Math.ceil(pts.length / 4000));
      const keep = pts.filter((_, i) => i % step === 0 || i === pts.length - 1);
      const full = !parsed.legacyForwardOnly && keep.every((p) => p.s12 && p.s22);
      await setSimFile({ name: file.name, f: keep.map((p) => p.f), s11: keep.map((p) => p.s11), s21: keep.map((p) => p.s21),
        ...(full ? { s12: keep.map((p) => p.s12!), s22: keep.map((p) => p.s22!) } : {}) });
    } catch (err) {
      log(tr("Import {0}: {1}", file.name, err instanceof Error ? err.message : String(err)), "error");
    }
  };
  // IF bandwidth options exactly as the device's own GUI offers them.
  const ifbw = isNanoVNA() ? nanoIfbwChoices() : [];
  const ifbwValue = ifbw.length ? (ifbw.some((c) => c.hz === s.nanoIfbw) ? s.nanoIfbw : ifbw[0].hz) : s.nanoIfbw;
  return (
    <div>
      <Section title="Device">
        {s.info ? (
          <div className="kv">
            <span>{t("Model")}</span><span>{s.info.model}</span>
            <span>{t("Hardware rev")}</span><span>{s.info.hardware}</span>
            <span>{t("Firmware")}</span><span>{s.info.fwMajor}.{s.info.fwMinor}</span>
            <span>{t("Protocol")}</span><span>{s.info.protocol}</span>
            <span>{t("Max points")}</span><span>{s.info.maxPoints}</span>
            <span>{t("Serial")}</span><span style={{ fontFamily: "monospace", fontSize: 11 }}>{s.serial || "—"}</span>
            {libre ? <><span>{t("Temperature")}</span><span>{libre.temperature != null ? `${libre.temperature} °C` : "—"}</span></>
              : <><span>{t("Battery")}</span><span>{s.vbat != null ? `${s.vbat.toFixed(3)} V` : "—"}</span></>}
            <span>{t("Link")}</span><span>{s.linkKind}</span>
            {stats && <><span>{t("Records")}</span><span>{isNanoVNA() ? String(stats.records) : t("{0} ({1} bad checksum)", stats.records, stats.badChecksum)}</span></>}
            {stats && stats.lastSweepMs > 0 && <><span>{t("Last sweep")}</span><span>{(stats.lastSweepMs / 1000).toFixed(2)} s</span></>}
          </div>
        ) : (
          <>
            <p className="hint">{t("Not connected. Close NanoVNA-App / NanoVNA-Saver first: only one program can open the port.")}</p>
            {(hasWebSerial() || hasWebUsb()) && <button onClick={() => reconnectKnown()}>{t("Reconnect to a known device")}</button>}
          </>
        )}
        <div className="row" style={{ marginTop: 6 }}>
          {libre ? (!isSimulator() && <button onClick={() => set({ bootloader: true, firmwareOpen: true, firmwareLibre: true, firmwareMismatch: false, firmwareOk: null, firmwareDeviceGone: false, firmwareMessage: "" })}>{t("Firmware update")}</button>) : <>
            <button disabled={!connected} onClick={() => readVbat()}>{t("Read battery")}</button>
            <button disabled={!connected} onClick={() => syncClock()}>{t("Set clock")}</button>
            <button disabled={!connected} onClick={() => screenshot()}>{t("Screenshot")}</button>
          </>}
        </div>
        {(!connected || isNanoVNA()) && (
          <div className="row" style={{ marginTop: 6 }}>
            <button onClick={() => set({ dfuOpen: true })}>{t("nanoVNA firmware update (DFU)")}</button>
          </div>
        )}
      </Section>

      <Check checked={s.startContinuous} onChange={(v) => set({ startContinuous: v })}>{t("Run continuously after connecting")}</Check>
      <p className="hint">{t("Start the continuous sweep automatically when the device connects")}</p>

      <Section title="Instrument">
        {libre ? (
          <>
            <div className="row"><label>{t("IF bandwidth")}</label><SIInput value={s.libreIfbw} unit="Hz" ariaLabel="IF bandwidth" onChange={(v) => void setLibreIfbw(v)} /></div>
            <div className="row"><label>{t("Power")} (dBm)</label><SIInput value={s.librePower} ariaLabel="Output power" onChange={(v) => void setLibrePower(v)} /></div>
          </>
        ) : isNanoVNA() ? (
          <>
            <div className="row">
              <label>{t("Power")}</label>
              <Select value={s.power} ariaLabel="Output power" options={[[255, t("Auto")], [0, "0 (−9 dB)"], [1, "1 (−6 dB)"], [2, "2 (−3 dB)"], [3, t("3 (max)")]]} onChange={(v) => setNanoPower(v)} />
            </div>
            {ifbw.length > 0 ? (
              <>
                <div className="row">
                  <label>{t("IF bandwidth")}</label>
                  <Select
                    value={ifbwValue}
                    ariaLabel="IF bandwidth"
                    options={ifbw.map((c) => [c.hz, si(c.hz, "Hz")] as [number, string])}
                    onChange={(v) => setNanoIfbw(v)}
                  />
                </div>
                <p className="hint">{t("Lower IF bandwidth means less noise and slower sweeps. These are the firmware's own IF bandwidth settings.")}</p>
              </>
            ) : (
              <p className="hint">{t("This firmware doesn't report its IF bandwidth range, so it can't be set from here.")}</p>
            )}
          </>
        ) : (
          <>
            <div className="row">
              <label>{t("IF averaging")}</label>
              <Select value={s.ifAverage} ariaLabel="IF averaging" options={[1, 2, 3, 5, 10, 20, 40, 80].map((n) => [n, `${n}×`] as [number, string])} onChange={(v) => setIfAverage(v)} />
            </div>
            <div className="row">
              <label>{t("Power >100 MHz")}</label>
              <Select value={s.powerHf} ariaLabel="High band power" options={[[0, "0 (−9 dB)"], [1, "1 (−6 dB)"], [2, "2 (−3 dB)"], [3, t("3 (max)")]]} onChange={(v) => setPower({ hf: v })} />
            </div>
            <div className="row">
              <label>{t("Power <100 MHz")}</label>
              <Select value={s.powerLf} ariaLabel="Low band power" options={[[0, "0"], [1, t("1 (default)")], [2, "2"], [3, t("3 (max)")]]} onChange={(v) => setPower({ lf: v })} />
            </div>
            <div className="row">
              <label>{t("Channels")}</label>
              <Select value={s.channelsMode} ariaLabel="Channels" options={[[0, "S11 + S21"], [1, t("S11 only")], [2, t("S21 only")]]} onChange={(v) => setChannelsMode(v)} />
            </div>
            <p className="hint">{t("Higher IF averaging narrows the IF bandwidth: lower noise, slower sweeps. Defaults: 1×, power 1 / 3, both channels.")}</p>
          </>
        )}
      </Section>

      {isSimulator() && (
        <Section title="Simulator">
          <div className="row">
            <label>{t("Device under test")}</label>
            <Select value={s.simDut} ariaLabel="Simulated DUT"
              options={DUTS.map((d) => [d, t(d === "file" ? "Imported file" : d)] as [typeof d, string])}
              onChange={(v) => setSimDut(v)} />
          </div>
          <div className="row">
            <button className="small" onClick={() => simFileInput.current?.click()}>{t("Import .s1p / .s2p…")}</button>
            {s.simFile && <span className="hint" style={{ margin: 0 }}>{s.simFile.name}</span>}
            <input ref={simFileInput} type="file" accept=".s1p,.s2p,.txt" style={{ display: "none" }} onChange={(e) => void loadSimFile(e)} />
          </div>
          <p className="hint">{t("antenna: 435 MHz dipole · filter: 145 MHz band-pass (S21) · crystal: 10 MHz series (S21) · cable: 3 m open RG-58 · rlc: series RLC.")}</p>
        </Section>
      )}

      {s.screenshot && (
        <Section title="Screenshot" right={<span className="row" style={{ margin: 0 }}>
          <button className="small" onClick={() => fetch(s.screenshot!.url).then((r) => r.blob()).then((b) => download(`litevna-screen-${Date.now()}.png`, b))}>{t("Save PNG")}</button>
          <button className="small" onClick={() => set({ screenshot: null })}>✕</button>
        </span>}>
          <div className="screenshot"><img src={s.screenshot.url} alt={t("Device screen {0}×{1}", s.screenshot.width, s.screenshot.height)} /></div>
        </Section>
      )}

      <Section title="Diagnostics">
        <Check checked={s.showLog} onChange={(v) => set({ showLog: v })}>{t("Show log")}</Check>
        <Check checked={s.commsMonitor} onChange={(v) => set({ commsMonitor: v })}>{t("Comms monitor (hex log of every transfer)")}</Check>
      </Section>
    </div>
  );
}
