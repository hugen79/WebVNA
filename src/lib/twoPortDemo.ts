import { C, type Complex } from "./complex";
import { LinkBase } from "./links";
import { LibreVNA } from "./librevna";
import { encodeFrame, LIBREVNA_PROTOCOL, LibreVNAFrameReader } from "./librevna-protocol";
import { dutS, type Dut, type SimFile } from "./mock";

const descriptors = [0x01, 0x02, 0x13, 0x21, 0x22, 0x33];
const zero: Complex = [0, 0];
const one: Complex = [1, 0];

/** Simulate the four-channel USB data stream, including multiple sweeps under one configuration. */
export class TwoPortDemoLink extends LinkBase {
  kind = "Simulator";
  dut: Dut = "filter";
  file: SimFile | null = null;
  standard: { name: Dut; port: 1 | 2 } | null = null;
  private frames = new LibreVNAFrameReader();
  private timer: ReturnType<typeof setInterval> | undefined;
  private sweepConfig: { start: number; end: number; points: number; standby: boolean } | null = null;

  private info(): Uint8Array {
    const bytes = new Uint8Array(57);
    const d = new DataView(bytes.buffer);
    d.setUint16(0, LIBREVNA_PROTOCOL, true);
    bytes.set([1, 6, 5, 1, 68], 2);
    d.setBigUint64(7, 1000n, true);
    d.setBigUint64(15, 6_000_000_000n, true);
    d.setUint32(23, 6, true);
    d.setUint32(27, 50000, true);
    d.setUint16(31, 65535, true);
    d.setInt16(33, -4000, true);
    return encodeFrame("DeviceInfo", bytes);
  }

  private sample(f: number, index: number): Uint8Array {
    const standard = this.standard;
    const name = standard?.name ?? this.dut;
    let { s11, s21, s12, s22 } = dutS(name, f, this.file);
    if (standard?.port === 2 && (name === "open" || name === "short" || name === "load")) {
      s22 = s11;
      s11 = zero;
    }
    if (name !== "file") {
      const phase = -2 * Math.PI * f * 0.8e-9;
      s11 = C.add([0.025, 0.01], C.mul(s11, C.polar(0.91, phase)));
      s22 = C.add([0.015, -0.02], C.mul(s22, C.polar(0.87, phase * 0.8)));
      s21 = C.mul(s21, C.polar(0.92, phase));
      s12 = C.mul(s12, C.polar(0.88, phase * 1.1));
    }
    const d = new DataView(new ArrayBuffer(66));
    d.setBigUint64(0, BigInt(f), true);
    d.setUint16(10, index, true);
    [s11, s21, one, s12, s22, one].forEach(([re, im], i) => {
      d.setFloat32(12 + 4 * i, re, true);
      d.setFloat32(36 + 4 * i, im, true);
      d.setUint8(60 + i, descriptors[i]);
    });
    return encodeFrame("Datapoint", new Uint8Array(d.buffer));
  }

  protected async write(bytes: Uint8Array) {
    this.frames.push(bytes);
    let frame = this.frames.next();
    while (frame) {
      if (frame.type === "RequestDeviceInfo") this.push(this.info());
      else if (frame.type === "RequestDeviceStatus") this.push(encodeFrame("DeviceStatus", new Uint8Array([0, 37, 38, 34, 0, 0])));
      else if (frame.type === "SetIdle") {
        clearInterval(this.timer);
        this.timer = undefined;
        this.sweepConfig = null;
        this.flush();
        this.push(encodeFrame("Ack"));
      } else if (frame.type === "SweepSettings") {
        clearInterval(this.timer);
        this.timer = undefined;
        this.flush();
        const d = new DataView(frame.payload.buffer, frame.payload.byteOffset);
        const start = Number(d.getBigUint64(0, true));
        const end = Number(d.getBigUint64(8, true));
        const points = d.getUint16(16, true);
        // Bit 0 of the configuration byte is standby operation: configure and wait for InitiateSweep.
        const standby = (frame.payload[24] & 1) !== 0;
        this.sweepConfig = { start, end, points, standby };
        this.push(encodeFrame("Ack"));
        if (!standby) this.streamSweep(true);
      } else if (frame.type === "InitiateSweep") {
        if (this.sweepConfig?.standby) {
          this.push(encodeFrame("Ack"));
          this.streamSweep(false);
        } else this.push(encodeFrame("Nack"));
      } else this.push(encodeFrame("Nack"));
      frame = this.frames.next();
    }
  }

  /** Stream one sweep; `continuous` restarts it like the real free-running firmware does. */
  private streamSweep(continuous: boolean) {
    clearInterval(this.timer);
    const cfg = this.sweepConfig;
    if (!cfg) return;
    let index = 0;
    this.timer = setInterval(() => {
      if (this.pending > 48 * 1024) return;
      const remaining = Math.min(24, cfg.points - index);
      for (let i = 0; i < remaining; i++, index++) {
        this.push(this.sample(Math.round(cfg.start + (cfg.end - cfg.start) * index / Math.max(1, cfg.points - 1)), index));
      }
      if (index === cfg.points) {
        if (continuous) index = 0;
        else { clearInterval(this.timer); this.timer = undefined; }
      }
    }, 16);
  }

  async close() {
    clearInterval(this.timer);
    this.timer = undefined;
    this.markClosed();
  }
}

export function createTwoPortDemo() {
  const link = new TwoPortDemoLink();
  return { link, driver: new LibreVNA(link, "") };
}
