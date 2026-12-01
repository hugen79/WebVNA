// Device control and data flow: connect, sweep, calibrate, markers, memories, files.
import { LiteVNA, planSegments, AbortError, sleep, type SweepPoint } from "./lib/litevna";
import { NanoVNA, ifbwChoices } from "./lib/nanovna";
import { flashLiteVna } from "./lib/flash";
import { isDfuDevice } from "./lib/dfu";
import { LibreCal, LIBRECAL_VID, LIBRECAL_PID, ecalCoeffName, type LibreCalStandard } from "./lib/librecal";
import { MockLink } from "./lib/mock";
import { SerialLink, UsbLink, type LinkBase } from "./lib/links";
import { DATA_MODE, USB_IDS, USB_FILTERS } from "./lib/protocol";
import { C, type Complex } from "./lib/complex";
import { applyCalibration, calInterpolates, computeErrorTerms, parseCal, serializeCal, serializeLibreVnaCalkit, type CalData, type Standard } from "./lib/calibration";
import { FORMAT_BY_ID, traceValues } from "./lib/formats";
import { nearestIndex, search, portExtensionMeasure } from "./lib/analysis";
import { parseTouchstone, writeCsv, writeTouchstone } from "./lib/touchstone";
import { si } from "./lib/units";
import { get, log, set, TRACE_COLORS, collectSettings, applySettings, type MemorySlot } from "./store";
import { tr } from "./i18n";

let vna: LiteVNA | NanoVNA | null = null;
let link: LinkBase | null = null;
let abort: AbortController | null = null;
let libreCal: LibreCal | null = null;
let libreCalLink: LinkBase | null = null;

export const hasWebSerial = () => typeof navigator !== "undefined" && "serial" in navigator;
export const hasWebUsb = () => typeof navigator !== "undefined" && "usb" in navigator;
/** True on mobile browsers (Android/iOS), where WebUSB is the reliable hardware path. */
const isMobile = () => typeof navigator !== "undefined" && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
export const isSimulator = () => link instanceof MockLink;
export const isNanoVNA = () => vna instanceof NanoVNA;

const hex = (b: Uint8Array, max = 48) =>
  Array.from(b.slice(0, max), (x) => x.toString(16).padStart(2, "0")).join(" ") + (b.length > max ? ` … (${b.length} bytes)` : "");

function errMsg(e: unknown) { return e instanceof Error ? e.message : String(e); }

/** Read whatever bytes have already arrived (up to `max`), without waiting for a fixed count. */
async function readAvailable(l: LinkBase, max: number, timeout = 300): Promise<Uint8Array> {
  const t0 = Date.now();
  while (l.pending === 0) {
    if (Date.now() - t0 > timeout) return new Uint8Array(0);
    await sleep(20);
  }
  return l.read(Math.min(l.pending, max), 1000);
}

/** Probe the link: a "ch>" text prompt → nanoVNA; otherwise the LiteVNA binary protocol. */
async function detectDriver(l: LinkBase): Promise<"nanovna" | "litevna"> {
  l.flush();
  await l.send(new Uint8Array([0x0d, 0x0d])); // two CRs: nanoVNA prints "ch>", LiteVNA replies '2'
  await sleep(150);
  const bytes = await readAvailable(l, 256, 300);
  if (new TextDecoder().decode(bytes).includes("ch>")) return "nanovna";
  l.flush();
  return "litevna";
}

/* ------------------------------------------------------------------ connection */

async function attach(l: LinkBase) {
  link = l;
  l.trace = (dir, bytes) => { if (get().commsMonitor) log(`${dir === "tx" ? "→" : "←"} ${hex(bytes)}`, "comms"); };
  l.onClose = () => {
    if (link !== l) return;
    log(tr("The device was disconnected."), "error");
    stop();
    vna = null; link = null;
    set({ status: "disconnected", info: null, linkKind: "", running: false, bootloader: false, flashing: false });
  };
  vna = (await detectDriver(l)) === "nanovna" ? new NanoVNA(l) : new LiteVNA(l);
  try {
    const info = await vna.init();
    // The nanoVNA's IF bandwidth lives on the device: adopt what it reports instead of overwriting it.
    if (vna instanceof NanoVNA && vna.ifbw > 0) set({ nanoIfbw: vna.ifbw });
    set({ status: "connected", info, linkKind: l.kind, offerUsb: false, bootloader: info.maxPoints === 0 });
    log(tr("Connected via {0}: {1}, hw rev {2}, firmware {3}.{4}", l.kind, info.model, info.hardware, info.fwMajor, info.fwMinor));
    if (info.maxPoints === 0) return; // bootloader/DFU mode: keep the link and show the firmware updater
    const s = get();
    if (s.points > info.maxPoints) set({ points: info.maxPoints });
    await applyDeviceSettings();
    try { set({ serial: await vna.readSerial() }); } catch { /* optional */ }
    await readVbat(true);
  } catch (e) {
    log(tr("Connection failed: {0}", errMsg(e)), "error");
    await l.close();
    vna = null; link = null;
    set({ status: "disconnected", info: null, linkKind: "", bootloader: false });
    throw e;
  }
}

