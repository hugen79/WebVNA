// Device control and data flow: connect, sweep, calibrate, markers, memories, files.
import { LiteVNA, AbortError, sleep, type SweepPoint } from "./lib/litevna";
import { planErrorText, planHasGaps, SweepPlanError, type SweepPlan, type SweepSegment } from "./lib/sweepPlan";
import { NanoVNA, ifbwChoices } from "./lib/nanovna";
import { LibreVNA, LIBREVNA_USB_FILTERS } from "./lib/librevna";
import { flashLiteVna } from "./lib/flash";
import { isDfuDevice } from "./lib/dfu";
import { LibreCal, LIBRECAL_VID, LIBRECAL_PID, ecalCoeffName, type LibreCalStandard } from "./lib/librecal";
import { MockLink } from "./lib/mock";
import { createTwoPortDemo, TwoPortDemoLink } from "./lib/twoPortDemo";
import { SerialLink, UsbLink, type LinkBase } from "./lib/links";
import { DATA_MODE, USB_IDS, USB_FILTERS } from "./lib/protocol";
import { C, type Complex } from "./lib/complex";
import { applyCalibration, calInterpolates, computeErrorTerms, kitGamma, parseCal, serializeCal, serializeLibreVnaCalkit, type CalData, type Standard } from "./lib/calibration";
import { solveTwelveTerm, type FourPoint, type StandardGammas } from "./lib/calibration12";
import { FORMAT_BY_ID, traceValues } from "./lib/formats";
import { nearestIndex, search, portExtensionMeasure } from "./lib/analysis";
import { parseTouchstone, writeCsv, writeTouchstone } from "./lib/touchstone";
import { si } from "./lib/units";
import { get, log, set, TRACE_COLORS, collectSettings, applySettings, activateFamily, setChartLayout, currentSweepPlan, maxPointsPerPass, normalPointLimit, segmentPlan, defaultSegment, type MemorySlot } from "./store";
import { tr } from "./i18n";
import { familyForModel, readProfiles, writeProfiles, readActiveProfile, writeActiveProfile } from "./profiles";

let vna: LiteVNA | NanoVNA | LibreVNA | null = null;
const vnaUsbFilters = [...USB_FILTERS, ...LIBREVNA_USB_FILTERS];
const isLibreVnaUsb = (d: USBDevice) => LIBREVNA_USB_FILTERS.some((f) => f.vendorId === d.vendorId && f.productId === d.productId);
const isMeasurementUsb = (d: USBDevice) => isLibreVnaUsb(d)
  || USB_IDS.some((f) => f.usbVendorId === d.vendorId && f.usbProductId === d.productId);
let link: LinkBase | null = null;
let abort: AbortController | null = null;
let libreCal: LibreCal | null = null;
let libreCalLink: LinkBase | null = null;
let reconnectTarget: SerialPort | USBDevice | null = null;
let resumeAfterReconnect = false;
let reconnectListening = false;
/** Bumped by every connect/disconnect so an attempt that is still in flight can tell it was superseded. */
let connectSeq = 0;
let connecting = false;
/** Set while a disconnect is still closing its link; a new connect must wait for it. */
let closing: Promise<void> | null = null;

function clearConnectionState() {
  const flashing = get().firmwareOpen ? get().flashing : false;
  set({ status: "disconnected", info: null, linkKind: "", serial: "", vbat: null, running: false, continuous: false, bootloader: false, flashing, dataPlan: [] });
}

function connectionLost(l: LinkBase) {
  if (link !== l) return;
  connectSeq++;
  resumeAfterReconnect ||= get().continuous;
  link = null;
  vna = null;
  abort?.abort();
  clearConnectionState();
  if (get().firmwareOpen && !get().flashing && get().firmwareOk === null) {
    set({ firmwareDeviceGone: true, firmwareMessage: tr("The device disconnected. Close this window and reconnect it.") });
  }
  log(tr("The device was disconnected."), "error");
  void l.close().catch(() => undefined);
}

function watchReconnect() {
  if (reconnectListening) return;
  reconnectListening = true;
  const onConnect = (device: SerialPort | USBDevice) => {
    const previous = reconnectTarget;
    const same = previous === device || !!previous && "vendorId" in previous && "vendorId" in device
      && !!previous.serialNumber && previous.serialNumber === device.serialNumber
      && previous.vendorId === device.vendorId && previous.productId === device.productId;
    if (!same || get().status !== "disconnected") return;
    const resume = resumeAfterReconnect;
    const connectingTo = "vendorId" in device ? connectUsb(device) : connectSerial(device);
    void connectingTo.then((ok) => {
      if (ok) { resumeAfterReconnect = false; if (resume) void startContinuous(); }
      else { reconnectTarget = previous; resumeAfterReconnect = resume; }
    });
  };
  if (hasWebUsb()) {
    navigator.usb.addEventListener("connect", (event) => onConnect(event.device));
    navigator.usb.addEventListener("disconnect", (event) => { if (event.device === reconnectTarget && link) connectionLost(link); });
  }
  if (hasWebSerial()) {
    navigator.serial.addEventListener("connect", (event) => {
      const port = (event as Event & { port?: SerialPort }).port ?? event.target;
      if (port && "getInfo" in port) onConnect(port as SerialPort);
    });
    navigator.serial.addEventListener("disconnect", (event) => {
      const port = (event as Event & { port?: SerialPort }).port ?? event.target;
      if (port === reconnectTarget && link) connectionLost(link);
    });
  }
}

export const hasWebSerial = () => typeof navigator !== "undefined" && "serial" in navigator;
export const hasWebUsb = () => typeof navigator !== "undefined" && "usb" in navigator;
/** True on mobile browsers (Android/iOS), where WebUSB is the reliable hardware path. */
const isMobile = () => typeof navigator !== "undefined" && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
export const isSimulator = () => link instanceof MockLink || link instanceof TwoPortDemoLink;
export const isNanoVNA = () => vna instanceof NanoVNA;
export const isLibreVNA = () => vna instanceof LibreVNA;
export const libreVnaInfo = () => vna instanceof LibreVNA ? vna.info : null;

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

