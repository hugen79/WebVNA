import { useState } from "react";
import { useStore, set, get } from "../store";
import { connectLibreCal, disconnectLibreCal, isLibreCalConnected, libreCalSerial, listLibreCalCoefficients, libreCalCalibrate, startContinuous } from "../controller";
import { useT } from "../i18n";

/** Electronic calibration (LibreCAL) dialog, opened from the calibration panel. */
export function ECalPanel() {
  const t = useT();
  const open = useStore((s) => s.ecalOpen);
  const [connected, setConnected] = useState(isLibreCalConnected());
  const [sets, setSets] = useState<string[]>([]);
  const [setName, setSetName] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ fraction: number; label: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [port1, setPort1] = useState(1);
  const [port2, setPort2] = useState(2);
  const [prevContinuous, setPrevContinuous] = useState(() => get().continuous);

  // Reset the "done" flag and remember the sweep state each time the dialog is opened
  // (React's "adjust state during render" pattern instead of an effect).
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) { setDone(false); setError(null); setPrevContinuous(get().continuous); }
  }

  if (!open) return null;

  const connect = async () => {
    setBusy(true); setError(null);
    try {
      if (await connectLibreCal()) {
        setConnected(true);
        setSets(await listLibreCalCoefficients());
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); }
  };

  const refresh = async () => {
    setError(null);
    try { setSets(await listLibreCalCoefficients()); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };

  const calibrate = async () => {
    if (!setName) return;
    setBusy(true); setError(null); setDone(false); setProgress({ fraction: 0, label: "" });
    try {
      await libreCalCalibrate(setName, (fraction, label) => setProgress({ fraction, label }), { port1, port2 });
      setDone(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setProgress(null); setBusy(false);
    }
  };

  const close = () => {
    set({ ecalOpen: false });
    // After a completed calibration always sweep; otherwise restore the state from when the dialog opened.
    if (done || prevContinuous) void startContinuous();
  };
  const disconnect = async () => { await disconnectLibreCal(); setConnected(false); setSets([]); setSetName(""); };

  return (
    <div className="firmware-overlay" role="dialog" aria-modal="true" aria-label={t("Electronic calibration")}>
      <div className="card firmware-card">
        <h3>🔌 {t("Electronic calibration")}</h3>
        <p className="hint">{t("Connect a LibreCAL and run an automated SOL calibration.")}</p>

        {error && <p className="hint err-text">{error}</p>}

        {!connected ? (
          <div className="row">
            <button className="primary" disabled={busy} onClick={() => void connect()}>{t("Connect LibreCAL")}</button>
          </div>
        ) : (
          <>
            <p className="hint ok-text">{t("Connected: {0}", libreCalSerial())}</p>
            <div className="row">
              <label style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                {t("Port 1")}
                <select value={port1} onChange={(e) => setPort1(Number(e.target.value))} disabled={busy}>
                  {[1, 2, 3, 4].map((p) => <option key={p} value={p}>LibreCAL {p}</option>)}
                </select>
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0, marginLeft: 16 }}>
                {t("Port 2")}
                <select value={port2} onChange={(e) => setPort2(Number(e.target.value))} disabled={busy}>
                  {[1, 2, 3, 4].map((p) => <option key={p} value={p}>LibreCAL {p}</option>)}
                </select>
              </label>
            </div>
            <div className="row">
              <select value={setName} onChange={(e) => setSetName(e.target.value)} style={{ flex: 1 }}>
                <option value="">{t("Select coefficient set…")}</option>
                {sets.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <button className="small" disabled={busy} onClick={() => void refresh()}>{t("Refresh")}</button>
            </div>
            <div className="row" style={{ marginTop: 6 }}>
              <button className="primary" disabled={busy || !setName} onClick={() => void calibrate()}>{t("Calibrate")}</button>
            </div>
            {progress && (
              <div className="firmware-progress">
                <div className="firmware-progress-fill" style={{ width: `${Math.round(progress.fraction * 100)}%` }} />
                <span className="firmware-progress-text">{progress.label || `${Math.round(progress.fraction * 100)}%`}</span>
              </div>
            )}
            {done && <p className="hint ok-text">{t("Calibration complete")}</p>}
          </>
        )}

        <div className="row" style={{ marginTop: 12 }}>
          <button disabled={busy} onClick={close}>{t("Close")}</button>
          {connected && <button className="danger" disabled={busy} onClick={() => void disconnect()}>{t("Disconnect")}</button>}
        </div>
      </div>
    </div>
  );
}
