import { useEffect, useRef, useState } from "react";
import { useStore, log, set } from "./store";
import { Toolbar } from "./components/Toolbar";
import { StimulusPanel } from "./components/StimulusPanel";
import { CalibrationPanel } from "./components/CalibrationPanel";
import { DisplayPanel } from "./components/DisplayPanel";
import { MarkersPanel } from "./components/MarkersPanel";
import { MeasurePanel, AnalysisBox } from "./components/MeasurePanel";
import { DevicePanel } from "./components/DevicePanel";
import { FilesPanel } from "./components/FilesPanel";
import { RectChart } from "./components/RectChart";
import { SmithChart } from "./components/SmithChart";
import { OverlayChart } from "./components/OverlayChart";
import { MarkerTable } from "./components/MarkerTable";
import { LogPanel } from "./components/LogPanel";
import { FirmwareUpdater } from "./components/FirmwareUpdater";
import { DfuUpdater } from "./components/DfuUpdater";
import { AboutDialog } from "./components/AboutDialog";
import { ECalPanel } from "./components/ECalPanel";
import { useT, tr, LANGS } from "./i18n";
import { disconnectNow, hasWebSerial, hasWebUsb, reconnectKnown, restoreActiveCal, updateMarkers } from "./controller";

const TABS = [
  ["stimulus", "Stimulus", StimulusPanel],
  ["cal", "Calibrate", CalibrationPanel],
  ["display", "Display", DisplayPanel],
  ["markers", "Markers", MarkersPanel],
  ["measure", "Measure", MeasurePanel],
  ["device", "Device", DevicePanel],
  ["files", "Files", FilesPanel],
] as const;

let booted = false;

export default function App() {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("stimulus");
  const [drawer, setDrawer] = useState(false); // settings drawer on narrow screens
  const [expandedReadout, setExpandedReadout] = useState<"markers" | "analysis" | null>(null);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const charts = useStore((s) => s.charts);
  const maximizedChart = useStore((s) => s.maximizedChart);
  const chartLayout = useStore((s) => s.chartLayout);
  const showLog = useStore((s) => s.showLog);
  const markers = useStore((s) => s.markers);
  const lang = useStore((s) => s.lang);
  const t = useT();
  const Panel = TABS.find((x) => x[0] === tab)![2];
  const openCharts = charts.map((c, i) => ({ kind: c.kind, i })).filter((c) => c.kind !== "off");
  // One chart can be temporarily expanded to fill the whole chart area.
  const maximized = maximizedChart != null && openCharts.some((c) => c.i === maximizedChart);
  const shown = maximized ? openCharts.filter((c) => c.i === maximizedChart) : openCharts;
  const layout = maximized || chartLayout === "one" ? " one" : ` lay-${chartLayout}`;
  const openTab = (id: (typeof TABS)[number][0]) => {
    setTab(id);
    if (window.matchMedia("(max-width: 800px)").matches) setDrawer(true);
  };

  useEffect(() => {
    if (booted) return;
    booted = true;
    restoreActiveCal();
    if (hasWebSerial() || hasWebUsb()) void reconnectKnown();
    else log(tr("Web Serial and WebUSB aren't available in this browser. The simulator still works."), "error");
    // The awaited handover never completes during unload, so queue the hand-back bytes directly.
    window.addEventListener("beforeunload", disconnectNow);
    return () => window.removeEventListener("beforeunload", disconnectNow);
  }, []);

  useEffect(() => {
    // A persisted language that no longer exists (e.g. a removed RTL one) falls back to English.
    if (!LANGS.some(([code]) => code === lang)) { set({ lang: "en" }); return; }
    document.documentElement.lang = lang;
  }, [lang]);

  // Tracking markers update immediately when their mode/trace changes — not on every tracked point
  // (the sweep loop already refreshes them in recompute()).
  const markerModes = markers.map((m) => `${m.enabled ? 1 : 0}:${m.trace}:${m.tracking ?? "-"}`).join("|");
  useEffect(() => { updateMarkers(); }, [markerModes]);

  return (
    <div className="app">
      <Toolbar onMenu={() => setDrawer((d) => !d)} menuOpen={drawer} onCalibrate={() => openTab("cal")} />
      <div className="body"
        onTouchStart={(e) => { const p = e.touches[0]; if (p && window.matchMedia("(max-width: 800px)").matches) touchStart.current = { x: p.clientX, y: p.clientY }; }}
        onTouchEnd={(e) => {
          const start = touchStart.current; touchStart.current = null;
          const p = e.changedTouches[0];
          if (!start || !p || !window.matchMedia("(max-width: 800px)").matches) return;
          const dx = p.clientX - start.x, dy = p.clientY - start.y;
          if (Math.abs(dx) < 65 || Math.abs(dy) > Math.abs(dx) * 0.8) return;
          if (!drawer && start.x < 24 && dx > 0) setDrawer(true);
          else if (drawer && dx < -65) setDrawer(false);
        }}>
        {drawer && <div className="backdrop" onClick={() => setDrawer(false)} aria-hidden="true" />}
        <aside className={"side" + (drawer ? " open" : "")} aria-label={t("Settings")}>
          <nav className="tabs" role="tablist">
            {TABS.map(([id, label]) => (
              <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? "active" : ""} onClick={() => { setTab(id); if (window.matchMedia("(max-width: 800px)").matches) setDrawer(false); }}>{t(label)}</button>
            ))}
            <button className="mobile-only drawer-close" onClick={() => setDrawer(false)} aria-label={t("Close settings")}>✕</button>
          </nav>
          <div className="panel"><Panel /></div>
        </aside>
        <main className="main">
          <div className={"charts" + layout}>
            {shown.map((c) => {
              const props = { chartIndex: c.i, onMarkers: () => openTab("markers") };
              return c.kind === "rect" ? <RectChart key={c.i} {...props} />
                : c.kind === "both" ? <OverlayChart key={c.i} {...props} />
                : <SmithChart key={c.i} {...props} />;
            })}
          </div>
          <div className={"bottom" + (expandedReadout ? " readout-expanded " + expandedReadout : "")}>
            {!expandedReadout || expandedReadout === "markers" ? <section className="readout-box">
              <MarkerTable />
              <button className="small readout-expand" onClick={() => setExpandedReadout(expandedReadout === "markers" ? null : "markers")} aria-label={t(expandedReadout === "markers" ? "Restore readouts" : "Expand marker readout")} title={t(expandedReadout === "markers" ? "Restore readouts" : "Expand marker readout")}>{expandedReadout === "markers" ? "❐" : "▣"}</button>
            </section> : null}
            {!expandedReadout || expandedReadout === "analysis" ? <section className="readout-box">
              <AnalysisBox />
              <button className="small readout-expand" onClick={() => setExpandedReadout(expandedReadout === "analysis" ? null : "analysis")} aria-label={t(expandedReadout === "analysis" ? "Restore readouts" : "Expand analysis readout")} title={t(expandedReadout === "analysis" ? "Restore readouts" : "Expand analysis readout")}>{expandedReadout === "analysis" ? "❐" : "▣"}</button>
            </section> : null}
          </div>
          {showLog && (
            <div className="bottom" style={{ gridTemplateColumns: "1fr" }}>
              <LogPanel />
            </div>
          )}
        </main>
      </div>
      <FirmwareUpdater />
      <DfuUpdater />
      <AboutDialog />
      <ECalPanel />
    </div>
  );
}