async function attach(l: LinkBase, supplied?: LibreVNA, seq = connectSeq) {
  if (seq !== connectSeq) { await l.close().catch(() => undefined); return; }
  link = l;
  let lastTrace = 0;
  let traceBuf: string[] = [];
  const flushTrace = (now: number) => {
    if (!traceBuf.length) return;
    log(traceBuf.join("\n"), "comms");
    traceBuf = [];
    lastTrace = now;
  };
  // The comms monitor would otherwise log once per USB chunk and rewrite the 500-entry log each time.
  l.trace = (dir, bytes) => {
    if (!get().commsMonitor) return;
    traceBuf.push(`${dir === "tx" ? "→" : "←"} ${hex(bytes)}`);
    const now = performance.now();
    if (now - lastTrace >= 50) flushTrace(now);
  };
  l.onClose = () => { flushTrace(performance.now()); connectionLost(l); };
  /** Abandon this attempt: drop our own references (never a newer connection's) and close the link. */
  const abandon = async () => {
    if (link === l) link = null;
    if (vna && (vna as { link?: LinkBase }).link === l) vna = null;
    await l.close().catch(() => undefined);
  };
  try {
    const driver = supplied ?? ((await detectDriver(l)) === "nanovna" ? new NanoVNA(l) : new LiteVNA(l));
    if (link !== l || seq !== connectSeq) { await abandon(); return; }
    vna = driver;
    const info = await driver.init();
    if (link !== l || vna !== driver || seq !== connectSeq) { await abandon(); return; }
    const family = familyForModel(info.model);
    if (family) {
      activateFamily(family);
      migrateLegacyCalibration("litevna", readProfiles("litevna"));
      let active = readActiveProfile(family);
      let terms: ReturnType<typeof computeErrorTerms> | null = null;
      if (active) {
        try { terms = computeErrorTerms(active); }
        catch (e) {
          // A damaged stored calibration must not make this family impossible to connect.
          log(tr("Stored calibration is unusable: {0}", errMsg(e)), "error");
          writeActiveProfile(family, null);
          active = null;
        }
      }
      set({ cal: active, terms, calInterp: false,
        raw: [], data: [], calWork: { freqs: null, meas: {}, thru11: null } });
    }
    // The nanoVNA's IF bandwidth lives on the device: adopt what it reports instead of overwriting it.
    if (driver instanceof NanoVNA && driver.ifbw > 0) set({ nanoIfbw: driver.ifbw });
    const boot = info.maxPoints === 0;
    set({ status: "connected", info, linkKind: l.kind, offerUsb: false, bootloader: boot,
      ...(boot ? { firmwareOpen: true, firmwareLibre: driver instanceof LibreVNA, firmwareMismatch: false, firmwareOk: null, firmwareDeviceGone: false, firmwareMessage: "" } : {}) });
    log(tr("Connected via {0}: {1}, hw rev {2}, firmware {3}.{4}", l.kind, info.model, info.hardware, info.fwMajor, info.fwMinor));
    if (driver instanceof LibreVNA && driver.protocolMismatchInfo) {
      const { device, host } = driver.protocolMismatchInfo;
      log(tr("LibreVNA protocol {0} is unsupported (expected {1}). Update the firmware.", device, host), "error");
      set({ bootloader: true, firmwareOpen: true, firmwareLibre: true, firmwareMismatch: true, firmwareOk: null, firmwareDeviceGone: false, firmwareMessage: "" });
      return;
    }
    if (info.maxPoints === 0) return; // bootloader/DFU mode: keep the link and show the firmware updater
    // Clamp the active family's settings to this device: a saved profile may come from another
    // model or from before a nanoVNA reported a different point limit.
    const s = get();
    const start = Math.min(Math.max(s.start, info.minHz), info.maxHz);
    const stop = Math.min(Math.max(s.stop, info.minHz), info.maxHz);
    if (start !== s.start || stop !== s.stop) set({ start, stop: Math.max(start, stop) });
    const normalLimit = normalPointLimit(get());
    if (s.points > normalLimit) set({ points: normalLimit });
    const passLimit = maxPointsPerPass(get());
    let segments = s.segments;
    let segmentsChanged = false;
    for (const seg of segments) {
      const start = Math.min(Math.max(seg.start, info.minHz), info.maxHz);
      const stop = Math.min(Math.max(seg.stop, info.minHz), info.maxHz);
      const points = Math.max(2, Math.min(seg.points, passLimit));
      if (start !== seg.start || stop !== seg.stop || points !== seg.points) {
        segments = segments.map((x) => x === seg ? { start, stop, points } : x);
        segmentsChanged = true;
      }
    }
    if (segmentsChanged) set({ segments });
    if (get().segmentedSweep && get().deviceCal) {
      set({ deviceCal: false });
      log(tr("Device calibration disabled in segmented sweep mode"));
    }
    await applyDeviceSettings(driver);
    if (link !== l || seq !== connectSeq) return;
    try {
      const serial = await driver.readSerial();
      if (link === l) set({ serial });
    } catch { /* optional */ }
    if (driver instanceof LibreVNA) {
      const status = await driver.readStatus().catch(() => null);
      if (status && link === l) set({ libreTemperature: status.temperature });
    } else if (link === l) await readVbat(true);
    // "Run continuously after connecting": start the sweep as soon as the link and the
    // family's settings are up (never for a bootloader or a protocol mismatch; those
    // returned above).
    if (link === l && get().startContinuous) void startContinuous();
  } catch (e) {
    if (link !== l) return;
    log(tr("Connection failed: {0}", errMsg(e)), "error");
    vna = null;
    link = null;
    clearConnectionState();
    await l.close();
    throw e;
  }
}

/** Guard against two connect attempts racing each other (double click, reconnect + click). */
function beginConnect(): boolean {
  if (connecting) return false;
  connecting = true;
  return true;
}
const endConnect = () => { connecting = false; };
/** Wait for a disconnect that is still closing its link so the port is free again. */
async function settleClosing() {
  const c = closing;
  if (c) { try { await c; } catch { /* ignore */ } }
}

export async function connectSerial(port?: SerialPort): Promise<boolean> {
  if (!hasWebSerial()) { log(tr("Web Serial isn't available. Use Chrome or Edge on desktop over https or localhost."), "error"); return false; }
  if (!beginConnect()) return false;
  try {
    await disconnect();
    await settleClosing();
    const seq = ++connectSeq;
    set({ status: "connecting" });
    const p = port ?? (await navigator.serial.requestPort({ filters: USB_IDS }));
    if (seq !== connectSeq) return false;
    const l = new SerialLink();
    await l.open(p);
    if (seq !== connectSeq) { await l.close().catch(() => undefined); return false; }
    watchReconnect();
    reconnectTarget = p;
    await attach(l, undefined, seq);
    return get().status === "connected";
  } catch (e) {
    set({ status: "disconnected" });
    if ((e as Error)?.name !== "NotFoundError") log(tr("Web Serial: {0}", errMsg(e)), "error");
    return false;
  } finally { endConnect(); }
}

/** Reconnect to a port/device the user already granted (no chooser): Web Serial first, then WebUSB. */
export async function reconnectKnown(): Promise<boolean> {
  if (connecting) return false;
  // WebUSB first (mirrors the Connect flow).
  if (hasWebUsb()) {
    try {
      const devs = await navigator.usb.getDevices();
      const d = devs.find(isMeasurementUsb);
      if (d) { await connectUsb(d); if (get().status === "connected") return true; }
    } catch { /* ignore */ }
  }
  if (!isMobile() && hasWebSerial()) {
    const ports = await navigator.serial.getPorts().catch(() => [] as SerialPort[]);
    const p = ports.find((x) => { const i = x.getInfo(); return USB_IDS.some((u) => u.usbVendorId === i.usbVendorId && u.usbProductId === i.usbProductId); });
    if (p) { await connectSerial(p); return get().status === "connected"; }
  }
  return false;
}

export async function connectUsb(dev?: USBDevice, filters: USBDeviceFilter[] = vnaUsbFilters): Promise<boolean> {
  if (!hasWebUsb()) { log(tr("WebUSB isn't available in this browser."), "error"); return false; }
  if (!beginConnect()) return false;
  set({ offerUsb: false });
  let attemptedDevice: USBDevice | undefined = dev;
  try {
    // The picker shows only supported devices (LiteVNA/V2, nanoVNA-H/H4 and the STM32
    // DFU bootloader); a caller can pass a narrower VID/PID filter instead.
    // It runs before anything is torn down: cancelling the picker must leave a working link alone.
    const d = dev ?? (await navigator.usb.requestDevice({ filters }));
    attemptedDevice = d;
    await disconnect();
    await settleClosing();
    const seq = ++connectSeq;
    set({ status: "connecting" });
    if (isDfuDevice(d)) {
      // A DFU bootloader device isn't a CDC serial port — route to the firmware updater.
      set({ status: "disconnected", dfuOpen: true });
      log(tr("This is an STM32 DFU (bootloader) device. Use the firmware updater to flash firmware."), "error");
      return false;
    }
    if (isLibreVnaUsb(d)) {
      const driver = await LibreVNA.open(d);
      if (seq !== connectSeq) { await driver.link.close().catch(() => undefined); return false; }
      watchReconnect();
      reconnectTarget = d;
      await attach(driver.link, driver, seq);
    } else {
      const l = new UsbLink();
      await l.open(d);
      if (seq !== connectSeq) { await l.close().catch(() => undefined); return false; }
      watchReconnect();
      reconnectTarget = d;
      await attach(l, undefined, seq);
    }
    return get().status === "connected";
  } catch (e) {
    if ((e as Error)?.name === "NotFoundError") return false; // user cancelled the picker
    if (link) await disconnect();
    else set({ status: "disconnected", info: null, linkKind: "", running: false, continuous: false, bootloader: false, flashing: false });
    const dev = attemptedDevice;
    const context = dev ? `${dev.productName ?? "USB device"} (${dev.vendorId.toString(16)}:${dev.productId.toString(16)}, serial ${dev.serialNumber || "unavailable"})` : "USB device picker";
    log(tr("WebUSB connect failed for {0}: {1}", context, errMsg(e)), "error");
    return false;
  } finally { endConnect(); }
}