export async function connectSerial(port?: SerialPort): Promise<boolean> {
  if (!hasWebSerial()) { log(tr("Web Serial isn't available. Use Chrome or Edge on desktop over https or localhost."), "error"); return false; }
  await disconnect();
  set({ status: "connecting" });
  try {
    const p = port ?? (await navigator.serial.requestPort({ filters: USB_IDS }));
    const l = new SerialLink();
    await l.open(p);
    await attach(l);
    return get().status === "connected";
  } catch (e) {
    set({ status: "disconnected" });
    if ((e as Error)?.name !== "NotFoundError") log(tr("Web Serial: {0}", errMsg(e)), "error");
    return false;
  }
}

/** Reconnect to a port/device the user already granted (no chooser): Web Serial first, then WebUSB. */
export async function reconnectKnown(): Promise<boolean> {
  // WebUSB first (mirrors the Connect flow).
  if (hasWebUsb()) {
    try {
      const devs = await navigator.usb.getDevices();
      const d = devs.find((x) => USB_IDS.some((u) => u.usbVendorId === x.vendorId && u.usbProductId === x.productId));
      if (d) { await connectUsb(d); if (get().status === "connected") return true; }
    } catch { /* ignore */ }
  }
  if (!isMobile() && hasWebSerial()) {
    const ports = await navigator.serial.getPorts();
    const p = ports.find((x) => { const i = x.getInfo(); return USB_IDS.some((u) => u.usbVendorId === i.usbVendorId && u.usbProductId === i.usbProductId); });
    if (p) { await connectSerial(p); return get().status === "connected"; }
  }
  return false;
}

export async function connectUsb(dev?: USBDevice, filters: USBDeviceFilter[] = USB_FILTERS): Promise<boolean> {
  if (!hasWebUsb()) { log(tr("WebUSB isn't available in this browser."), "error"); return false; }
  set({ status: "connecting", offerUsb: false });
  try {
    // The picker shows only supported devices (LiteVNA/V2, nanoVNA-H/H4 and the STM32
    // DFU bootloader); a caller can pass a narrower VID/PID filter instead.
    const d = dev ?? (await navigator.usb.requestDevice({ filters }));
    if (isDfuDevice(d)) {
      // A DFU bootloader device isn't a CDC serial port — route to the firmware updater.
      set({ status: "disconnected", dfuOpen: true });
      log(tr("This is an STM32 DFU (bootloader) device. Use the firmware updater to flash firmware."), "error");
      return false;
    }
    await disconnect();
    const l = new UsbLink();
    await l.open(d);
    await attach(l);
    return get().status === "connected";
  } catch (e) {
    set({ status: "disconnected" });
    if ((e as Error)?.name !== "NotFoundError") log(tr("WebUSB: {0}", errMsg(e)), "error");
    return false;
  }
}

/** Previously granted USB devices matching the LiteVNA / NanoVNA V2 VID/PID. */
async function compatibleGrantedUsb(): Promise<USBDevice[]> {
  if (!hasWebUsb()) return [];
  try {
    const devs = await navigator.usb.getDevices();
    return devs.filter((d) => USB_IDS.some((u) => u.usbVendorId === d.vendorId && u.usbProductId === d.productId));
  } catch { return []; }
}

/** Single "Connect" action: WebUSB first (auto-connect a granted device), then Web Serial. */
export async function connect() {
  if (get().status === "connecting") return;
  set({ offerUsb: false });

  // 1) WebUSB first on every platform: connect straight to a granted compatible device.
  if (hasWebUsb()) {
    const granted = await compatibleGrantedUsb();
    if (granted.length === 1) {
      if (await connectUsb(granted[0])) return;
    } else if (granted.length > 1) {
      // Several compatible devices: let the user choose among them.
      const filters = USB_IDS.map((u) => ({ vendorId: u.usbVendorId, productId: u.usbProductId }));
      if (await connectUsb(undefined, filters)) return;
    }
  }

  // 2) No granted WebUSB device → Web Serial chooser (desktop only).
  if (!isMobile() && hasWebSerial()) {
    const ok = await connectSerial();
    if (!ok && hasWebUsb()) set({ offerUsb: true });
    return;
  }

  // 3) No desktop Web Serial → WebUSB chooser for a first-time grant (mobile), else nothing.
  if (hasWebUsb()) await connectUsb();
  else log(tr("Web Serial and WebUSB aren't available in this browser. The simulator still works."), "error");
}

export async function connectSimulator() {
  await disconnect();
  const m = new MockLink();
  m.dut = get().simDut;
  m.file = get().simFile;
  await attach(m);
}

export async function disconnect() {
  stop();
  const l = link, v = vna;
  if (!l) return;
  link = null; vna = null;
  try { if (v && !(l instanceof MockLink)) await v.exitUsbMode(); } catch { /* ignore */ }
  await l.close();
  set({ status: "disconnected", info: null, linkKind: "", running: false, bootloader: false, flashing: false });
  log(tr("Disconnected. The device screen is back in control."));
}

/** Flash a .bin firmware image onto a LiteVNA that is already in bootloader mode. */
export async function flashFirmware(file: File) {
  const l = link;
  if (!l) { log(tr("Connect a device (or the simulator) first."), "error"); return; }
  set({ flashing: true, flashProgress: 0 });
  try {
    const data = new Uint8Array(await file.arrayBuffer());
    if (!data.byteLength) throw new Error(tr("Empty firmware file."));
    log(tr("Flashing {0} ({1} bytes)…", file.name, data.byteLength));
    await flashLiteVna(l, data, (done, total) => set({ flashProgress: total ? done / total : 0 }));
    set({ flashProgress: 1 });
    log(tr("Firmware flashed. The device is restarting…"));
  } catch (e) {
    log(tr("Flash failed: {0}", errMsg(e)), "error");
  } finally {
    set({ flashing: false });
  }
}

