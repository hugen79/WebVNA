import { useEffect, useState } from "react";
import { useStore, set, resetSettings } from "../store";
import { exportData, importTouchstoneFile, chooseAutoSaveDir, exportSettings, importSettings, clearActiveCalibration, clearSavedCalibrations, applyDeviceSettings, restartIfRunning, recompute } from "../controller";
import { canInstall, installApp, onInstallChange } from "../lib/installPrompt";
import { Check, Section, Select, LangSelect } from "./inputs";
import { useT } from "../i18n";

export function FilesPanel() {
  const s = useStore();
  const t = useT();
  const [fmt, setFmt] = useState<"RI" | "MA" | "DB">("RI");
  const [confirmReset, setConfirmReset] = useState(false);
  const [installable, setInstallable] = useState(canInstall());
  useEffect(() => onInstallChange(() => setInstallable(canInstall())), []);
  // The confirmation click stays armed for ten seconds, then the button returns to "Reset all settings".
  useEffect(() => {
    if (!confirmReset) return;
    const id = setTimeout(() => setConfirmReset(false), 10000);
    return () => clearTimeout(id);
  }, [confirmReset]);
  const has = s.data.length > 0;
  return (
    <div>
      <Section title="Export">
        <div className="row">
          <label>{t("Touchstone format")}</label>
          <Select value={fmt} ariaLabel="Touchstone format" options={[["RI", t("Real/Imag")], ["MA", t("Mag/Angle")], ["DB", t("dB/Angle")]] as ["RI" | "MA" | "DB", string][]} onChange={(v) => setFmt(v)} />
        </div>
        <div className="row">
          <button disabled={!has} onClick={() => exportData("s1p", fmt)}>{t("Save .s1p")}</button>
          <button disabled={!has} onClick={() => exportData("s2p", fmt)}>{t("Save .s2p")}</button>
          <button disabled={!has} onClick={() => exportData("csv")}>{t("Save .csv")}</button>
        </div>
        <div className="row">
          <label>{t("File name prefix")}</label>
          <input type="text" value={s.autoSaveName} onChange={(e) => set({ autoSaveName: e.target.value })} aria-label={t("File name prefix")} />
        </div>
        <p className="hint">{t("Exported data is calibrated if a calibration is applied. The LiteVNA measures one direction, so .s2p has S12 = S21 and S22 = 0.")}</p>
      </Section>
      <Section title="Import">
        <label>
          <input type="file" accept=".s1p,.s2p,.S1P,.S2P,.txt" multiple style={{ display: "none" }}
            onChange={(e) => { for (const f of Array.from(e.target.files ?? [])) void importTouchstoneFile(f); e.target.value = ""; }} />
          <span style={{ border: "1px solid var(--line)", borderRadius: 6, padding: "5px 10px", cursor: "pointer", color: "var(--fg)", fontSize: 14, display: "inline-block" }}>{t("Open .s1p / .s2p…")}</span>
        </label>
        <p className="hint">{t("Imported files are shown as reference traces (Display tab). RI, MA and DB formats, any frequency unit and reference impedance.")}</p>
        <p className="hint">💡 {t("To show a Touchstone file as a trace instead of a reference: disconnect the device on the Device tab, connect the Simulator and import the file there (the sweep then matches the file).")}</p>
      </Section>
      <Section title="Auto-save">
        <Check checked={s.autoSave} onChange={async (v) => { if (v && !(await chooseAutoSaveDir())) return; set({ autoSave: v }); }}>{t("Save every sweep as Touchstone")}</Check>
        <p className="hint">{t("Chrome/Edge write into the folder you choose; other browsers download each file.")}</p>
      </Section>
      <Section title="Settings">
        <div className="row">
          <label>{t("Language")}</label>
          <LangSelect />
        </div>
        <div className="row">
          <button onClick={() => exportSettings()}>{t("Export settings")}</button>
          <label>
            <input type="file" accept=".json,application/json" style={{ display: "none" }}
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void importSettings(f); e.target.value = ""; }} />
            <span style={{ border: "1px solid var(--line)", borderRadius: 6, padding: "5px 10px", cursor: "pointer", color: "var(--fg)", fontSize: 14, display: "inline-block" }}>{t("Import settings")}</span>
          </label>
        </div>
        <button className="danger" onClick={() => {
          // The first click resets this device family's settings and its active calibration; a
          // second click within ten seconds also erases its saved calibration slots (irreversible).
          resetSettings();
          clearActiveCalibration();
          recompute();
          restartIfRunning();
          void applyDeviceSettings();
          if (!confirmReset) { setConfirmReset(true); return; }
          setConfirmReset(false);
          clearSavedCalibrations();
        }}>{t(confirmReset ? "Click again to erase saved calibrations too" : "Reset all settings")}</button>
        <p className="hint">{t("Only this device type and the general settings are reset; its active calibration is cleared too.")}</p>
        <p className="hint">{t("Settings and saved calibrations are kept in this browser.")}</p>
      </Section>
      {installable && (
        <Section title="App">
          <button className="primary" onClick={() => void installApp()}>{t("Install app")}</button>
          <p className="hint">{t("Add WebVNA to your home screen or app list.")}</p>
        </Section>
      )}
    </div>
  );
}