/** Previously granted USB devices matching the LiteVNA / NanoVNA V2 VID/PID. */
async function compatibleGrantedUsb(): Promise<USBDevice[]> {
  if (!hasWebUsb()) return [];
  try {
    const devs = await navigator.usb.getDevices();
    return devs.filter(isMeasurementUsb);
  } catch { return []; }
}

/** Single "Connect" action: WebUSB first (auto-connect a granted device), then Web Serial. */
export async function connect() {
  if (get().status === "connecting") return;
  set({ offerUsb: false });

  // Prefer a granted LibreVNA first. It has no serial interface; failing then to Web Serial
  // would silently strand it behind the desktop flow.
  if (hasWebUsb()) {
    const granted = await compatibleGrantedUsb();
    const libre = granted.filter(isLibreVnaUsb);
    if (libre.length === 1) { await connectUsb(libre[0]); return; }
    const legacy = granted.filter((d) => !isLibreVnaUsb(d));
    if (!legacy.length && !libre.length) {
      const filters = [...LIBREVNA_USB_FILTERS, ...USB_IDS.map((usb) => ({ vendorId: usb.usbVendorId, productId: usb.usbProductId }))];
      if (await connectUsb(undefined, filters)) return;
    }
    if (legacy.length === 1) { if (await connectUsb(legacy[0])) return; }
    else if (legacy.length > 1) {
      if (await connectUsb(undefined, USB_IDS.map((u) => ({ vendorId: u.usbVendorId, productId: u.usbProductId })))) return;
    }
  }

  // No granted WebUSB device → Web Serial chooser (desktop only).
  if (!isMobile() && hasWebSerial()) {
    const ok = await connectSerial();
    if (!ok && hasWebUsb()) set({ offerUsb: true });
    return;
  }

  // 3) No desktop Web Serial → WebUSB chooser for a first-time grant (mobile), else nothing.
  if (hasWebUsb()) await connectUsb();
  else log(tr("Web Serial and WebUSB aren't available in this browser. The simulator still works."), "error");
}

export async function connectSimulator(mode: "forward" | "two-port" = "forward") {
  if (!beginConnect()) return;
  try {
    await disconnect();
    await settleClosing();
    const seq = ++connectSeq;
    if (mode === "two-port") {
      const { link: demo, driver } = createTwoPortDemo();
      demo.dut = get().simDut === "file" ? "filter" : get().simDut;
      await attach(demo, driver, seq);
      return;
    }
    const m = new MockLink();
    m.dut = get().simDut;
    m.file = get().simFile;
    await attach(m, undefined, seq);
  } finally { endConnect(); }
}

export async function disconnect() {
  connectSeq++;
  reconnectTarget = null;
  resumeAfterReconnect = false;
  const active = link, device = vna;
  link = null;
  vna = null;
  abort?.abort();
  clearConnectionState();
  set({ firmwareOpen: false, firmwareLibre: false, firmwareMismatch: false, firmwareOk: null, firmwareDeviceGone: false, firmwareMessage: "", flashing: false });
  if (!active) return;
  // Keep the closing promise around so a connect that starts meanwhile waits for the port to be free.
  const run = (async () => {
    try {
      if (device instanceof LibreVNA) await device.stop();
      else if (device && !(active instanceof MockLink)) await device.exitUsbMode();
    } catch { /* link already closed */ }
    await active.close();
  })();
  closing = run;
  try { await run; } finally { if (closing === run) closing = null; }
  log(tr("Disconnected. The device screen is back in control."));
}

/**
 * Best-effort synchronous handover for page unload: the awaited exitUsbMode() never finishes once the
 * page is going away, so queue the hand-back bytes directly.
 */
export function disconnectNow() {
  const l = link, device = vna;
  connectSeq++;
  reconnectTarget = null;
  resumeAfterReconnect = false;
  link = null;
  vna = null;
  abort?.abort();
  clearConnectionState();
  set({ firmwareOpen: false, firmwareLibre: false, firmwareMismatch: false, firmwareOk: null, firmwareDeviceGone: false, firmwareMessage: "", flashing: false });
  if (!l || isSimulator()) return;
  if (device instanceof LiteVNA) {
    // 8×NOP + "20 26 02": give the device screen back (never sent through the sweep registers).
    void l.send(new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0x20, 0x26, 0x02])).catch(() => undefined);
  }
  void l.close().catch(() => undefined);
}

/** Flash a .bin firmware image onto a LiteVNA that is already in bootloader mode. */
export async function flashFirmware(file: File) {
  const l = link;
  if (!l) { log(tr("Connect a device (or the simulator) first."), "error"); return; }
  set({ flashing: true, flashProgress: 0, firmwareOk: null, firmwareDeviceGone: false, firmwareMessage: tr("Starting firmware update…") });
  try {
    const data = new Uint8Array(await file.arrayBuffer());
    if (!data.byteLength) throw new Error(tr("Empty firmware file."));
    log(tr("Flashing {0} ({1} bytes)…", file.name, data.byteLength));
    const device = vna;
    if (device instanceof LibreVNA) {
      if (isSimulator()) return;
      if (!/\.vnafw$/i.test(file.name)) throw new Error(tr("Choose a LibreVNA .vnafw firmware file."));
      stop();
      while (vna === device && get().running) await sleep(20);
      if (vna !== device) throw new Error(tr("The device was disconnected."));
      await device.flashFirmware(data, (flashProgress) => set({ flashProgress }));
    } else {
      await flashLiteVna(l, data, (done, total) => set({ flashProgress: total ? done / total : 0 }));
    }
    set({ flashProgress: 1, firmwareOk: true, firmwareDeviceGone: true,
      firmwareMessage: tr("Firmware flashed successfully. Close this window and reconnect the device.") });
    log(tr("Firmware flashed. The device is restarting…"));
  } catch (e) {
    // A failed upload can leave the device off the bus (or already rebooting): say so and ask
    // the user to close the window; while the link is up the controls stay enabled for a retry.
    const gone = !link || !vna;
    const failed = tr("Flash failed: {0}", errMsg(e));
    set({ firmwareOk: false, firmwareDeviceGone: gone,
      firmwareMessage: gone ? `${failed}\n${tr("The device disconnected. Close this window and reconnect it.")}` : failed });
    log(tr("Flash failed: {0}", errMsg(e)), "error");
  } finally {
    set({ flashing: false });
  }
}

export function setSimDut(d: MockLink["dut"]) {
  set({ simDut: d });
  if (link instanceof MockLink || link instanceof TwoPortDemoLink) link.dut = d;
  restartIfRunning();
}

/** Use an imported .s1p/.s2p as the simulated DUT; clearing it falls back to the antenna. */
export async function setSimFile(file: MockLink["file"]) {
  const wasRunning = get().continuous;
  if (file?.s12 && file.s22 && link instanceof MockLink) await connectSimulator("two-port");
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
  if (link instanceof MockLink || link instanceof TwoPortDemoLink) { link.file = file; link.dut = dut; }
  if (wasRunning && !get().continuous) void startContinuous();
  else restartIfRunning();
}

/* ------------------------------------------------------------------ device settings */

