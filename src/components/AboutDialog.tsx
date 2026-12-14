import { useStore, set } from "../store";
import { useT } from "../i18n";

/** "About" dialog opened from the WebVNA brand in the toolbar. */
export function AboutDialog() {
  const t = useT();
  const open = useStore((s) => s.aboutOpen);
  const lang = useStore((s) => s.lang);
  if (!open) return null;
  return (
    <div className="firmware-overlay" role="dialog" aria-modal="true" aria-label={t("About WebVNA")}>
      <div className="card firmware-card">
        <h3>⚡ WebVNA</h3>
        <p className="hint">v{__APP_VERSION__}</p>
        <p className="hint">{t("© 2026 zeenko. All rights reserved.")}</p>
        <div className="row" style={{ gap: 14, marginTop: 10 }}>
          <a href={`./help/index.html?lang=${lang}`} target="_blank" rel="noopener noreferrer" style={{ fontWeight: 600 }}>{t("User manual")}</a>
          <a href="https://webvna.nanovna.com/" target="_blank" rel="noopener noreferrer">webvna.nanovna.com</a>
          <a href="https://github.com/hugen79/WebVNA" target="_blank" rel="noopener noreferrer">github.com/hugen79/WebVNA</a>
          <a href="https://zeenko.tech" target="_blank" rel="noopener noreferrer">zeenko.tech</a>
        </div>
        <div className="row" style={{ gap: 14, marginTop: 6 }}>
          <a href="https://github.com/vkopitsa/WebVNA" target="_blank" rel="noopener noreferrer">{t("Original project")}</a>
        </div>
        <div className="row" style={{ marginTop: 14 }}>
          <button onClick={() => set({ aboutOpen: false })}>{t("Close")}</button>
        </div>
      </div>
    </div>
  );
}