export function setSimDut(d: MockLink["dut"]) {
  set({ simDut: d });
  if (link instanceof MockLink) link.dut = d;
}

/** Use an imported .s1p/.s2p as the simulated DUT; clearing it falls back to the antenna. */
export function setSimFile(file: MockLink["file"]) {
  const dut: MockLink["dut"] = file ? "file" : get().simDut === "file" ? "antenna" : get().simDut;
  const patch: { simFile: MockLink["file"]; simDut: MockLink["dut"]; start?: number; stop?: number; points?: number } = { simFile: file, simDut: dut };
  // Match the sweep to the imported measurement, so the simulated trace lines up with the file.
  if (file && file.f.length > 1) {
    const info = get().info;
    const minHz = info?.minHz ?? 10e3, maxHz = info?.maxHz ?? 6.3e9;
    const start = Math.max(minHz, Math.min(Math.round(file.f[0]), maxHz));
    const stop = Math.max(minHz, Math.min(Math.round(file.f[file.f.length - 1]), maxHz));
    if (stop > start) {
      patch.start = start;
      patch.stop = stop;
      patch.points = Math.max(2, Math.min(file.f.length, info?.maxPoints ?? 65535));
    }
  }
  set(patch);
  if (link instanceof MockLink) { link.file = file; link.dut = dut; }
  restartIfRunning();
}

/* ------------------------------------------------------------------ device settings */

export async function applyDeviceSettings() {
  if (!vna) return;
  const s = get();
  try {
    if (isNanoVNA()) {
      await vna.setPower({ hf: s.power });
      await vna.setDataMode(s.deviceCal ? DATA_MODE.DEVICE_CAL : DATA_MODE.USB);
    } else {
      await vna.setAverage(s.ifAverage);
      await vna.setPower({ hf: s.powerHf, lf: s.powerLf });
      await vna.setChannels(s.channelsMode);
      await vna.setDataMode(s.deviceCal ? DATA_MODE.DEVICE_CAL : DATA_MODE.USB);
    }
  } catch (e) { log(tr("Device settings: {0}", errMsg(e)), "error"); }
}

/** Abort the in-progress sweep so a device command isn't sent while the device is sweeping. */
function pauseSweep() {
  if (get().running) abort?.abort();
}

export async function setIfAverage(n: number) {
  set({ ifAverage: n });
  pauseSweep();
  if (vna) await vna.setAverage(n).catch((e) => log(errMsg(e), "error"));
}

/** nanoVNA only: IF bandwidth in Hz. */
export async function setNanoIfbw(hz: number) {
  set({ nanoIfbw: hz });
  pauseSweep();
  if (vna instanceof NanoVNA) await vna.setBandwidth(hz).catch((e) => log(errMsg(e), "error"));
}

/** IF bandwidth choices the connected nanoVNA's GUI offers (empty for other devices / unknown firmware). */
export function nanoIfbwChoices(): { hz: number; index: number }[] {
  return vna instanceof NanoVNA ? ifbwChoices(vna.maxBandwidth) : [];
}
export async function setPower(p: { hf?: number; lf?: number }) {
  set({ ...(p.hf != null ? { powerHf: p.hf } : {}), ...(p.lf != null ? { powerLf: p.lf } : {}) });
  pauseSweep();
  if (vna) await vna.setPower(p).catch((e) => log(errMsg(e), "error"));
}
export async function setNanoPower(n: number) {
  set({ power: n });
  pauseSweep();
  if (vna) await vna.setPower({ hf: n }).catch((e) => log(errMsg(e), "error"));
}
export async function setChannelsMode(mode: number) {
  set({ channelsMode: mode });
  pauseSweep();
  if (vna) await vna.setChannels(mode).catch((e) => log(errMsg(e), "error"));
}
export async function setDeviceCal(on: boolean) {
  set({ deviceCal: on });
  pauseSweep();
  if (vna) await vna.setDataMode(on ? DATA_MODE.DEVICE_CAL : DATA_MODE.USB).catch((e) => log(errMsg(e), "error"));
  log(on ? tr("Using the calibration stored in the device (data mode 3).") : tr("Using raw data (data mode 0)."));
}

export async function readVbat(quiet = false) {
  if (!vna) return;
  try {
    const v = await vna.readVbat();
    set({ vbat: v });
    if (!quiet) log(tr("Battery: {0} V", v.toFixed(3)));
  } catch (e) { if (!quiet) log(tr("Battery: {0}", errMsg(e)), "error"); }
}

export async function syncClock() {
  if (!vna) return;
  try { await vna.setTime(); log(tr("Device clock set to {0}.", new Date().toLocaleString())); }
  catch (e) { log(tr("Clock: {0}", errMsg(e)), "error"); }
}

