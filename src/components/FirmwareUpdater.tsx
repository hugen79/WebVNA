import { useEffect, useRef, useState } from "react";
import { set, useStore } from "../store";
import { flashFirmware, disconnect, libreVnaInfo } from "../controller";
import { useT } from "../i18n";

/** Full-screen firmware updater shown when a LiteVNA is in bootloader (DFU) mode. */
export function FirmwareUpdater() {
  const t = useT();
  const bootloader = useStore((s) => s.bootloader);
  const flashing = useStore((s) => s.flashing);
  const progress = useStore((s) => s.flashProgress);
  const info = useStore((s) => s.info);
  const [file, setFile] = useState<File | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const libre = libreVnaInfo();
  const closable = !!libre && !libre.protocolMismatch;

  // Don't offer the previous file again when the dialog is reopened for another device.
  const [wasBootloader, setWasBootloader] = useState(bootloader);
  if (wasBootloader !== bootloader) {
    setWasBootloader(bootloader);
    if (!bootloader) setFile(null);
  }

  // Escape closes the dialog when it is safe to do so; never mid-flash.
  useEffect(() => {
    if (!bootloader || !closable) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !flashing) set({ bootloader: false }); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [bootloader, closable, flashing]);

  if (!bootloader) return null;

  return (
    <div className="firmware-overlay" role="dialog" aria-modal="true" aria-label={t("Firmware update")}>
      <div className="card firmware-card">
        <h3>⚡ {t("Firmware update")}</h3>
        {info && <p className="hint">{info.model}</p>}
        <p className="hint">{libre ? t("Choose a LibreVNA .vnafw firmware file.") : t("The device is in bootloader (DFU) mode. Select a firmware file to flash.")}</p>
        <p className="hint err-text">{t("Do not disconnect the device while flashing.")}</p>

        <div className="row">
          <input
            ref={inputRef}
            type="file"
            accept={libre ? ".vnafw" : ".bin"}
            style={{ display: "none" }}
            onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = ""; }}
          />
          <button disabled={flashing} onClick={() => inputRef.current?.click()}>
            {file ? file.name : t("Choose firmware file")}
          </button>
          <button className="primary" disabled={flashing || !file} onClick={() => file && flashFirmware(file)}>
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
          {closable && <button disabled={flashing} onClick={() => set({ bootloader: false })}>{t("Close")}</button>}
          <button disabled={flashing} onClick={() => disconnect()}>{t("Disconnect")}</button>
        </div>
      </div>
    </div>
  );
}
