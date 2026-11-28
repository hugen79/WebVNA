import { useRef, useState } from "react";
import { useStore } from "../store";
import { flashFirmware, disconnect } from "../controller";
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

  if (!bootloader) return null;

  return (
    <div className="firmware-overlay" role="dialog" aria-modal="true" aria-label={t("Firmware update")}>
      <div className="card firmware-card">
        <h3>⚡ {t("Firmware update")}</h3>
        {info && <p className="hint">{info.model}</p>}
        <p className="hint">{t("The device is in bootloader (DFU) mode. Select a firmware file to flash.")}</p>
        <p className="hint err-text">{t("Do not disconnect the device while flashing.")}</p>

        <div className="row">
          <input
            ref={inputRef}
            type="file"
            accept=".bin"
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
          <button disabled={flashing} onClick={() => disconnect()}>{t("Disconnect")}</button>
        </div>
      </div>
    </div>
  );
}