export async function screenshot() {
  if (!vna) return;
  const wasRunning = get().continuous;
  if (wasRunning) stop();
  try {
    log(tr("Capturing device screen…"));
    const shot = await vna.screenshot();
    const cv = document.createElement("canvas");
    cv.width = shot.width; cv.height = shot.height;
    cv.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(shot.rgba), shot.width, shot.height), 0, 0);
    set({ screenshot: { width: shot.width, height: shot.height, url: cv.toDataURL("image/png") } });
    log(tr("Screenshot {0}×{1}", shot.width, shot.height));
  } catch (e) { log(tr("Screenshot: {0}", errMsg(e)), "error"); }
  if (wasRunning) startContinuous();
}

export function getStats() { return vna?.stats ?? null; }

/* ------------------------------------------------------------------ sweeping */

function segments() {
  const s = get();
  return planSegments(s.start, s.stop, s.points, s.sweepMode, s.cwFreq);
}

/** Overlay freshly received partial points onto the previous sweep so the curve grows in place. */
function mergePartial(prev: SweepPoint[], partial: SweepPoint[]): SweepPoint[] {
  if (!prev.length) return partial.slice();
  const out: SweepPoint[] = [];
  let j = 0;
  for (let i = 0; i < prev.length; i++) {
    const pf = prev[i].f;
    while (j < partial.length && partial[j].f < pf - 1e-6) out.push(partial[j++]);
    if (j < partial.length && Math.abs(partial[j].f - pf) <= 1e-6) out.push(partial[j++]);
    else out.push(prev[i]);
  }
  while (j < partial.length) out.push(partial[j++]);
  return out;
}

async function acquire(): Promise<SweepPoint[]> {
  if (!vna) throw new Error(tr("Not connected."));
  const s = get();
  const n = Math.max(1, s.swAverage);
  let acc: SweepPoint[] | null = null;
  abort = new AbortController();
  const onPartial = (pts: SweepPoint[]) => {
    set({ raw: mergePartial(get().raw, pts) });
    recompute();
  };
  for (let k = 0; k < n; k++) {
    const d = await vna.sweepSegments(segments(), {
      signal: abort.signal,
      onProgress: (p) => set({ progress: (k + p) / n }),
      onPartial: k === 0 ? onPartial : undefined,
    }, 1024);
    if (!acc) acc = d.map((p) => ({ f: p.f, s11: [...p.s11] as typeof p.s11, s21: [...p.s21] as typeof p.s21 }));
    else for (let i = 0; i < d.length; i++) { acc[i].s11 = C.add(acc[i].s11, d[i].s11); acc[i].s21 = C.add(acc[i].s21, d[i].s21); }
  }
  if (n > 1) for (const p of acc!) { p.s11 = C.scale(p.s11, 1 / n); p.s21 = C.scale(p.s21, 1 / n); }
  return acc!;
}

async function sweepCycle() {
  const t0 = performance.now();
  const raw = await acquire();
  if (get().frozen) return;
  set((s) => ({ raw, sweepCount: s.sweepCount + 1, lastSweepMs: performance.now() - t0, progress: 1 }));
  recompute();
  if (get().autoSave) await autoSaveSweep();
}

export async function sweepOnce() {
  if (!vna || get().running) return;
  set({ running: true, progress: 0 });
  if (vna instanceof LiteVNA) await vna.enterUsbMode().catch(() => undefined);
  try { await sweepCycle(); }
  catch (e) { if (!(e instanceof AbortError)) log(tr("Sweep failed: {0}", errMsg(e)), "error"); }
  finally { set({ running: false }); }
}

export async function startContinuous() {
  if (!vna || get().running) return;
  set({ running: true, continuous: true, progress: 0 });
  if (vna instanceof NanoVNA) await vna.pause().catch(() => undefined);
  else if (vna instanceof LiteVNA) await vna.enterUsbMode().catch(() => undefined);
  while (get().continuous && vna) {
    try { await sweepCycle(); }
    catch (e) {
      if (e instanceof AbortError && get().continuous) continue; // stimulus changed: restart the sweep
      if (!(e instanceof AbortError)) log(tr("Sweep failed: {0}", errMsg(e)), "error");
      break;
    }
    await new Promise((r) => setTimeout(r, 0));
  }
  set({ running: false, continuous: false });
}

export function stop() {
  set({ continuous: false });
  abort?.abort();
  if (isSimulator()) return;
  if (vna instanceof NanoVNA) void vna.resume().catch(() => undefined);
  else if (vna instanceof LiteVNA) void vna.exitUsbMode().catch(() => undefined);
}

/** Restart continuous sweeping after a stimulus change. */
export function restartIfRunning() {
  if (get().continuous) { abort?.abort(); }
}

/* ------------------------------------------------------------------ processing */

export function recompute() {
  const s = get();
  const terms = s.calEnabled && !s.deviceCal ? s.terms : null;
  const data = s.raw.length ? applyCalibration(s.raw, terms, s.correction) : [];
  // The badge shows whether the applied terms come from an exact grid or had to be interpolated.
  const calInterp = !!terms && s.raw.length > 0 && calInterpolates(s.raw, terms);
  set({ data, calInterp });
  updateMarkers();
}

