// WebVNA user manual — English (source language).
window.WEBVNA_HELP = window.WEBVNA_HELP || {};
window.WEBVNA_HELP["en"] = {
  "title": "WebVNA User Manual",
  "subtitle": "LiteVNA, nanoVNA and LibreVNA vector network analyzer in your browser",
  "intro": "WebVNA connects to a LiteVNA, nanoVNA-H/H4 or LibreVNA over USB from Chrome or Edge. This guide covers connecting, sweeping, viewing traces, markers, calibration, files and firmware.",
  "back": "Back to WebVNA",
  "langLabel": "Language",
  "sections": [
    {
      "h": "Getting started",
      "items": [
        "Open the site over HTTPS in Chrome or Edge (desktop) or Chrome on Android. Web Serial and WebUSB need a secure context; localhost also works.",
        "Close NanoVNA-App, NanoVNA-Saver and any other program that uses the device — only one program can hold the port.",
        "Press `Connect` and pick your device in the browser dialog. LiteVNA and nanoVNA use Web Serial (or WebUSB); the LibreVNA uses WebUSB.",
        "No hardware? Choose `Simulator` in the toolbar: `LiteVNA` for a one-port demo or `LibreVNA` for a two-port (12-term) demo."
      ]
    },
    {
      "h": "Sweeping",
      "items": [
        "Set `Start`, `Stop`, `Points` and the sweep mode (Linear, Log or CW) in the Stimulus tab.",
        "`Run` / `Stop` (key R) starts continuous sweeping; `Sweep` (Space) takes a single sweep.",
        "Sweep averaging and IF averaging repeat the measurement; the IF bandwidth trades noise for sweep time (lower = less noise, slower).",
        "Frequency range: LiteVNA up to 9 GHz (6.3 GHz rated; above 6.3 GHz uses harmonics), nanoVNA up to 2 GHz (1.5 GHz rated).",
        "`Segmented sweep` (Sweep): switch it on and define up to 9 bands, each with its own start/stop and points. Gaps between bands are allowed; the chart compresses them away.",
        "A normal sweep above the device's single-pass limit is split into passes and stitched automatically; a nanoVNA may ask for up to 2001 points. The orange hint shows the device's per-pass limit.",
        "`Run continuously after connecting` (Device tab) starts the continuous sweep as soon as a device connects; the setting is kept per device family (LibreVNA on by default)."
      ]
    },
    {
      "h": "Display and charts",
      "items": [
        "The Display tab lists eight traces. Each trace has a channel (S11, S21, and S12/S22 on LibreVNA), a format (LogMag, Phase, SWR, Smith, Polar, TDR, …), a chart and a colour.",
        "Chart layouts: one, left-right, top-bottom, four three-chart layouts and a 2×2 grid. A slot shows rectangular, Smith/polar or both, depending on its traces.",
        "Chart buttons: save PNG, maximise to the chart area, fullscreen. Drag moves the active marker, Shift-drag zooms, double-click auto-scales.",
        "Below the charts the marker table and the analysis results can be expanded with the ▣ button; the expanded box fills the readout area.",
        "When a segmented sweep has gaps, TDR is disabled until the gaps are closed; the chart compresses the gaps and breaks traces across them."
      ]
    },
    {
      "h": "Markers",
      "items": [
        "Drag on a chart to move the active marker; the Marker tab lets you type its frequency, select its trace and switch tracking on.",
        "Tracking finds Min, Max, Left or Right peaks automatically. A Δ marker shows values relative to the active (or reference) marker.",
        "The marker table lists every enabled marker for each visible trace; the row tint and the value colour follow the trace colour."
      ]
    },
    {
      "h": "Calibration",
      "items": [
        "Device calibration: tick `Use device's own calibration` to display the data the instrument itself has calibrated.",
        "App calibration: measure OPEN, SHORT and LOAD at the port, then optionally ISOLATION and THRU, and press `Done (apply)`. While the app calibrates, the device sends raw (uncalibrated) data.",
        "Calibration sets are kept separately per device family (LiteVNA, nanoVNA, LibreVNA); they can be saved to slots, exported and imported as JSON, and are restored on the next connect.",
        "Calibration kit: edit the OPEN/SHORT/LOAD/THRU coefficients, import a LibreVNA `.calkit`, or export the current kit.",
        "Port extension: enter an electrical delay or measure it with an OPEN/SHORT standard.",
        "LibreVNA: SOL on both ports plus THRU solves the full 12-term model and corrects S11, S21, S12 and S22. ECAL (LibreCAL) runs the same model automatically.",
        "The calibration badge in the toolbar shows whether a calibration is active, interpolated or outside its range.",
        "With gaps between segmented bands, calibration capture (standard measurements, port extension and e-cal) is refused; device calibration cannot be used in segmented sweep mode at all."
      ]
    },
    {
      "h": "Files and data",
      "items": [
        "Save `.s1p`, `.s2p` or `.csv` from the Files tab. The `.s2p` file contains S12/S22 when they were measured; the comment line notes whether the data is calibrated.",
        "Open `.s1p`/`.s2p` files as reference traces. The same files can be used as a simulated DUT while the simulator is connected.",
        "Export/import all settings and calibration slots as JSON, and auto-save every sweep to a folder (Chrome/Edge).",
        "Export the current calibration kit as a LibreVNA `.calkit`."
      ]
    },
    {
      "h": "Device tools",
      "items": [
        "The Device tab shows model, firmware, serial, battery, temperature (LibreVNA), IF bandwidth and output power.",
        "LiteVNA / nanoVNA firmware: enter DFU mode and use the firmware updater (STM32 DFU over WebUSB). LibreVNA firmware: choose a `.vnafw` file.",
        "Never disconnect the device while flashing. A protocol mismatch on the LibreVNA opens the firmware updater — update the firmware first.",
        "Enable the comms monitor to see the raw USB traffic.",
        "Firmware update results stay in the dialog (success, `Flash failed`, or close-and-reconnect after an unplug); after flashing, close the window and reconnect the device."
      ]
    },
    {
      "h": "Troubleshooting",
      "items": [
        "`Connect` shows no device: use Chrome or Edge over HTTPS, close other VNA software, check the cable and the driver (WinUSB for LibreVNA).",
        "Web Serial is unavailable: the page is not a secure context, or the browser is Firefox/Safari.",
        "The app calibration seems to have no effect: `Use device's own calibration` may be on, `Apply calibration` may be off, or the sweep may be outside the calibrated range.",
        "Calibration interpolated / out of range warnings: set the sweep to the calibration range with `Cal range → sweep`.",
        "The site installs as a PWA (`Files → Install app`) and keeps working offline."
      ]
    }
  ],
  "footer": "WebVNA — LiteVNA / nanoVNA / LibreVNA in your browser"
};
