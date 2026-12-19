import { useRef, useState } from "react";
import { useStore, log, set } from "../store";
import { connectDfu, disconnectDfu, parseFirmware, flashDfu, type DfuSession, type FirmwareImage } from "../lib/dfu";
import { useT } from "../i18n";

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Full-screen firmware updater for the nanoVNA-H / H4 (STM32 DFU over WebUSB). */
export function DfuUpdater() {
  const t = useT();
  const open = useStore((s) => s.dfuOpen);
  const [session, setSession] = useState<DfuSession | null>(null);
  const [image, setImage] = useState<FirmwareImage | null>(null);
  const [busy, setBusy] = useState(false);
  const [flashing, setFlashing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [verify, setVerify] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const fail = (key: string, e: unknown) => {
    const msg = t(key, errMsg(e));
    setError(msg);
    log(msg, "error");
  };

  const connect = async () => {
    setBusy(true);
    setError(null);
    try {
      setSession(await connectDfu());
      log(t("Connected to DFU device."));
    } catch (e) {
      fail("DFU connect failed: {0}", e);
    } finally {
      setBusy(false);
    }
  };

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setError(null);
    try {
      setImage(await parseFirmware(f));
    } catch (e) {
      fail("Firmware file error: {0}", e);
    }
  };

  const flash = async () => {
    if (!session || !image) return;
    setFlashing(true);
    setProgress(0);
    setError(null);
    setDone(false);
    try {
      log(t("Flashing {0} ({1} bytes)…", image.fileName, image.totalBytes));
      await flashDfu(session, image, { erase: true, verify, reset: true }, (done, total) => setProgress(total ? done / total : 0));
      setProgress(1);
      setDone(true);
      log(t("Firmware flashed. The device is restarting…"));
    } catch (e) {
      fail("Flash failed: {0}", e);
    } finally {
      setFlashing(false);
    }
  };

  const close = async () => {
    if (session) await disconnectDfu(session);
    setSession(null);
    setImage(null);
    setError(null);
    setDone(false);
    set({ dfuOpen: false });
  };

  return (
    <div className="firmware-overlay" role="dialog" aria-modal="true" aria-label={t("nanoVNA firmware update (DFU)")}>
      <div className="card firmware-card">
        <h3>⚡ {t("nanoVNA firmware update (DFU)")}</h3>
        <p className="hint">{t("Requires a WinUSB driver. If the device uses the STTub30 driver, replace it with WinUSB (e.g. Zadig) first.")}</p>

        {error && <p className="hint err-text">{error}</p>}

        {!session ? (
          <>
            <p className="hint">{t("The device is in bootloader (DFU) mode. Select a firmware file to flash.")}</p>
            <div className="row">
              <button className="primary" disabled={busy} onClick={connect}>{t("Connect DFU device")}</button>
            </div>
          </>
        ) : (
          <>
            <p className="hint ok-text">{done ? t("Firmware flashed. The device is restarting…") : t("Connected to DFU device.")}</p>
            {!done && (
              <>
                <div className="row">
                  <input
                    ref={inputRef}
                    type="file"
                    accept=".bin,.dfu"
                    style={{ display: "none" }}
                    onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }}
                  />
                  <button disabled={flashing} onClick={() => inputRef.current?.click()}>
                    {image ? image.fileName : t("Choose firmware file")}
                  </button>
                  {image && <button className="small" disabled={flashing} onClick={() => { setImage(null); if (inputRef.current) inputRef.current.value = ""; }} aria-label={t("Clear")}>{t("Clear")}</button>}
                  <button className="primary" disabled={flashing || !image} onClick={flash}>{t("Flash firmware")}</button>
                </div>
                <label className="row" style={{ gap: 6, marginTop: 6 }}>
                  <input type="checkbox" checked={verify} onChange={(e) => setVerify(e.target.checked)} />
                  {t("Verify after flashing")}
                </label>
              </>
            )}
            {(flashing || done) && (
              <div className="firmware-progress">
                <div className="firmware-progress-fill" style={{ width: `${Math.round(progress * 100)}%` }} />
                <span className="firmware-progress-text">{Math.round(progress * 100)}%</span>
              </div>
            )}
            {done && <p className="hint">{t("Close this window and reconnect the device.")}</p>}
          </>
        )}

        <p className="hint err-text">{t("Do not disconnect the device while flashing.")}</p>
        <div className="row" style={{ marginTop: 10 }}>
          <button className={done ? "primary" : ""} disabled={flashing} onClick={close}>{t("Close")}</button>
        </div>
      </div>
    </div>
  );
}