export function updateMarkers() {
  const s = get();
  const d = s.data;
  if (!d.length) return;
  const f0 = d[0].f, f1 = d[d.length - 1].f;
  let changed = false;
  const markers = s.markers.map((m) => {
    if (!m.enabled) return m;
    let f = m.f;
    if (!(f >= f0 && f <= f1)) f = d[Math.floor(d.length / 2)].f;
    if (m.tracking) {
      const t = s.traces[m.trace] ?? s.traces[0];
      const fmt = FORMAT_BY_ID[t.format].circular ? "logmag" : t.format;
      const v = traceValues(d, t.channel, fmt);
      // For left/right modes start one step "behind" so a marker already on a peak stays there.
      const cur = nearestIndex(d, f);
      const from = m.tracking.endsWith("left") ? Math.min(d.length - 1, cur + 1) : m.tracking.endsWith("right") ? Math.max(0, cur - 1) : cur;
      const i = search(v, m.tracking, from);
      f = d[i].f;
    }
    if (f !== m.f) { changed = true; return { ...m, f }; }
    return m;
  });
  if (changed) set({ markers });
}

/* ------------------------------------------------------------------ calibration */

export async function measureStandard(std: Standard) {
  if (!vna) { log(tr("Connect a device (or the simulator) first."), "error"); return; }
  const wasRunning = get().continuous;
  stop();
  while (get().running) await new Promise((r) => setTimeout(r, 20));
  if (isSimulator()) (link as MockLink).dut = std === "isolation" ? "isolation" : std;
  set({ running: true, progress: 0 });
  try {
    if (get().deviceCal) await setDeviceCal(false);
    log(tr("Measuring {0}…", tr(std.toUpperCase())));
    const d = await acquire();
    const freqs = d.map((p) => p.f);
    set((s) => {
      const same = s.calWork.freqs && s.calWork.freqs.length === freqs.length && s.calWork.freqs.every((f, i) => f === freqs[i]);
      const base = same ? s.calWork : { freqs, meas: {}, thru11: null };
      return {
        calWork: {
          freqs,
          meas: { ...base.meas, [std]: d.map((p) => (std === "thru" || std === "isolation" ? p.s21 : p.s11)) },
          thru11: std === "thru" ? d.map((p) => p.s11) : base.thru11,
        },
      };
    });
    log(tr("{0} measured ({1} points).", tr(std.toUpperCase()), freqs.length));
  } catch (e) { if (!(e instanceof AbortError)) log(tr("Calibration sweep failed: {0}", errMsg(e)), "error"); }
  finally {
    set({ running: false });
    if (isSimulator()) (link as MockLink).dut = get().simDut;
  }
  if (wasRunning) void startContinuous();
}

/** Measure an open/short and set the S11 port extension from its unwrapped phase slope (LibreVNA algorithm). */
export async function measurePortExtension(standard: "open" | "short") {
  if (!vna) { log(tr("Connect a device (or the simulator) first."), "error"); return; }
  const wasRunning = get().continuous;
  stop();
  while (get().running) await new Promise((r) => setTimeout(r, 20));
  set({ running: true, progress: 0 });
  try {
    if (isSimulator()) (link as MockLink).dut = standard;
    log(tr("Measuring {0} for port extension…", tr(standard.toUpperCase())));
    const d = await acquire();
    // Apply the active calibration (device or software) but not the current S11 port extension (which we are recomputing).
    const terms = get().calEnabled && !get().deviceCal ? get().terms : null;
    const cal = applyCalibration(d, terms, { ...get().correction, s11Delay: 0, s11DcLossDb: 0, s11LossDb: 0, s11LossFreq: 0 });
    const freqs = cal.map((p) => p.f);
    const r = portExtensionMeasure(cal.map((p) => p.s11), freqs);
    set({ correction: { ...get().correction, s11Delay: r.delay, s11DcLossDb: r.dcLossDb, s11LossDb: r.lossDb, s11LossFreq: r.lossFreq } });
    recompute();
    log(tr("S11 port extension: {0} delay, {1} dB DC loss, {2} dB loss.", si(r.delay, "s"), r.dcLossDb.toFixed(2), r.lossDb.toFixed(2)));
  } catch (e) {
    if (!(e instanceof AbortError)) log(tr("Port extension measurement failed: {0}", errMsg(e)), "error");
  } finally {
    set({ running: false });
    if (isSimulator()) (link as MockLink).dut = get().simDut;
  }
  if (wasRunning) void startContinuous();
}

export function finishCalibration(name = `Cal ${new Date().toLocaleString()}`) {
  const s = get();
  const w = s.calWork;
  if (!w.freqs) { log(tr("Measure the standards first."), "error"); return; }
  const m = w.meas;
  const hasSol = m.open && m.short && m.load;
  if (!hasSol && !m.open && !m.short && !m.thru) { log(tr("Measure at least OPEN, SHORT and LOAD (or THRU)."), "error"); return; }
  const cal: CalData = {
    name, created: new Date().toISOString(), freqs: w.freqs, kit: s.kit, enhancedResponse: s.enhancedResponse && !!hasSol && !!m.thru,
    open: m.open, short: m.short, load: m.load, isolation: m.isolation, thru: m.thru, thru11: w.thru11 ?? undefined,
  };
  setCalibration(cal);
  log(tr("Calibration applied: {0}{1}.", Object.keys(m).map((k) => tr(k.toUpperCase())).join(", "), cal.enhancedResponse ? ` + ${tr("enhanced response")}` : ""));
}

