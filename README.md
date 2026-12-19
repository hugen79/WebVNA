# WebVNA

**A vector network analyzer that runs in your browser — for the LiteVNA and the NanoVNA-H/H4, over Web Serial and WebUSB. No install, no drivers.**

### ▶ Live app: **[webvna.nanovna.com](https://webvna.nanovna.com/)**

Open the page in Chrome, Edge or Firefox, plug the analyzer into a USB port, press **Connect** and sweep. No hardware? Press **Simulator** and every screen works against a byte-level device emulator.

> **This is a fork of [vkopitsa/WebVNA](https://github.com/vkopitsa/WebVNA) by [Vladimir Kopitsa](https://github.com/vkopitsa).**
> The device protocol, the simulator, the calibration engine, the chart rendering and most of the UI are his work, and this project would not exist without it. This fork adds device coverage (nanoVNA-H/H4, DFU flashing, LibreCAL), a limit test, an overlay chart, twelve interface languages and release packaging. See [What this fork changes](#what-this-fork-changes) and [Credits and thanks](#credits-and-thanks).

> **How this fork was built.** The changes in this fork were written by **[DeepSeek](https://www.deepseek.com/)**, an AI coding assistant, following the maintainer's instructions; the maintainer builds and tests them on real hardware. The Chinese, Spanish, French, Portuguese, Russian, Japanese, Korean, German, Polish and Dutch interface strings added here were generated **entirely by AI and have not been proof-read** by native speakers — corrections are very welcome.

![WebVNA showing an antenna sweep with SWR and Smith charts](public/og-image.jpg)

*The built-in simulator, sweeping an antenna near 435 MHz.*

## 中文简介

WebVNA 是一个运行在浏览器里的矢量网络分析仪，通过 Web Serial / WebUSB 连接 **LiteVNA** 与 **NanoVNA-H/H4**，无需安装、无需驱动。

**在线使用：<https://webvna.nanovna.com/>**（Chrome / Edge / Firefox，需要 HTTPS；没有硬件可点「模拟器」）

本项目是 [vkopitsa/WebVNA](https://github.com/vkopitsa/WebVNA) 的衍生分支，原作者是 **Vladimir Kopitsa**。协议实现、设备模拟器、校准算法、绘图和大部分界面均来自原项目；本分支在此基础上增加了 nanoVNA-H/H4 支持、DFU 固件升级、LibreCAL 电子校准、极限测试、直角坐标 + 史密斯叠加图表、十二种界面语言与发布打包。

> **说明：** 本分支的全部修改由 AI 编程助手 **DeepSeek** 按维护者要求完成，构建与硬件验证由维护者进行。
> 本分支新增的界面翻译（中文、西班牙语、法语、葡萄牙语、俄语、日语、韩语、德语）**全部由 AI 生成，尚未逐条人工核对**，术语或措辞如有不妥，欢迎提交 issue 或 PR。

**衷心感谢原作者的开源工作。** 详见 [What this fork changes](#what-this-fork-changes) 与 [Credits and thanks](#credits-and-thanks)。

## Why

NanoVNA-App and NanoVNA-Saver are desktop programs. WebVNA does the same job in a browser tab through the [Web Serial API](https://developer.mozilla.org/docs/Web/API/Web_Serial_API). There is nothing to install, it works the same on macOS, Windows, Linux, ChromeOS and Android, and it can be hosted as a static site. The main use is antenna work — S11, VSWR, impedance and bandwidth — with S21, TDR and filter analysis on top.

## What this fork changes

A summary of the differences from upstream. Everything not listed here behaves as upstream.

### Device support

- **nanoVNA-H / H4 over the text protocol.** The firmware is detected on connect (`ch> ` prompt protocol vs the LiteVNA binary registers) and the right driver is used automatically.
- **nanoVNA IF bandwidth.** The current bandwidth is read from the device on connect and the menu is built from the firmware's own divisor table, so the selected value matches the device instead of being forced to a default. Reading, setting and the "records" counter all use the text protocol.
- **DFU firmware flashing** (`src/lib/dfu.ts`, `DfuUpdater.tsx`): STM32 DFU over WebUSB with progress, verification and a reboot handshake, fast status polling (dfu-util's `:fast` behaviour) and an idle wait that never aborts a busy erase/write. Upstream deliberately left firmware update out; it lives behind its own dialog and the sweep driver still refuses the flash registers.
- **Firmware dialog outcomes.** The LiteVNA/LibreVNA updater keeps its result visible after a flash or an unplug (success, failure, or close-and-reconnect), latches the device kind so a rebooting LibreVNA does not turn into the LiteVNA dialog, and has a compact Clear button beside the firmware picker.
- **LibreCAL electronic calibration.** Automated SOL/THRU against a LibreCAL box, including the switching that the LiteVNA UART does not expose. It can be started while a continuous sweep is running; the previous sweep state is restored afterwards.
- **LibreVNA over WebUSB.** A second instrument family: the framed bulk protocol (version 14) is driven directly, giving two-port sweeps (S11/S21/S12/S22), IF bandwidth and output power control, device temperature, and firmware updates from `.vnafw` images.
- **Full 12-term two-port calibration.** OPEN/SHORT/LOAD on both ports plus THROUGH and optional isolation solve the complete error model, so all four S-parameters are corrected; LibreCAL e-cal runs the same model, and the app calibration only ever works on raw device data. The LiteVNA/nanoVNA path keeps the one-port SOL + enhanced response.
- **Per-family settings and calibrations.** LiteVNA, nanoVNA and LibreVNA each keep their own sweep settings, traces, charts, markers and calibration slots.
- **Segmented sweeps and automatic splicing.** Up to nine custom bands with their own start/stop/points are allowed, including real gaps; a normal sweep above the device's single-pass limit is split into contiguous passes and stitched automatically (a nanoVNA may ask for 2001 points on a 401-point-per-pass firmware). The nanoVNA's own `[p:NNN]` limit is parsed, including DipStick builds.
- **Run continuously after connecting** is a per-family setting (LibreVNA on by default). The LibreVNA is configured in standby and triggered once per round instead of draining a free-running stream.
- **Gap-aware calibrated views.** A segmented plan compresses the unswept gaps on the chart axis, breaks traces across gaps and snaps markers to measured samples; TDR, calibration capture and device calibration are refused or disabled across gaps (device calibration is refused in any segmented mode).
- **WebUSB fixes for the desktop build**: the device picker callback signature differs from Web Serial's, and the USB classes have to be requested explicitly.

### Interface

- **Twelve interface languages.** Full Chinese, Spanish, French, Portuguese, Russian, Japanese, Korean, German, Polish, Dutch and Ukrainian translations (the complete string set) next to English. Dictionaries load on demand — Chinese ships with the bundle, every other language is a 10 KB chunk fetched when it is selected. The first run follows the browser's language and falls back to English; an explicit choice in the selector persists (`Auto` returns to browser detection).
- **Multi-language user manual.** A standalone guide at `/help/` in all twelve languages, opened from the help link in the WebVNA logo dialog.
- **Overlay chart.** A per-chart kind that draws the rectangular grid and the Smith/polar grid in *one* chart: the rectangular layer keeps marker dragging, Shift-drag zoom and the scale tools, the Smith circle is inscribed in the same plot area and is pointer-transparent.
- **Chart layouts.** Eight arrangements — single, left-right, top-bottom, four three-chart layouts and a 2×2 grid — plus the overlay kind above; one chart can be maximised, and the marker/analysis readout can be expanded on its own.
- **Limit test** (E5071C style). Upper and/or lower limit lines per trace, with a floating PASS/FAIL result and the failing point count; a single point is a flat line, two or more give a sloped line.
- **Trace/chart assignment.** Only traces that are switched on can be selected for a chart, and the assignments persist across reloads.
- **Calibration and ECAL buttons stay usable during a continuous sweep** — the sweep is paused, the operation runs, and the previous state is restored.
- Smaller fixes: single-line marker rows, bold limit labels, MHz input for frequency fields, the default frequency follows the sweep centre, and the calibration summary colour matches the state badge.

### Reliability and performance

- **Settings persistence reworked.** Changes are written immediately (marker moves are debounced), and loading is isolated per section, so one corrupt entry can no longer wipe the rest of the settings.
- **Performance pass**: trace values memoised per `(data, channel, format)`, a shared frequency axis for the charts, an allocation-free calibration hot path, and throttled marker persistence.

### Packaging

- **Windows desktop build** (`packaging/`): a single-file launcher and an Electron build (`WEBVNA_SMOKE=1` self-check, log in `%APPDATA%\webvna-desktop\startup.log`).
- Version **1.3.0**, shown in the About dialog.

## Features

- **Device:** Web Serial or WebUSB, auto-reconnect, IF averaging, IF bandwidth, output power, channel select, device calibration mode, battery voltage, clock, device screenshot, hex comms monitor, DFU firmware update.
- **Sweeps:** start/stop/centre/span, up to 65,535 points (segmented or auto-spliced), custom segmented bands, log and CW sweeps, sweep averaging, run continuously after connecting, amateur and ISM band presets.
- **Calibration:** SOL, isolation, thru and enhanced response, cal-kit models, LibreCAL electronic calibration, save/recall/import/export, interpolation when the range changes, electrical delay and port extension.
- **Display:** 4 traces in 27 formats (log mag, phase, group delay, SWR, R/X, \|Z\|, Q, L/C, G/B, …), rectangular, Smith and polar charts, the overlay kind, stored traces A–D with data/memory maths, `.sNp` overlays, light and dark themes, a mobile layout.
- **Markers:** 8 markers, peak/valley search and tracking, delta markers, marker → start/stop/centre/span/e-delay.
- **Analysis:** VSWR bandwidth and best match, L/C matching networks, filter (type, insertion loss, bandwidth, Q), cable, crystal and LC resonators, resonances, and a limit test.
- **Time domain:** TDR/DTF with low-pass impulse/step and band-pass modes, Kaiser windows, velocity factor, distance or time axis.
- **Files:** Touchstone `.s1p`/`.s2p` (RI/MA/DB) and CSV export/import, auto-save to a folder, chart PNG.
- **Simulator:** a byte-level LiteVNA emulator with antenna, filter, crystal, cable, RLC and calibration-standard DUTs. Try everything without hardware.
- **Languages:** English, 中文, Español, Français, Português, Русский, 日本語, 한국어, Deutsch, Polski, Українська, Nederlands — every dictionary covers the full string set.
- **PWA:** installable, works offline after the first load.

## Quick start

Open **<https://webvna.nanovna.com/>** in a desktop browser that supports Web Serial — **Chrome, Edge or Firefox** — and plug the analyzer into a USB port. There is nothing to install: the whole application runs in the tab.

1. Close NanoVNA-App / NanoVNA-Saver — only one program can open the serial port.
2. Plug the analyzer in and click **Connect**, then pick the device in the browser's port chooser.
3. Press **Sweep** (once) or **Run** (continuous). No hardware? Click **Simulator**.

**Calibrating:** set the sweep range first. On the **Calibrate** tab, connect OPEN, SHORT and LOAD in turn and press each button. For S21, also measure ISOLATION and THRU. Then press **Done (apply)**. With a LibreCAL, the **ECAL** tab does the same automatically.

The site installs as a PWA and keeps working offline, and a Windows desktop build is attached to the [releases](https://github.com/hugen79/WebVNA/releases). To host your own copy or build from source, see [Building and deploying](#building-and-deploying) and [Development](#development).

## Android (PWA + WebUSB)

WebVNA works on Android phones and tablets in **Chrome**, installable as a PWA. There is no APK on purpose: Android's WebView has no WebUSB, so a wrapper app could only show the simulator. Installing the PWA keeps Chrome's engine, and with it full device access.

**You need:** a recent Android Chrome, a USB-OTG adapter (or a USB-C phone with a USB-C cable) and the analyzer.

1. Open **<https://webvna.nanovna.com/>** in Chrome. HTTPS is required — WebUSB only works in a secure context.
2. Chrome menu **⋮ → Install app** (or **Add to Home screen**). It then opens in its own window and keeps working offline after the first load.
3. Connect the analyzer through the OTG adapter.
4. Tap **Connect** — Chrome shows its USB device chooser the first time (e.g. *LiteVNA*); allow it. The permission is remembered, so later connects are a single tap.
5. Press **Sweep** or **Run** as usual.

**Notes**

- **WebUSB, not Web Serial.** Web Serial does not exist on Android, so the app skips it and goes straight to the USB device chooser.
- The chooser is filtered to the devices the app supports: LiteVNA / NanoVNA V2 (`04b4:0008`), nanoVNA-H/H4 (`0483:5740`), the LibreCAL box and the STM32 DFU bootloader. It never asks for arbitrary USB access.
- **Power.** The analyzer runs from the phone's USB port; some phones limit the current and drop the port mid-sweep. If the device disappears, use an OTG hub with external power.
- **Firmware update** needs the STM32 bootloader visible as a WebUSB device. That works on Android; on Windows the bootloader needs a WinUSB driver first (see [packaging/README.md](packaging/README.md)).
- **iOS / iPadOS** support neither WebUSB nor Web Serial, so the simulator is the only mode there.

## Building and deploying

```bash
npm run build     # static site in dist/
npm run preview   # serve dist/ locally
```

`dist/` uses relative paths, so it works from any sub-path. Web Serial only works in a [secure context](https://developer.mozilla.org/docs/Web/Security/Secure_Contexts), so serve the site over HTTPS or from `localhost`.

### Desktop build

See [`packaging/README.md`](packaging/README.md) for the Windows single-file launcher and the Electron build.

## Development

You need [Node.js](https://nodejs.org/) 20.19+ or 22.12+.

```bash
git clone https://github.com/hugen79/WebVNA.git
cd WebVNA
npm install
npm run dev       # http://localhost:5173 — localhost is a secure context, so Web Serial works there too
```

Checks and tests:

```bash
npm test           # unit tests against the simulator (vitest)
npm run typecheck  # tsc -b
npm run lint       # oxlint
npm run test:hw    # hardware tests on a real device; HW_PORT=… to override the port
```

```
src/lib/           protocol, transports (Web Serial / WebUSB), LiteVNA and nanoVNA drivers, DFU,
                   simulator, calibration, LibreCAL, trace formats, analysis, TDR, Touchstone.
                   No DOM: runs and is tested in Node.
src/store.ts       app state (zustand, persisted to localStorage)
src/controller.ts  device I/O, sweep loop, calibration workflow, import/export
src/display.ts     state → chart series
src/components/    React UI; charts are drawn on canvas
src/i18n.ts        language registry, on-demand dictionary loading and translate()
src/i18n/          one dictionary per language (zh.ts ships with the bundle, the rest are chunks)
packaging/         Windows launcher and Electron build
```

Stack: React 19, TypeScript, Vite, zustand, vitest. No runtime dependencies besides React and zustand.

### Contributing

Issues and pull requests are welcome. A few rules:

- Keep `src/lib` free of DOM and React so it stays testable in Node.
- Each new protocol feature needs a simulator implementation in `src/lib/mock.ts` (or `src/lib/nanovna.ts` for the text protocol) and a test.
- Every visible string goes through `t()` / `tr()`. Add the entry to the language files under `src/i18n/`; the test checks that placeholders match and that the English key set is covered.
- The translations this fork added were generated by AI and have not been proof-read, so native-speaker corrections are especially welcome — a single corrected term is a useful pull request.
- Run `npm test`, `npm run typecheck` and `npm run lint` before opening a PR.

## Safety

- **The sweep code never writes flash.** The LiteVNA protocol exposes the bootloader's flash registers (`0xE0–0xEF`), and `isForbiddenWrite()` in `src/lib/protocol.ts` refuses every one of them. The only exception is register `0xEE`, which asks the device to capture its own display for the screenshot button — it reads the screen, it does not touch flash memory.
- **Firmware goes through the updater only.** The DFU dialog (`src/lib/dfu.ts`) speaks the STM32 bootloader protocol over WebUSB, not the analyzer's register interface, and the normal driver has no route into it.
- **Nothing leaves the browser.** Settings, calibrations and traces are kept in localStorage. There is no account, no telemetry and no server.

## Credits and thanks

**The original project is [vkopitsa/WebVNA](https://github.com/vkopitsa/WebVNA) by [Vladimir Kopitsa](https://github.com/vkopitsa)** (live at [vkopitsa.github.io/WebVNA](https://vkopitsa.github.io/WebVNA/)). This fork builds on it, and the credit for the design, the protocol reverse-engineering, the simulator and the calibration maths belongs to him. Thank you.

Further acknowledgements, also from upstream:

- [NanoVNA-App](https://github.com/OneOfEleven/NanoVNA-App) and [NanoVNA-Saver](https://github.com/NanoVNA-Saver/nanovna-saver), the reference for features and behaviour.
- [NanoVNA2-firmware](https://github.com/nanovna-v2/NanoVNA2-firmware), [NanoVNA-QT](https://github.com/nanovna-v2/NanoVNA-QT) and [liteVNA](https://github.com/openhoangnc/liteVNA), for the USB protocol.
- [NanoVNA-D](https://github.com/DiSlord/NanoVNA-D) by DiSlord, for the nanoVNA-H firmware behaviour (IF bandwidth, commands).

## License

[MIT](LICENSE), the same license as the upstream project. The upstream copyright notice is kept at the top of [LICENSE](LICENSE), with a second line for the modifications in this fork.