export async function applyDeviceSettings(driver: LiteVNA | NanoVNA | LibreVNA | null = vna) {
  if (!driver) return;
  const s = get();
  if (s.segmentedSweep && s.deviceCal) {
    set({ deviceCal: false });
    log(tr("Device calibration disabled in segmented sweep mode"));
  }
  const deviceCal = get().deviceCal && !get().segmentedSweep;
  try {
    if (driver instanceof LibreVNA) {
      const libreIfbw = await driver.setIfbw(s.libreIfbw);
      const librePower = await driver.setPower(s.librePower);
      if (vna === driver) set({ libreIfbw, librePower });
    } else if (driver instanceof NanoVNA) {
      await driver.setPower({ hf: s.power });
      await driver.setDataMode(deviceCal ? DATA_MODE.DEVICE_CAL : DATA_MODE.USB);
    } else {
      await driver.setAverage(s.ifAverage);
      await driver.setPower({ hf: s.powerHf, lf: s.powerLf });
      await driver.setChannels(s.channelsMode);
      await driver.setDataMode(deviceCal ? DATA_MODE.DEVICE_CAL : DATA_MODE.USB);
    }
  } catch (e) { log(tr("Device settings: {0}", errMsg(e)), "error"); }
}

/** Abort the in-progress sweep so a device command isn't sent while the device is sweeping. */
function pauseSweep() {
  if (get().running) abort?.abort();
}

export async function setLibreIfbw(hz: number) {
  if (!(vna instanceof LibreVNA)) return;
  const device = vna;
  pauseSweep();
  try {
    const libreIfbw = await device.setIfbw(hz);
    if (vna === device) set({ libreIfbw });
  } catch (e) { log(tr("Device settings: {0}", errMsg(e)), "error"); }
}

export async function setLibrePower(dbm: number) {
  if (!(vna instanceof LibreVNA)) return;
  const device = vna;
  pauseSweep();
  try {
    const librePower = await device.setPower(dbm);
    if (vna === device) set({ librePower });
  } catch (e) { log(tr("Device settings: {0}", errMsg(e)), "error"); }
}

export async function setIfAverage(n: number) {
  set({ ifAverage: n });
  pauseSweep();
  if (vna && !(vna instanceof LibreVNA)) await vna.setAverage(n).catch((e) => log(errMsg(e), "error"));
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
  if (vna && !(vna instanceof LibreVNA)) await vna.setPower(p).catch((e) => log(errMsg(e), "error"));
}
export async function setNanoPower(n: number) {
  set({ power: n });
  pauseSweep();
  if (vna && !(vna instanceof LibreVNA)) await vna.setPower({ hf: n }).catch((e) => log(errMsg(e), "error"));
}
export async function setChannelsMode(mode: number) {
  set({ channelsMode: mode });
  pauseSweep();
  if (vna && !(vna instanceof LibreVNA)) await vna.setChannels(mode).catch((e) => log(errMsg(e), "error"));
}
export async function setDeviceCal(on: boolean) {
  if (on && get().segmentedSweep) {
    log(tr("Device calibration cannot be used in segmented sweep mode. The device's calibration would be interpolated across the segments. Turn off segmented sweep first."), "error");
    return;
  }
  set({ deviceCal: on });
  pauseSweep();
  if (vna && !(vna instanceof LibreVNA)) await vna.setDataMode(on ? DATA_MODE.DEVICE_CAL : DATA_MODE.USB).catch((e) => log(errMsg(e), "error"));
  log(on ? tr("Using the calibration stored in the device (data mode 3).") : tr("Using raw data (data mode 0)."));
}

/**
 * An app calibration only corrects raw data: while the device applies its own calibration the
 * terms are ignored. Applying a calibration therefore has to switch the device one off first.
 */
async function requireRawDeviceData() {
  if (!get().deviceCal) return;
  log(tr("Device calibration switched off: the app calibration needs raw data."));
  await setDeviceCal(false);
}

export async function readVbat(quiet = false) {
  const device = vna;
  if (!device || device instanceof LibreVNA) return;
  try {
    const v = await device.readVbat();
    if (vna !== device) return;
    set({ vbat: v });
    if (!quiet) log(tr("Battery: {0} V", v.toFixed(3)));
  } catch (e) { if (!quiet) log(tr("Battery: {0}", errMsg(e)), "error"); }
}

export async function syncClock() {
  if (!vna || vna instanceof LibreVNA) return;
  try { await vna.setTime(); log(tr("Device clock set to {0}.", new Date().toLocaleString())); }
  catch (e) { log(tr("Clock: {0}", errMsg(e)), "error"); }
}

export async function screenshot() {
  const device = vna;
  if (!device || device instanceof LibreVNA) return;
  const wasRunning = get().continuous;
  if (wasRunning) stop();
  try {
    log(tr("Capturing device screen…"));
    const shot = await device.screenshot();
    if (vna !== device) return;
    const cv = document.createElement("canvas");
    cv.width = shot.width; cv.height = shot.height;
    cv.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(shot.rgba), shot.width, shot.height), 0, 0);
    set({ screenshot: { width: shot.width, height: shot.height, url: cv.toDataURL("image/png") } });
    log(tr("Screenshot {0}×{1}", shot.width, shot.height));
  } catch (e) { log(tr("Screenshot: {0}", errMsg(e)), "error"); }
  // The stop is asynchronous: restart only once the sweep loop has actually wound down.
  if (wasRunning && vna === device) {
    while (vna === device && get().running) await sleep(20);
    if (vna === device) void startContinuous();
  }
}

export function getStats() { return vna?.stats ?? null; }

/** Switch custom segmented sweep mode on/off. Enabling adds the first band when the list is
 * empty and turns device calibration off (its error terms belong to the normal sweep grid and
 * would be interpolated across segments); turning it off keeps the bands. */
export function setSegmentedSweep(on: boolean) {
  const s = get();
  if (s.segmentedSweep === on) return;
  if (on) {
    set({ segmentedSweep: true, ...(s.segments.length ? {} : { segments: [defaultSegment(s)] }) });
    if (get().deviceCal) {
      set({ deviceCal: false });
      log(tr("Device calibration disabled in segmented sweep mode"));
      void applyDeviceSettings();
    }
  } else {
    set({ segmentedSweep: false });
  }
  restartIfRunning();
}

/** The refusal message for a calibration-related capture while the custom segmented plan
 * has a gap (or is invalid); null when the capture may start. */
function gapCaptureMessage(): string | null {
  const s = get();
  if (!s.segmentedSweep) return null;
  try {
    const plan = segmentPlan(s);
    if (!planHasGaps(plan)) return null;
  } catch (e) {
    if (e instanceof SweepPlanError) return planErrorText(tr, e);
    throw e;
  }
  return tr("Calibration cannot be captured across a gap between sweep segments. Close the gaps or use a normal sweep to calibrate.");
}

/* ------------------------------------------------------------------ sweeping */

/** Minimum spacing between in-progress repaints; the same cadence RustVNA uses for its partial events. */
const PARTIAL_PAINT_MS = 60;