const ACTIVE_CAL = "webvna.activecal";
export function setCalibration(cal: CalData | null) {
  set({ cal, terms: cal ? computeErrorTerms(cal) : null, calEnabled: true });
  try { if (cal) localStorage.setItem(ACTIVE_CAL, serializeCal(cal)); else localStorage.removeItem(ACTIVE_CAL); } catch { /* storage full or unavailable */ }
  recompute();
}

/** Restore the calibration that was active when the page was last closed. */
export function restoreActiveCal() {
  try {
    const t = localStorage.getItem(ACTIVE_CAL);
    if (!t) return;
    const cal = parseCal(t);
    set({ cal, terms: computeErrorTerms(cal) });
    log(tr("Restored calibration: {0}", cal.name));
  } catch { /* ignore */ }
}

export function clearCalWork() { set({ calWork: { freqs: null, meas: {}, thru11: null } }); }
export function resetCalibration() { setCalibration(null); clearCalWork(); log(tr("Calibration cleared. Readings are raw.")); }

/** Recompute error terms after changing the cal kit / enhanced response. */
export function refreshCalTerms() {
  const s = get();
  if (!s.cal) return;
  setCalibration({ ...s.cal, kit: s.kit, enhancedResponse: s.enhancedResponse && !!s.cal.thru && !!s.cal.open });
}

export function stimulusFromCal() {
  const c = get().cal;
  if (!c) return;
  set({ start: c.freqs[0], stop: c.freqs[c.freqs.length - 1], points: c.freqs.length, sweepMode: "linear" });
  restartIfRunning();
}

const CAL_PREFIX = "webvna.cal.";
export function listCalSlots(): string[] {
  const out: string[] = [];
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; if (k.startsWith(CAL_PREFIX)) out.push(k.slice(CAL_PREFIX.length)); } }
  catch { /* storage unavailable */ }
  return out.sort();
}
export function saveCalSlot(name: string) {
  const c = get().cal;
  if (!c) { log(tr("No calibration to save."), "error"); return; }
  try { localStorage.setItem(CAL_PREFIX + name, serializeCal({ ...c, name })); log(tr("Calibration saved as \"{0}\".", name)); }
  catch (e) { log(tr("Couldn't save calibration: {0}", errMsg(e)), "error"); }
}
export function loadCalSlot(name: string) {
  try {
    const t = localStorage.getItem(CAL_PREFIX + name);
    if (!t) return;
    const cal = parseCal(t);
    set({ kit: cal.kit, enhancedResponse: cal.enhancedResponse });
    setCalibration(cal);
    log(tr("Calibration \"{0}\" loaded.", name));
  } catch (e) { log(tr("Couldn't load calibration: {0}", errMsg(e)), "error"); }
}
export function deleteCalSlot(name: string) { try { localStorage.removeItem(CAL_PREFIX + name); } catch { /* ignore */ } }

/* ------------------------------------------------------------------ memories and references */

export function storeMemory(slot: MemorySlot) {
  const d = get().data;
  if (!d.length) { log(tr("Nothing to store yet: sweep first."), "error"); return; }
  set((s) => ({ memories: { ...s.memories, [slot]: d.map((p) => ({ ...p })) } }));
  log(tr("Trace stored in memory {0}.", slot));
}
export function clearMemory(slot: MemorySlot) { set((s) => { const m = { ...s.memories }; delete m[slot]; return { memories: m }; }); }

export async function importTouchstoneFile(file: File) {
  try {
    const t = parseTouchstone(await file.text(), file.name);
    set((s) => ({ refs: [...s.refs, { name: file.name, data: t.data, ports: t.ports, visible: true, color: TRACE_COLORS[(s.refs.length + 2) % TRACE_COLORS.length] }] }));
    log(tr("Loaded {0}: {1} points, {2}-port.", file.name, t.data.length, t.ports));
  } catch (e) { log(tr("Import {0}: {1}", file.name, errMsg(e)), "error"); }
}

export async function importCalFile(file: File) {
  try {
    const cal = parseCal(await file.text());
    set({ kit: cal.kit, enhancedResponse: cal.enhancedResponse });
    setCalibration(cal);
    log(tr("Calibration loaded from {0}.", file.name));
  } catch (e) { log(tr("Import {0}: {1}", file.name, errMsg(e)), "error"); }
}

/* ------------------------------------------------------------------ files */

