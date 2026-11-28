# WebVNA — notes for AI coding agents

Browser vector network analyzer for the **LiteVNA** and the **nanoVNA-H/H4**, over **Web Serial and
WebUSB**. React 19, TypeScript 6, Vite 8, zustand 5. One build serves the static site, the PWA and the
Electron shell in `packaging/`.

- Repo: <https://github.com/hugen79/WebVNA> · Live: <https://webvna.nanovna.com/>
- Upstream: <https://github.com/vkopitsa/WebVNA> (MIT, Vladimir Kopitsa). Keep the attribution: the
  LICENSE notice, the README credit and the release-notes credit all point at it.

## Commands

```bash
npm run dev        # http://localhost:5173 — localhost is a secure context, so Web Serial works
npm run build      # tsc -b && vite build -> dist/ (base './', works from any sub-path)
npm run preview    # serve dist/
npm test           # vitest: lib tests against the simulator + i18n tests
npm run test:hw    # src/lib/hardware.test.ts against a real device (HW_PORT)
npm run typecheck  # tsc -b
npm run lint       # oxlint — keep it at 0 warnings, 0 errors
```

Dev builds expose `window.__webvna = { useStore, controller }` for driving the app from the console.
The Web Serial port chooser is native browser UI and cannot be automated; once the user has granted the
port, `controller.reconnectKnown()` connects without it.

## Layout

```
src/lib/            NO DOM, NO React, NO i18n — runs in Node (vitest)
  protocol.ts       opcodes, registers, checksum, identify(), isForbiddenWrite(), USB ids
  links.ts          LinkBase (byte queue + read(n, timeout)), SerialLink (Web Serial), UsbLink (WebUSB)
  litevna.ts        LiteVNA / NanoVNA V2 driver: init, registers, segmented sweeps, screenshot
  nanovna.ts        nanoVNA-H/H4 text protocol (`ch> ` prompt): sweep, IF bandwidth, records
  dfu.ts, flash.ts  STM32 DFU over WebUSB; LiteVNA firmware image handling
  librecal.ts       LibreCAL electronic calibration over WebUSB
  mock.ts           MockLink simulator with the same byte protocol; DUTs: antenna, filter, crystal,
                    cable, rlc, open/short/load/thru/isolation
  calibration.ts    SOL, response/isolation/thru, enhanced response, interpolation, e-delay, JSON
  formats.ts        27 trace formats, impedance(), swr(), groupDelay(), traceValues()
  analysis.ts       marker search, SWR bandwidth, resonances, filter, L/C match, cable, crystal, LC
  tdr.ts            FFT, Kaiser windows, low-pass impulse/step, band-pass, distance axis
  touchstone.ts     .s1p/.s2p write + parse (any unit/format/Z0), CSV
  units.ts          si(), fmtHz(), parseHz("435M"), parseSI("4.7n"), niceStep()
src/store.ts        zustand State + defaults; PERSIST keys -> localStorage ("webvna.settings.v1")
src/controller.ts   side effects: connect/disconnect, sweep loop, calibration workflow, cal slots,
                    memories, import/export, auto-save, DFU, LibreCAL
src/display.ts      state -> chart Series (rectSeries), autoScale, valueText, zText
src/scale.ts        stepScale()/adjustScale() for the on-chart scale tools and the wheel handler
src/i18n.ts         translate/useT/tr, LANGS, browser-language detection, on-demand loading
src/i18n/*.ts       one dictionary per language; zh ships in the bundle, the rest are chunks
src/components/     Toolbar, *Panel (sidebar tabs), RectChart/SmithChart/OverlayChart (canvas via
                    hooks/useCanvas), ScaleTools, ChartTools, MarkerTable, DfuUpdater, ECalPanel, inputs
packaging/          Windows launcher, Electron build (build-electron.ps1), icons
```

## Conventions

- **Units:** frequencies are Hz internally; complex numbers are `[re, im]` — use `C` from `lib/complex.ts`.
- **TypeScript:** `erasableSyntaxOnly` is on — no enums, no constructor parameter properties.
- **New protocol feature:** needs a simulator or test double plus a test next to it in `src/lib/*.test.ts`.
- **i18n:** every visible string goes through `t()` (components) or `tr()` (non-React). The key is the
  exact English text, with `{0}` placeholders. Add the entry to **every** dictionary in `src/i18n/`;
  `src/i18n.test.ts` checks placeholder parity and that no English key is missing. `lib/` stays
  untranslated. Canvas `useCanvas` deps must include `lang`.
- **Styling:** colours are CSS tokens in `src/index.css`, light/dark via `prefers-color-scheme` and
  `[data-theme]`; below 800 px the sidebar becomes a drawer.
- **Charts:** canvas, 8 vertical by 10 horizontal divisions, per-trace `perDiv`/`ref`/`refPos`. The left
  axis follows the active trace, the right one the second trace. Rect chart: drag moves the active
  marker, Shift-drag zooms the frequency range, double-click auto-scales. The overlay chart stacks a
  pointer-transparent Smith layer over the rectangular one, so markers stay on the rect layer.
- **Device access:** always through the driver's `exclusive()` promise queue. Stimulus changes during a
  continuous sweep go through `restartIfRunning()`, which aborts and restarts the sweep.

## Hardware rules (a real device is often plugged in)

- Close NanoVNA-App / NanoVNA-Saver first — only one program can hold the port.
- Start a session with 8×NOP plus INDICATE (expect `'2'`); end it with `00×8, 20 26 02` so the device
  screen comes back (`controller.disconnect()` and the `beforeunload` handler do this).
- Never write `0xE0–0xEF` except `0xEE` (device screenshot). Never send WRITEFIFO (`0x28`), `20 EF 5E`,
  or `0x26 = 1`. `isForbiddenWrite()` enforces this; keep it that way.
- `0x40`, `0x41`, `0x42`, `0x44` may change; restore the defaults afterwards (avg 1, LF power 1, HF
  power 3, channels 0).
- Firmware is only written by the DFU updater (`src/lib/dfu.ts`), never through the sweep registers.
- Don't assume the DUT: assume an antenna or calibration standards on the ports, not a 50 Ω load. Ask.

## Frequency limits

- `DeviceInfo.maxHz` is the **hand-entry** limit: 9 GHz on a LiteVNA (above 6.3 GHz it sweeps on
  harmonics, which is allowed) and 2 GHz on a nanoVNA (rated to 1.5 GHz, tolerates 2 GHz).
- `DeviceInfo.sweepMaxHz` is the rated width used by the **Full range** preset: 6.3 GHz / 1.5 GHz.

## Before committing

`npm run typecheck`, `npm run lint` (0 warnings) and `npm test` must pass. The README and the release
notes carry an AI-authorship disclosure and the upstream credit — keep both intact.

## Not done

- NanoVNA-Saver `.cal` import and full 2-port Touchstone import (S12/S22).
- SWR on a log axis; per-trace TDR settings (currently global); a multi-window pop-out.
- Android ships as a PWA only — an APK would lose WebUSB, because Android WebView has no WebUSB.
