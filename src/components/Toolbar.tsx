import { useStore, set } from "../store";
import { connect, connectSimulator, connectUsb, disconnect, hasWebSerial, hasWebUsb, startContinuous, stop, sweepOnce } from "../controller";
import { calCovers } from "../lib/calibration";
import { useEffect, useState } from "react";
import { useT } from "../i18n";
import { LangSelect } from "./inputs";

export function Toolbar({ onMenu, menuOpen, onCalibrate }: { onMenu: () => void; menuOpen: boolean; onCalibrate: () => void }) {
  const status = useStore((s) => s.status);
  const info = useStore((s) => s.info);
  const linkKind = useStore((s) => s.linkKind);
  const offerUsb = useStore((s) => s.offerUsb);
  const running = useStore((s) => s.running);
  const continuous = useStore((s) => s.continuous);
  const cal = useStore((s) => s.cal);
  const calInterp = useStore((s) => s.calInterp);
  const calEnabled = useStore((s) => s.calEnabled);
  const deviceCal = useStore((s) => s.deviceCal);
  const vbat = useStore((s) => s.vbat);
  const start = useStore((s) => s.start), stopHz = useStore((s) => s.stop);
  const t = useT();
  const connected = status === "connected";
  const [theme, setTheme] = useState<string>(() => { try { return localStorage.getItem("webvna.theme") || "auto"; } catch { return "auto"; } });
  useEffect(() => {
    if (theme === "auto") document.documentElement.removeAttribute("data-theme");
    else document.documentElement.setAttribute("data-theme", theme);
    try { localStorage.setItem("webvna.theme", theme); } catch { /* ignore */ }
  }, [theme]);

  // Keyboard: Space = single sweep, R = run/stop.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("input, select, textarea")) return;
      if (e.key === " " && connected) { e.preventDefault(); void sweepOnce(); }
      if ((e.key === "r" || e.key === "R") && connected) { if (continuous) stop(); else void startContinuous(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [connected, continuous]);

  const badge = (cls: string, label: string, title: string) =>
    <button className={`badge ${cls}`} onClick={onCalibrate} title={title}>{label}</button>;
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.();
  };
  let calBadge = badge("warn", t("Not calibrated"), t("Calibrate"));
  if (deviceCal) calBadge = badge("info", t("Device cal"), t("The device's own calibration is used; its points cannot be checked against this sweep."));
  else if (cal && calEnabled) {
    if (!calCovers(cal, start, stopHz)) {
      calBadge = badge("warn", t("Cal (out of range)"), t("The sweep extends outside the calibrated range; edge terms are extrapolated."));
    } else if (calInterp) {
      calBadge = badge("info", t("Interpolated cal"), t("The sweep points differ from the calibration, so the error terms are interpolated."));
    } else {
      calBadge = badge("ok", t("Calibrated"), cal.name ? `${t("Calibrate")} — ${cal.name}` : t("Calibrate"));
    }
  } else if (cal) calBadge = badge("warn", t("Cal off"), t("Calibrate"));

  return (
    <div className="toolbar">
      <button className="mobile-only menu-btn" onClick={onMenu} aria-label={t("Settings")} aria-expanded={menuOpen}>☰</button>
      <button className="brand" onClick={() => set({ aboutOpen: true })} title={t("About WebVNA")}>WebVNA</button>
      {!connected ? (
        <>
          <button
            className="primary"
            disabled={status === "connecting" || (!hasWebSerial() && !hasWebUsb())}
            onClick={() => connect()}
            title={(!hasWebSerial() && !hasWebUsb()) ? t("Web Serial needs Chrome or Edge") : ""}
          >{t("Connect")}</button>
          {offerUsb && <button disabled={status === "connecting"} onClick={() => connectUsb()}>{t("Try WebUSB")}</button>}
          <select aria-label={t("Simulator")} value="" disabled={status === "connecting"} onChange={(e) => {
            if (e.target.value) void connectSimulator(e.target.value === "two-port" ? "two-port" : "forward");
          }}>
            <option value="">{t("Simulator")}</option>
            <option value="forward">LiteVNA</option>
            <option value="two-port">LibreVNA</option>
          </select>
        </>
      ) : (
        <>
          <button onClick={() => disconnect()}>{t("Disconnect")}</button>
          <button disabled={running} onClick={() => sweepOnce()} title={t("Single sweep (Space)")}>{t("Sweep")}</button>
          {continuous
            ? <button className="on" onClick={() => stop()} title={t("Stop (R)")}>{t("Stop{0}", "")}</button>
            : <button className="primary" disabled={running} onClick={() => startContinuous()} title={t("Run continuously (R)")}>{t("Run")}</button>}
        </>
      )}
      {connected && info && <span className="hint device-info">{info.model} · {t("fw {0}.{1}", info.fwMajor, info.fwMinor)} · {linkKind}{vbat != null ? ` · ${vbat.toFixed(2)} V` : ""}</span>}
      {status === "connecting" && <span className="hint">{t("Connecting…")}</span>}
      <span className="spacer" />
      {calBadge}
      <select className="theme-select" aria-label={t("Theme")} value={theme} onChange={(e) => setTheme(e.target.value)}>
        <option value="auto">{t("Auto theme")}</option>
        <option value="light">{t("Light")}</option>
        <option value="dark">{t("Dark")}</option>
      </select>
      <LangSelect className="theme-select" />
      <button className="small" onClick={toggleFullscreen} title={t("Fullscreen")} aria-label={t("Fullscreen")}>⛶</button>
    </div>
  );
}