export function download(name: string, content: string | Blob, type = "text/plain") {
  const blob = typeof content === "string" ? new Blob([content], { type }) : content;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const stamp = () => new Date().toISOString().replace(/[:T]/g, "-").slice(0, 19);

export function exportData(kind: "s1p" | "s2p" | "csv", fmt: "RI" | "MA" | "DB" = "RI") {
  const d = get().data;
  if (!d.length) { log(tr("Nothing to export yet: sweep first."), "error"); return; }
  const name = `${get().autoSaveName || "webvna"}-${stamp()}.${kind}`;
  const comment = `WebVNA ${get().info?.model ?? ""} ${get().cal ? "calibrated" : "raw"}`;
  download(name, kind === "csv" ? writeCsv(d) : writeTouchstone(d, kind === "s1p" ? 1 : 2, comment, fmt));
  log(tr("Saved {0}", name));
}

export function exportCal() {
  const c = get().cal;
  if (!c) { log(tr("No calibration to export."), "error"); return; }
  download(`webvna-cal-${stamp()}.json`, serializeCal(c), "application/json");
}

/** Export the active calibration coefficients in LibreVNA .calkit format. */
export function exportKit() {
  download(`webvna-coeffs-${stamp()}.calkit`, serializeLibreVnaCalkit(get().kit), "application/json");
  log(tr("Coefficients exported."));
}

/* --------------------------------------------------- settings import/export */

export function exportSettings() {
  const settings = collectSettings();
  const cals: Record<string, string> = {};
  for (const name of listCalSlots()) {
    const t = localStorage.getItem(CAL_PREFIX + name);
    if (t != null) cals[name] = t;
  }
  const doc = { version: 1, settings, calibrations: cals, activeCal: get().cal ? serializeCal(get().cal!) : null };
  download(`webvna-settings-${stamp()}.json`, JSON.stringify(doc, null, 2), "application/json");
  log(tr("Settings exported."));
}

export async function importSettings(file: File) {
  try {
    const doc = JSON.parse(await file.text()) as { settings?: Record<string, unknown>; calibrations?: Record<string, unknown>; activeCal?: unknown };
    if (!doc || typeof doc !== "object" || Array.isArray(doc)) throw new Error("Invalid settings file.");
    const s = doc.settings && typeof doc.settings === "object" ? doc.settings : undefined;
    if (s) applySettings(s);
    if (doc.calibrations && typeof doc.calibrations === "object") {
      for (const [name, t] of Object.entries(doc.calibrations)) {
        if (typeof t === "string") try { localStorage.setItem(CAL_PREFIX + name, t); } catch { /* ignore */ }
      }
    }
    if (doc.activeCal != null) {
      const cal = parseCal(typeof doc.activeCal === "string" ? doc.activeCal : JSON.stringify(doc.activeCal));
      set({ kit: cal.kit, enhancedResponse: cal.enhancedResponse });
      setCalibration(cal);
    }
    // setCalibration forces calEnabled = true; restore the saved flag.
    if (s && "calEnabled" in s) { set({ calEnabled: !!s.calEnabled }); recompute(); }
    restartIfRunning();
    log(tr("Settings imported from {0}.", file.name));
  } catch (e) {
    log(tr("Import {0}: {1}", file.name, errMsg(e)), "error");
  }
}

/* --------------------------------------------------- electronic calibration (LibreCAL) */

export async function connectLibreCalSerial(port?: SerialPort): Promise<boolean> {
  if (!hasWebSerial()) { log(tr("Web Serial isn't available in this browser."), "error"); return false; }
  await disconnectLibreCal();
  let l: SerialLink | null = null;
  try {
    const p = port ?? (await navigator.serial.requestPort({ filters: [{ usbVendorId: LIBRECAL_VID, usbProductId: LIBRECAL_PID }] }));
    l = new SerialLink();
    await l.open(p);
    const lc = new LibreCal(l);
    await lc.init();
    libreCalLink = l;
    libreCal = lc;
    log(tr("Connected to LibreCAL (serial {0}).", lc.serial));
    return true;
  } catch (e) {
    if (l) await l.close().catch(() => undefined);
    if ((e as Error)?.name !== "NotFoundError") log(tr("LibreCAL: {0}", errMsg(e)), "error");
    return false;
  }
}

export async function connectLibreCalUsb(dev?: USBDevice): Promise<boolean> {
  if (!hasWebUsb()) { log(tr("WebUSB isn't available in this browser."), "error"); return false; }
  await disconnectLibreCal();
  let l: UsbLink | null = null;
  try {
    const d = dev ?? (await navigator.usb.requestDevice({ filters: [{ vendorId: LIBRECAL_VID, productId: LIBRECAL_PID }] }));
    l = new UsbLink();
    await l.open(d);
    const lc = new LibreCal(l);
    await lc.init();
    libreCalLink = l;
    libreCal = lc;
    log(tr("Connected to LibreCAL (serial {0}).", lc.serial));
    return true;
  } catch (e) {
    if (l) await l.close().catch(() => undefined);
    if ((e as Error)?.name !== "NotFoundError") log(tr("LibreCAL: {0}", errMsg(e)), "error");
    return false;
  }
}

/** Previously granted USB devices matching the LibreCAL VID/PID. */
async function grantedLibreCalUsb(): Promise<USBDevice[]> {
  if (!hasWebUsb()) return [];
  try {
    const devs = await navigator.usb.getDevices();
    return devs.filter((d) => d.vendorId === LIBRECAL_VID && d.productId === LIBRECAL_PID);
  } catch { return []; }
}

/** Single "Connect LibreCAL" action: WebUSB first, then Web Serial (desktop), then WebUSB chooser. */
export async function connectLibreCal(): Promise<boolean> {
  // 1) WebUSB first: auto-connect an already-granted LibreCAL.
  if (hasWebUsb()) {
    const granted = await grantedLibreCalUsb();
    if (granted.length === 1) {
      if (await connectLibreCalUsb(granted[0])) return true;
    } else if (granted.length > 1) {
      if (await connectLibreCalUsb()) return true;
    }
  }
  // 2) Web Serial chooser (desktop only).
  if (!isMobile() && hasWebSerial()) {
    if (await connectLibreCalSerial()) return true;
  }
  // 3) WebUSB chooser (mobile / first-time grant).
  if (hasWebUsb()) return connectLibreCalUsb();
  log(tr("Web Serial and WebUSB aren't available in this browser."), "error");
  return false;
}

export async function disconnectLibreCal() {
  const l = libreCalLink;
  libreCal = null; libreCalLink = null;
  if (l) await l.close().catch(() => undefined);
}

export const isLibreCalConnected = () => libreCal != null;
export const libreCalSerial = () => libreCal?.serial ?? "";

export async function listLibreCalCoefficients(): Promise<string[]> {
  const lc = libreCal;
  if (!lc) throw new Error(tr("Connect the LibreCAL first."));
  return lc.listCoefficientSets();
}

/** Linear interpolation of a complex array defined at sorted freqs (Hz). */
function interpS(freqs: number[], vals: Complex[], f: number): Complex {
  const n = freqs.length;
  if (n === 1 || f <= freqs[0]) return vals[0];
  if (f >= freqs[n - 1]) return vals[n - 1];
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (freqs[mid] <= f) lo = mid; else hi = mid; }
  const t = (f - freqs[lo]) / (freqs[hi] - freqs[lo] || 1);
  return C.lerp(vals[lo], vals[hi], t);
}

