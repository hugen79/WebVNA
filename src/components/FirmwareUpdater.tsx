import { useEffect, useRef, useState } from "react";
import { set, useStore } from "../store";
import { flashFirmware, disconnect } from "../controller";
import { useT } from "../i18n";

/** Full-screen firmware updater for a LiteVNA in bootloader mode or a LibreVNA. The device
 * kind is latched when the dialog opens: the device may reboot and drop the connection after
 * a flash, and the window must stay open with its result instead of switching device or
 * vanishing. */
export function FirmwareUpdater() {
  const t = useT();
  const open = useStore((s) => s.firmwareOpen);
  const flashing = useStore((s) => s.flashing);
  const progress = useStore((s) => s.flashProgress);
  const info = useStore((s) => s.info);
  const libre = useStore((s) => s.firmwareLibre);
  const mismatch = useStore((s) => s.firmwareMismatch);
  const ok = useStore((s) => s.firmwareOk);
  const gone = useStore((s) => s.firmwareDeviceGone);
  const message = useStore((s) => s.firmwareMessage);
  const [file, setFile] = useState<File | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const closeNeeded = ok === true || gone;
  const closable = ok !== null || gone || (libre && !mismatch);

  // Don't offer the previous file again when the dialog is reopened for another device.
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (!open) setFile(null);
  }

  // Escape closes the dialog when it is safe to do so; never mid-flash.
  useEffect(() => {
    if (!open || !closable) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !flashing) { set({ firmwareOpen: false, bootloader: false }); if (closeNeeded) void disconnect(); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, closable, flashing, closeNeeded]);

  if (!open) return null;

  return (
    <div className="firmware-overlay" role="dialog" aria-modal="true" aria-label={t("Firmware update")}>
      <div className="card firmware-card">
        <h3>⚡ {t("Firmware update")}</h3>
        {info && <p className="hint">{info.model}</p>}
        <p className="hint">{libre ? t("Choose a LibreVNA .vnafw firmware file.") : t("The device is in bootloader (DFU) mode. Select a firmware file to flash.")}</p>
        <p className="hint err-text">{t("Do not disconnect the device while flashing.")}</p>

        {message && (
          <p className={"hint " + (ok === true ? "ok-text" : ok === false || gone ? "err-text" : "")}>{message}</p>
        )}

        <div className="row">
          <input
            ref={inputRef}
            type="file"
            accept={libre ? ".vnafw" : ".bin"}
            style={{ display: "none" }}
            onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = ""; }}
          />
          <button disabled={flashing || closeNeeded} onClick={() => inputRef.current?.click()}>
            {file ? file.name : t("Choose firmware file")}
          </button>
          {file && (
            <button className="small" disabled={flashing || closeNeeded} onClick={() => { setFile(null); if (inputRef.current) inputRef.current.value = ""; }} aria-label={t("Clear")}>{t("Clear")}</button>
          )}
          <button className="primary" disabled={flashing || closeNeeded || !file} onClick={() => file && flashFirmware(file)}>
            {t("Flash firmware")}
          </button>
        </div>

        {flashing && (
          <div className="firmware-progress">
            <div className="firmware-progress-fill" style={{ width: `${Math.round(progress * 100)}%` }} />
            <span className="firmware-progress-text">{Math.round(progress * 100)}%</span>
          </div>
        )}

        <div className="row" style={{ marginTop: 10 }}>
          {closable && <button className={closeNeeded ? "primary" : ""} disabled={flashing} onClick={() => { set({ firmwareOpen: false, bootloader: false }); if (closeNeeded) void disconnect(); }}>{t("Close")}</button>}
          <button disabled={flashing || closeNeeded} onClick={() => disconnect()}>{t("Disconnect")}</button>
        </div>
      </div>
    </div>
  );
}