/** Run every device pass of a sweep plan, joining shared boundaries and applying `take`. */
async function runSweepPlan(device: LiteVNA | NanoVNA | LibreVNA, plan: SweepPlan, options: {
  signal: AbortSignal;
  onProgress?: (p: number) => void;
  onPartial?: (points: SweepPoint[]) => void;
}): Promise<SweepPoint[]> {
  const total = plan.totalPoints;
  const joined: SweepPoint[] = [];
  for (const pass of plan.passes) {
    const skip = pass.skipFirst && joined.length > 0;
    const start = skip ? joined[joined.length - 1].f : pass.start;
    const effective = Math.max(0, pass.points - (skip ? 1 : 0));
    const doneBefore = joined.length;
    const trimmed = (pts: SweepPoint[]) => {
      const a = skip ? 1 : 0;
      const b = pass.take > 0 ? Math.min(pts.length, a + pass.take) : pts.length;
      return b > a ? pts.slice(a, b) : [];
    };
    // A contiguous pass starts where the previous one actually ended: the LiteVNA rounds
    // start and step to whole Hz, so the last sample of a pass can sit a few Hz away from
    // its nominal stop and the next pass must start from that sample.
    const segment = { start, stop: pass.stop, points: pass.points };
    const samples = await device.sweepSegments([segment], {
      signal: options.signal,
      onProgress: (p) => options.onProgress?.((doneBefore + p * effective) / Math.max(1, total)),
      onPartial: (pts) => {
        if (!options.onPartial) return;
        const merged = joined.concat(trimmed(pts));
        // The final trace arrives through the sweep result; do not paint it as a partial too.
        if (merged.length > joined.length && merged.length < total) options.onPartial(merged);
      },
    });
    joined.push(...trimmed(samples));
  }
  if (joined.length !== total) throw new Error(tr("Sweep incomplete: received {0} of {1} points.", joined.length, total));
  return joined;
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

/** Acquire one (or `swAverage`) sweeps of the current plan. Returns the trace and the custom
 * segmented bands that produced it (empty for a normal sweep). */
async function acquire(showPartial = false): Promise<{ points: SweepPoint[]; dataPlan: SweepSegment[] }> {
  const device = vna;
  if (!device) throw new Error(tr("Not connected."));
  const plan = currentSweepPlan(get());
  const customSegments: SweepSegment[] = get().segmentedSweep ? plan.segments : [];
  const count = Math.max(1, get().swAverage);
  const operation = new AbortController();
  abort = operation;
  let acc: SweepPoint[] | null = null;
  let total = 0;
  let lastPaint = -Infinity;
  /** A snapshot that already covers the whole sweep, held back until the final result is set. */
  let completePartial: SweepPoint[] | null = null;
  const previous = get().raw;
  const start = plan.start, stop = plan.stop;
  const expectedPoints = plan.totalPoints;
  const previousGrid = previous.length === expectedPoints && previous[0].f === start && previous.at(-1)?.f === stop ? previous : [];
  const paint = (pts: SweepPoint[]) => {
    const reusable = previousGrid.length && pts.every((p, i) => p.f === previousGrid[i]?.f);
    set({ raw: reusable ? mergePartial(previousGrid, pts) : pts, dataPlan: customSegments });
    recompute();
  };
  const onPartial = (pts: SweepPoint[]) => {
    const now = performance.now();
    if (vna !== device || operation.signal.aborted || get().frozen || now - lastPaint < PARTIAL_PAINT_MS) return;
    // A snapshot that already covers the whole sweep is about to be replaced by the final result,
    // so repainting it would only redo the calibration and marker work for nothing.
    if (pts.length >= expectedPoints) { completePartial = pts; return; }
    lastPaint = now;
    paint(pts);
  };
  try {
    for (let k = 0; k < count; k++) {
      const samples = await runSweepPlan(device, plan, {
        signal: operation.signal,
        onProgress: (p) => {
          if (vna === device && !operation.signal.aborted) set({ progress: (k + p) / count });
        },
        onPartial: showPartial && k === 0 ? onPartial : undefined,
      });
      if (vna !== device || operation.signal.aborted) throw new AbortError();
      if (!acc || acc.length !== samples.length || samples.some((p, i) => p.f !== acc![i].f)) {
        acc = samples.map((p) => ({ ...p }));
        total = 1;
      } else {
        samples.forEach((p, i) => {
          const sum = acc![i];
          sum.s11 = C.add(sum.s11, p.s11);
          sum.s21 = C.add(sum.s21, p.s21);
          sum.s12 = sum.s12 && p.s12 ? C.add(sum.s12, p.s12) : undefined;
          sum.s22 = sum.s22 && p.s22 ? C.add(sum.s22, p.s22) : undefined;
        });
        total++;
      }
    }
    if (total > 1) for (const p of acc!) {
      p.s11 = C.scale(p.s11, 1 / total);
      p.s21 = C.scale(p.s21, 1 / total);
      if (p.s12) p.s12 = C.scale(p.s12, 1 / total);
      if (p.s22) p.s22 = C.scale(p.s22, 1 / total);
    }
    return { points: acc!, dataPlan: customSegments };
  } catch (e) {
    // Abandoned before the final result was set: show the completed snapshot we held back.
    if (completePartial && vna === device && !get().frozen) paint(completePartial);
    throw e;
  } finally {
    if (abort === operation) abort = null;
  }
}

async function sweepCycle() {
  const t0 = performance.now();
  const { points: raw, dataPlan } = await acquire(true);
  if (get().frozen) return;
  set((s) => ({ raw, dataPlan, sweepCount: s.sweepCount + 1, lastSweepMs: performance.now() - t0, progress: 1 }));
  // A processing failure (damaged calibration, malformed trace) is not a link failure: report it and
  // keep sweeping instead of dropping a healthy connection after three tries.
  try { recompute(); } catch (e) { log(tr("Processing failed: {0}", errMsg(e)), "error"); }
  if (get().autoSave) await autoSaveSweep();
}

export async function sweepOnce() {
  const device = vna;
  if (!device || get().running || get().bootloader || get().flashing) return;
  set({ running: true, progress: 0 });
  try {
    if (device instanceof LiteVNA) await device.enterUsbMode();
    if (vna === device) await sweepCycle();
  } catch (e) {
    if (vna === device && !(e instanceof AbortError)) {
      if (e instanceof SweepPlanError) log(planErrorText(tr, e), "error");
      else log(tr("Sweep failed: {0}", errMsg(e)), "error");
    }
  } finally {
    if (vna === device) {
      if (device instanceof LibreVNA) await device.stop().catch(() => undefined);
      else if (device instanceof LiteVNA && !isSimulator()) await device.exitUsbMode().catch(() => undefined);
      if (vna === device) set({ running: false });
    }
  }
}

export async function startContinuous() {
  const device = vna;
  if (!device || get().running || get().bootloader || get().flashing) return;
  set({ running: true, continuous: true, progress: 0 });
  if (device instanceof NanoVNA) await device.pause().catch(() => undefined);
  else if (device instanceof LiteVNA) await device.enterUsbMode().catch(() => undefined);
  let failures = 0;
  while (get().continuous && vna === device) {
    try { await sweepCycle(); failures = 0; }
    catch (e) {
      if (vna !== device || !get().continuous) break;
      if (e instanceof AbortError) continue;
      if (e instanceof SweepPlanError) {
        log(planErrorText(tr, e), "error");
        set({ continuous: false });
        break;
      }
      log(tr("Sweep failed: {0}", errMsg(e)), "error");
      if (++failures === 3) {
        if (link) connectionLost(link);
        break;
      }
      await sleep(100);
    }
    await sleep(0);
  }
  if (vna === device) set({ running: false, continuous: false });
}

export function stop() {
  set({ continuous: false });
  // An explicit stop also cancels a pending "resume after reconnect": the user said stop.
  resumeAfterReconnect = false;
  abort?.abort();
  if (link instanceof MockLink) return;
  if (vna instanceof LibreVNA) void vna.stop().catch(() => undefined);
  else if (vna instanceof NanoVNA) void vna.resume().catch(() => undefined);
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

function fourPoints(samples: SweepPoint[]): FourPoint[] {
  return samples.map((p) => {
    if (!p.s12 || !p.s22) throw new Error(tr("This sweep is missing reverse S-parameters."));
    return { ...p, s12: p.s12, s22: p.s22 };
  });
}

export const isTwoPortVNA = () => isLibreVNA();

export async function measureStandard(std: Standard, port: 1 | 2 = 1) {
  const device = vna;
  if (!device) { log(tr("Connect a device (or the simulator) first."), "error"); return; }
  const refusal = gapCaptureMessage();
  if (refusal) { log(refusal, "error"); return; }
  if (get().running && !get().continuous) return;
  const wasRunning = get().continuous;
  const wasDeviceCal = get().deviceCal;
  const twoPort = device instanceof LibreVNA;
  stop();
  while (vna === device && get().running) await sleep(20);
  if (vna !== device) return;
  if (link instanceof MockLink) link.dut = std;
  const demo = link instanceof TwoPortDemoLink ? link : null;
  if (demo) demo.standard = { name: std, port };
  set({ running: true, progress: 0 });
  try {
    if (wasDeviceCal) await setDeviceCal(false);
    // stop() hands a LiteVNA back to its own screen; the host has to take it over again.
    if (device instanceof LiteVNA) await device.enterUsbMode().catch((e) => log(tr("Device settings: {0}", errMsg(e)), "error"));
    if (vna !== device) return;
    log(tr("Measuring {0}…", tr(std.toUpperCase())));
    const { points: d } = await acquire();
    const freqs = d.map((p) => p.f);
    const full = twoPort ? fourPoints(d) : null;
    set((s) => {
      const same = s.calWork.freqs && s.calWork.freqs.length === freqs.length && s.calWork.freqs.every((f, i) => f === freqs[i]);
      const base = same ? s.calWork : { freqs, meas: {}, thru11: null };
      if (full) {
        const key = port === 2 && (std === "open" || std === "short" || std === "load") ? `${std}2` as const : std;
        return { calWork: { ...base, freqs, full: { ...("full" in base ? base.full : undefined), [key]: full } } };
      }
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
    if (demo) demo.standard = null;
    if (vna === device && device instanceof LibreVNA) await device.stop().catch(() => undefined);
    if (vna === device) {
      set({ running: false });
      if (link instanceof MockLink) link.dut = get().simDut;
      if (wasDeviceCal) void setDeviceCal(true);
    }
  }
  if (wasRunning && vna === device) void startContinuous();
}

/** Measure an open/short and set the S11 port extension from its unwrapped phase slope (LibreVNA algorithm). */
export async function measurePortExtension(standard: "open" | "short", port: 1 | 2 = 1) {
  const device = vna;
  if (!device) { log(tr("Connect a device (or the simulator) first."), "error"); return; }
  const refusal = gapCaptureMessage();
  if (refusal) { log(refusal, "error"); return; }
  if (get().running && !get().continuous) return;
  const wasRunning = get().continuous;
  stop();
  while (vna === device && get().running) await sleep(20);
  if (vna !== device) return;
  const demo = link instanceof TwoPortDemoLink ? link : null;
  set({ running: true, progress: 0 });
  try {
    if (link instanceof MockLink) link.dut = standard;
    if (demo) demo.standard = { name: standard, port };
    // stop() hands a LiteVNA back to its own screen; the host has to take it over again.
    if (device instanceof LiteVNA) await device.enterUsbMode().catch((e) => log(tr("Device settings: {0}", errMsg(e)), "error"));
    if (vna !== device) return;
    log(tr("Measuring {0} for port extension…", tr(standard.toUpperCase())));
    const { points: d } = await acquire();
    // Apply the active calibration (device or software) but not the current S11 port extension (which we are recomputing).
    const terms = get().calEnabled && !get().deviceCal ? get().terms : null;
    const clear = port === 1 ? { s11Delay: 0, s11DcLossDb: 0, s11LossDb: 0, s11LossFreq: 0 }
      : { s22Delay: 0, s22DcLossDb: 0, s22LossDb: 0, s22LossFreq: 0 };
    const cal = applyCalibration(d, terms, { ...get().correction, ...clear });
    const freqs = cal.map((p) => p.f);
    const reflected = port === 1 ? cal.map((p) => p.s11) : fourPoints(cal).map((p) => p.s22);
    const r = portExtensionMeasure(reflected, freqs);
    const patch = port === 1 ? { s11Delay: r.delay, s11DcLossDb: r.dcLossDb, s11LossDb: r.lossDb, s11LossFreq: r.lossFreq }
      : { s22Delay: r.delay, s22DcLossDb: r.dcLossDb, s22LossDb: r.lossDb, s22LossFreq: r.lossFreq };
    set({ correction: { ...get().correction, ...patch } });
    recompute();
    log(`${port === 1 ? "S11" : "S22"} · ${tr("Port extension / electrical delay")} · ${si(r.delay, "s")} · ${r.dcLossDb.toFixed(2)} dB · ${r.lossDb.toFixed(2)} dB`);
  } catch (e) {
    if (!(e instanceof AbortError)) log(tr("Port extension measurement failed: {0}", errMsg(e)), "error");
  } finally {
    if (demo) demo.standard = null;
    if (vna === device && device instanceof LibreVNA) await device.stop().catch(() => undefined);
    if (vna === device) {
      set({ running: false });
      if (link instanceof MockLink) link.dut = get().simDut;
    }
  }
  if (wasRunning && vna === device) void startContinuous();
}

function makeTwoPortCal(
  name: string, kit: CalData["kit"], freqs: number[], full: NonNullable<ReturnType<typeof get>["calWork"]["full"]>,
  known?: { p1: StandardGammas; p2: StandardGammas; thru?: FourPoint[] },
): CalData {
  const { open, short, load, open2, short2, load2, thru, isolation } = full;
  const cal: CalData = { name, created: new Date().toISOString(), freqs, kit, enhancedResponse: false };
  if (open && short && load) {
    cal.open = open.map((p) => p.s11);
    cal.short = short.map((p) => p.s11);
    cal.load = load.map((p) => p.s11);
    cal.stdRefl = known?.p1;
  }
  if (open2 && short2 && load2) {
    cal.port2 = { open: open2.map((p) => p.s22), short: short2.map((p) => p.s22), load: load2.map((p) => p.s22), stdRefl: known?.p2 };
  }
  if (!cal.open && !cal.port2) throw new Error(tr("Measure OPEN, SHORT and LOAD on at least one port."));
  if (open && short && load && open2 && short2 && load2 && thru) {
    const gammas = {
      open: freqs.map((f) => kitGamma(kit, "open", f)),
      short: freqs.map((f) => kitGamma(kit, "short", f)),
      load: freqs.map((f) => kitGamma(kit, "load", f)),
    };
    const thruTrue = known?.thru ?? freqs.map((f) => {
      const delay = kit.thru.delayPs * 1e-12;
      const attenuation = Math.exp(-kit.thru.loss * 1e9 * delay * Math.sqrt(f / 1e9) / 50);
      const transmission = C.polar(attenuation, -2 * Math.PI * f * delay);
      return { f, s11: [0, 0], s21: transmission, s12: transmission, s22: [0, 0] } satisfies FourPoint;
    });
    cal.twelveTerm = solveTwelveTerm({ openP1: open, shortP1: short, loadP1: load, openP2: open2, shortP2: short2, loadP2: load2,
      thru, isolation, gammas: known?.p1 ?? gammas, gammasP2: known?.p2, thruTrue });
  }
  return cal;
}

export async function finishCalibration(name = `Cal ${new Date().toLocaleString()}`) {
  const s = get();
  const w = s.calWork;
  if (!w.freqs) { log(tr("Measure the standards first."), "error"); return; }
  if (w.full) {
    try {
      const cal = makeTwoPortCal(name, s.kit, w.freqs, w.full);
      await requireRawDeviceData();
      setCalibration(cal);
      log(tr("Calibration applied: {0}{1}.", cal.twelveTerm ? "S11, S21, S12, S22" : cal.open && cal.port2 ? "S11, S22" : cal.open ? "S11" : "S22", ""));
    } catch (e) { log(errMsg(e), "error"); }
    return;
  }
  const m = w.meas;
  const hasSol = m.open && m.short && m.load;
  if (!hasSol && !m.open && !m.short && !m.thru) { log(tr("Measure at least OPEN, SHORT and LOAD (or THRU)."), "error"); return; }
  const cal: CalData = {
    name, created: new Date().toISOString(), freqs: w.freqs, kit: s.kit, enhancedResponse: s.enhancedResponse && !!hasSol && !!m.thru,
    open: m.open, short: m.short, load: m.load, isolation: m.isolation, thru: m.thru, thru11: w.thru11 ?? undefined,
  };
  await requireRawDeviceData();
  setCalibration(cal);
  log(tr("Calibration applied: {0}{1}.", Object.keys(m).map((k) => tr(k.toUpperCase())).join(", "), cal.enhancedResponse ? ` + ${tr("enhanced response")}` : ""));
}

const LEGACY_ACTIVE_CAL = "webvna.activecal";
const CAL_PREFIX = "webvna.cal.";
const currentFamily = () => get().activeFamily ?? get().lastFamily;

function migrateLegacyCalibration(family: NonNullable<ReturnType<typeof currentFamily>>, profiles: Record<string, string>) {
  try {
    const legacyCalKeys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith(CAL_PREFIX)) continue;
      legacyCalKeys.push(key);
    }
    // Only rewrite the profile store when there was something to migrate.
    if (legacyCalKeys.length) {
      for (const key of legacyCalKeys) {
        const name = key.slice(CAL_PREFIX.length);
        const value = localStorage.getItem(key);
        // `in` would also match inherited names like "constructor" and silently drop the slot.
        if (value != null && !Object.hasOwn(profiles, name)) profiles[name] = value;
        localStorage.removeItem(key);
      }
      writeProfiles(family, profiles);
    }
    const legacy = localStorage.getItem(LEGACY_ACTIVE_CAL);
    if (legacy) {
      if (!readActiveProfile(family)) {
        try { writeActiveProfile(family, parseCal(legacy)); } catch { /* malformed legacy calibration */ }
      }
      localStorage.removeItem(LEGACY_ACTIVE_CAL);
    }
  } catch { /* malformed legacy calibration or unavailable storage */ }
}

export function setCalibration(cal: CalData | null) {
  set({ cal, terms: cal ? computeErrorTerms(cal) : null, calEnabled: true });
  const family = currentFamily();
  if (family && !writeActiveProfile(family, cal)) log(tr("Couldn't save the calibration in this browser (storage full)."), "error");
  recompute();
}

/** Restore the calibration associated with the last recognized hardware family. */
export function restoreActiveCal() {
  const family = currentFamily();
  if (!family) return;
  const cal = readActiveProfile(family);
  if (!cal) return;
  try {
    set({ cal, terms: computeErrorTerms(cal), calInterp: false });
    log(tr("Restored calibration: {0}", cal.name));
  } catch { /* ignore malformed profile */ }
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
  if (!c || !c.freqs.length) return;
  // Clamp to what the connected device can actually do, otherwise the sweep is rejected outright.
  const info = get().info;
  const minHz = info?.minHz ?? 0, maxHz = info?.maxHz ?? Infinity;
  set({
    start: Math.max(minHz, c.freqs[0]),
    stop: Math.min(maxHz, c.freqs[c.freqs.length - 1]),
    points: Math.max(2, Math.min(c.freqs.length, normalPointLimit(get()))),
    sweepMode: "linear",
  });
  restartIfRunning();
}

export function listCalSlots(): string[] {
  const family = currentFamily();
  return family ? Object.keys(readProfiles(family)).sort() : [];
}
export function saveCalSlot(name: string) {
  const c = get().cal;
  const family = currentFamily();
  if (!c) { log(tr("No calibration to save."), "error"); return; }
  if (!family) { log(tr("Connect a supported device before saving a calibration."), "error"); return; }
  const trimmed = name.trim();
  if (!trimmed || trimmed === "__proto__") { log(tr("Choose a name for the calibration."), "error"); return; }
  const profiles = readProfiles(family);
  profiles[trimmed] = serializeCal({ ...c, name: trimmed });
  if (!writeProfiles(family, profiles)) { log(tr("Couldn't save the calibration in this browser (storage full)."), "error"); return; }
  log(tr("Calibration saved as \"{0}\".", trimmed));
}
export async function loadCalSlot(name: string) {
  const family = currentFamily();
  if (!family) return;
  try {
    const t = readProfiles(family)[name];
    if (!t) return;
    const cal = parseCal(t);
    await requireRawDeviceData();
    set({ kit: cal.kit, enhancedResponse: cal.enhancedResponse });
    setCalibration(cal);
    log(tr("Calibration \"{0}\" loaded.", name));
  } catch (e) { log(tr("Couldn't load calibration: {0}", errMsg(e)), "error"); }
}
export function deleteCalSlot(name: string) {
  const family = currentFamily();
  if (!family) return;
  const profiles = readProfiles(family);
  delete profiles[name];
  writeProfiles(family, profiles);
}
export function clearCalibrationProfiles(family = currentFamily()) {
  if (!family) return;
  writeProfiles(family, {});
  writeActiveProfile(family, null);
  if (currentFamily() === family) { set({ cal: null, terms: null }); recompute(); }
}

/** Clear the active calibration of the device family on screen and persist it (first click of
 * "Reset all settings"); the saved slots are kept for the second click. */
export function clearActiveCalibration() {
  const family = currentFamily();
  if (family) writeActiveProfile(family, null);
  set({ cal: null, terms: null, calInterp: false });
  recompute();
}

/** Erase this family's saved calibration slots (second click of "Reset all settings"). The
 * active calibration was already cleared by resetSettings + clearActiveCalibration. */
export function clearSavedCalibrations(family = currentFamily()) {
  if (!family) return;
  writeProfiles(family, {});
  log(tr("Saved calibrations erased"));
}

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
    await requireRawDeviceData();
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
  log(tr("Download requested: {0}", name));
}

function touchstoneComment(): string {
  const { info, cal, calEnabled, deviceCal } = get();
  const source = info ? `${info.model}${isSimulator() ? " (simulated)" : ""}, firmware ${info.fwMajor}.${info.fwMinor}, protocol ${info.protocol}` : "offline data";
  return `WebVNA ${__APP_VERSION__}, ${source}, ${deviceCal || (cal && calEnabled) ? "calibrated" : "raw"}`;
}

const stamp = () => new Date().toISOString().replace(/[:T]/g, "-").slice(0, 19);

export function exportData(kind: "s1p" | "s2p" | "csv", fmt: "RI" | "MA" | "DB" = "RI") {
  const d = get().data;
  if (!d.length) { log(tr("Nothing to export yet: sweep first."), "error"); return; }
  const name = `${get().autoSaveName || "webvna"}-${stamp()}.${kind}`;
  download(name, kind === "csv" ? writeCsv(d) : writeTouchstone(d, kind === "s1p" ? 1 : 2, touchstoneComment(), fmt));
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
  const family = currentFamily();
  const calibrations = family ? readProfiles(family) : {};
  const activeCal = family ? readActiveProfile(family) : null;
  const doc = { version: 2, family, settings, calibrations, activeCal };
  download(`webvna-settings-${stamp()}.json`, JSON.stringify(doc, null, 2), "application/json");
  log(tr("Settings exported."));
}

export async function importSettings(file: File) {
  try {
    const doc = JSON.parse(await file.text()) as { version?: number; family?: string | null; settings?: Record<string, unknown>; calibrations?: Record<string, unknown>; activeCal?: unknown };
    if (!doc || typeof doc !== "object" || Array.isArray(doc)) throw new Error("Invalid settings file.");
    const s = doc.settings && typeof doc.settings === "object" ? doc.settings : undefined;
    if (s) applySettings(s);
    if (get().segmentedSweep && get().deviceCal) {
      set({ deviceCal: false });
      log(tr("Device calibration disabled in segmented sweep mode"));
    }
    {
      const limit = normalPointLimit(get());
      if (get().points > limit) set({ points: limit });
    }
    const fileFamily = familyForModel(doc.family ?? null);
    const targetFamily = fileFamily ?? currentFamily();
    const calibrations = doc.calibrations && typeof doc.calibrations === "object" ? doc.calibrations : {};
    if (targetFamily) {
      const existing = readProfiles(targetFamily);
      for (const [name, value] of Object.entries(calibrations)) {
        if (typeof value === "string") existing[name] = value;
        else if (value && typeof value === "object") existing[name] = JSON.stringify(value);
      }
      writeProfiles(targetFamily, existing);
    }
    // Only adopt the file's active calibration when it belongs to the family in use; otherwise a
    // LiteVNA file would overwrite the calibration of the nanoVNA that is currently connected.
    if (doc.activeCal != null && (!fileFamily || fileFamily === currentFamily())) {
      const cal = parseCal(typeof doc.activeCal === "string" ? doc.activeCal : JSON.stringify(doc.activeCal));
      await requireRawDeviceData();
      set({ kit: cal.kit, enhancedResponse: cal.enhancedResponse });
      setCalibration(cal);
    }
    // setCalibration forces calEnabled = true; restore the saved flag.
    if (s && "calEnabled" in s) { set({ calEnabled: !!s.calEnabled }); recompute(); }
    // applySettings writes traces/charts verbatim; re-derive the layout so the grid stays consistent.
    setChartLayout(get().chartLayout);
    await applyDeviceSettings();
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
    // An unplugged LibreCAL must drop out of the UI instead of looking connected forever.
    l.onClose = () => { if (libreCalLink === l) { libreCal = null; libreCalLink = null; log(tr("The LibreCAL was disconnected."), "error"); } };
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
    l.onClose = () => { if (libreCalLink === l) { libreCal = null; libreCalLink = null; log(tr("The LibreCAL was disconnected."), "error"); } };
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
  const lc = libreCal, device = vna;
  if (!lc) throw new Error(tr("Connect the LibreCAL first."));
  if (!device) throw new Error(tr("Connect the VNA first."));
  const p1 = portMap.port1, p2 = portMap.port2;
  if (p1 === p2 || ![1, 2, 3, 4].includes(p1) || ![1, 2, 3, 4].includes(p2)) throw new Error(tr("Choose two different LibreCAL ports."));
  const refusal = gapCaptureMessage();
  if (refusal) { log(refusal, "error"); throw new Error(refusal); }
  const wasRunning = get().continuous;
  const ensureSession = () => { if (vna !== device || libreCal !== lc) throw new Error(tr("The device was disconnected.")); };
  const sweepStandard = async () => {
    ensureSession();
    if (device instanceof LibreVNA) await device.stop();
    // stop() hands a LiteVNA back to its own screen; the host has to take it over again.
    else if (device instanceof LiteVNA) await device.enterUsbMode().catch((e) => log(tr("Device settings: {0}", errMsg(e)), "error"));
    ensureSession();
    return (await acquire()).points;
  };
  // Everything from here on has to run inside the try: the LibreCAL ports must be reset even when
  // the VNA drops out half way, otherwise the module stays connected to a standard.
  try {
    stop();
    while (vna === device && get().running) await sleep(20);
    ensureSession();
    if (get().deviceCal) await setDeviceCal(false);
    ensureSession();
    set({ running: true, progress: 0 });
    // Electronic calibration uses the module's SOL and THROUGH coefficients. Isolation is skipped.
    const standards: LibreCalStandard[] = ["OPEN", "SHORT", "LOAD"];
    if (isTwoPortVNA()) {
      const full: NonNullable<ReturnType<typeof get>["calWork"]["full"]> = {};
      const known: { p1: StandardGammas; p2: StandardGammas; thru?: FourPoint[] } = {
        p1: { open: [], short: [], load: [] }, p2: { open: [], short: [], load: [] },
      };
      let freqs: number[] = [];
      let completed = 0;
      for (const [port, source] of [[1, p1], [2, p2]] as const) {
        for (const standard of ["open", "short", "load"] as const) {
          onProgress(completed++ / 8, `${tr(port === 1 ? "Port 1" : "Port 2")} · ${tr(standard.toUpperCase())}`);
          await lc.setPort(source, standard.toUpperCase() as LibreCalStandard);
          await sleep(180);
          const samples = fourPoints(await sweepStandard());
          if (freqs.length && (freqs.length !== samples.length || samples.some((p, i) => p.f !== freqs[i]))) {
            throw new Error(tr("The sweep settings changed since the first standard was measured; measuring again starts a new set."));
          }
          freqs = samples.map((p) => p.f);
          const coeff = await lc.getCoefficients(setName, ecalCoeffName(standard.toUpperCase() as LibreCalStandard, source));
          full[port === 1 ? standard : `${standard}2` as const] = samples;
          (port === 1 ? known.p1 : known.p2)[standard] = freqs.map((f) => interpS(coeff.freqs, coeff.s11, f));
        }
      }
      onProgress(6 / 8, tr("THROUGH"));
      await lc.setPort(p1, "THROUGH", p2);
      await sleep(180);
      full.thru = fourPoints(await sweepStandard());
      if (freqs.length !== full.thru.length || full.thru.some((p, i) => p.f !== freqs[i])) {
        throw new Error(tr("The sweep settings changed since the first standard was measured; measuring again starts a new set."));
      }
      const coeff = await lc.getThroughCoefficients(setName, p1, p2);
      if (!coeff.s12.length || !coeff.s22.length || !coeff.s21.length) throw new Error(tr("This sweep is missing reverse S-parameters."));
      known.thru = freqs.map((f) => ({ f, s11: interpS(coeff.freqs, coeff.s11, f), s21: interpS(coeff.freqs, coeff.s21, f),
        s12: interpS(coeff.freqs, coeff.s12, f), s22: interpS(coeff.freqs, coeff.s22, f) }));
      ensureSession();
      onProgress(1, tr("Apply"));
      setCalibration(makeTwoPortCal(`ECAL ${setName}`, get().kit, freqs, full, known));
      log(tr("Electronic calibration applied ({0}).", setName));
      return;
    }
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
      await sleep(180); // let the switch settle
      const d = await sweepStandard();
      if (freqs && (freqs.length !== d.length || d.some((p, i) => p.f !== freqs![i]))) {
        throw new Error(tr("The sweep settings changed since the first standard was measured; measuring again starts a new set."));
      }
      freqs = d.map((p) => p.f);
      meas[std.toLowerCase()] = d.map((p) => p.s11);
      const coeff = await lc.getCoefficients(setName, ecalCoeffName(std, p1));
      refl[std.toLowerCase()] = freqs.map((f) => interpS(coeff.freqs, coeff.s11, f));
    }
    // THROUGH (S21): connects LibreCAL port p1 to port p2.
    if (get().channelsMode !== 1) {
      onProgress(standards.length / total, tr("THROUGH"));
      await lc.setPort(p1, "THROUGH", p2);
      await sleep(180);
      const d = await sweepStandard();
      if (freqs && (freqs.length !== d.length || d.some((p, i) => p.f !== freqs![i]))) {
        throw new Error(tr("The sweep settings changed since the first standard was measured; measuring again starts a new set."));
      }
      thru = d.map((p) => p.s21);
      thru11 = d.map((p) => p.s11);
      const coeff = await lc.getThroughCoefficients(setName, p1, p2);
      stdThru = d.map((p) => interpS(coeff.freqs, coeff.s21, p.f));
    }
    ensureSession();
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
    if (vna === device && device instanceof LibreVNA) await device.stop().catch(() => undefined);
    await lc.reset().catch(() => undefined);
    if (vna === device) {
      set({ running: false });
      if (wasRunning) void startContinuous();
    }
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