/** Run a one-port SOL + THROUGH electronic calibration using the connected LibreCAL. */
export async function libreCalCalibrate(setName: string, onProgress: (fraction: number, label: string) => void, portMap: { port1: number; port2: number } = { port1: 1, port2: 2 }) {
  const lc = libreCal;
  if (!lc) throw new Error(tr("Connect the LibreCAL first."));
  if (!vna) throw new Error(tr("Connect the VNA first."));
  const p1 = portMap.port1, p2 = portMap.port2;
  const wasRunning = get().continuous;
  stop();
  while (get().running) await new Promise((r) => setTimeout(r, 20));
  if (get().deviceCal) await setDeviceCal(false);
  set({ running: true, progress: 0 });
  try {
    const standards: LibreCalStandard[] = ["OPEN", "SHORT", "LOAD"];
    const meas: Record<string, Complex[]> = {};
    const refl: Record<string, Complex[]> = {};
    let freqs: number[] | null = null;
    let thru: Complex[] | undefined;
    let thru11: Complex[] | undefined;
    let stdThru: Complex[] | undefined;
    const total = standards.length + (get().channelsMode !== 1 ? 2 : 1); // standards + (thru) + apply
    for (let k = 0; k < standards.length; k++) {
      const std = standards[k];
      onProgress(k / total, tr(std));
      await lc.setPort(p1, std);
      await sleep(80); // let the switch settle
      const d = await acquire();
      freqs = d.map((p) => p.f);
      meas[std.toLowerCase()] = d.map((p) => p.s11);
      const coeff = await lc.getCoefficients(setName, ecalCoeffName(std, p1));
      refl[std.toLowerCase()] = freqs.map((f) => interpS(coeff.freqs, coeff.s11, f));
    }
    // THROUGH (S21): connects LibreCAL port p1 to port p2.
    if (get().channelsMode !== 1) {
      onProgress(standards.length / total, tr("THROUGH"));
      await lc.setPort(p1, "THROUGH", p2);
      await sleep(80);
      const d = await acquire();
      thru = d.map((p) => p.s21);
      thru11 = d.map((p) => p.s11);
      const coeff = await lc.getCoefficients(setName, ecalCoeffName("THROUGH", p1, p2));
      stdThru = d.map((p) => interpS(coeff.freqs, coeff.s21, p.f));
    }
    onProgress(1, tr("Apply"));
    const cal: CalData = {
      name: `ECAL ${setName}`,
      created: new Date().toISOString(),
      freqs: freqs!,
      kit: get().kit,
      enhancedResponse: false,
      open: meas.open, short: meas.short, load: meas.load,
      thru, thru11,
      stdRefl: { open: refl.open, short: refl.short, load: refl.load },
      stdThru,
    };
    setCalibration(cal);
    log(tr("Electronic calibration applied ({0}).", setName));
  } finally {
    set({ running: false });
    await lc.reset().catch(() => undefined);
    if (wasRunning) void startContinuous();
  }
}

let dirHandle: FileSystemDirectoryHandle | null = null;
type DirPicker = { showDirectoryPicker?: (o?: { mode?: string }) => Promise<FileSystemDirectoryHandle> };

export async function chooseAutoSaveDir(): Promise<boolean> {
  const w = window as unknown as DirPicker;
  if (!w.showDirectoryPicker) { log(tr("This browser can't write to a folder; each sweep will be downloaded instead."), "error"); return true; }
  try { dirHandle = await w.showDirectoryPicker({ mode: "readwrite" }); log(tr("Auto-save folder: {0}", dirHandle.name)); return true; }
  catch { return false; }
}

async function autoSaveSweep() {
  const s = get();
  const ports = s.channelsMode === 1 ? 1 : 2;
  const name = `${s.autoSaveName || "sweep"}-${stamp()}-${s.sweepCount}.s${ports}p`;
  const text = writeTouchstone(s.data, ports as 1 | 2, `WebVNA auto-save #${s.sweepCount}`);
  try {
    if (dirHandle) {
      const fh = await dirHandle.getFileHandle(name, { create: true });
      const w = await fh.createWritable();
      await w.write(text);
      await w.close();
    } else download(name, text);
  } catch (e) { log(tr("Auto-save: {0}", errMsg(e)), "error"); }
}
