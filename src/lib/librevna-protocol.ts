// LibreVNA binary protocol framing and payload codecs (protocol 14).
export const LIBREVNA_PROTOCOL = 14;
export const LIBREVNA_USB_IDS = [
  { vendorId: 0x0483, productId: 0x564e },
  { vendorId: 0x0483, productId: 0x4121 },
  { vendorId: 0x1209, productId: 0x4121 },
] as const;
export const LIBREVNA_USB_FILTERS: USBDeviceFilter[] = LIBREVNA_USB_IDS.map(({ vendorId, productId }) => ({ vendorId, productId }));
export const LV_PACKET = { SweepSettings: 2, DeviceInfo: 5, FirmwarePacket: 6, Ack: 7, ClearFlash: 8, PerformFirmwareUpdate: 9, Nack: 10, RequestDeviceInfo: 15, SetIdle: 20, DeviceStatus: 25, RequestDeviceStatus: 26, Datapoint: 27, InitiateSweep: 32 } as const;
export type LibreVNAPacketType = keyof typeof LV_PACKET | `Unknown${number}`;
export interface LibreVNAFrame { type: LibreVNAPacketType; payload: Uint8Array }

export function crc32(bytes: Uint8Array, previous = 0xffffffff): number {
  let crc = previous >>> 0;
  for (const byte of bytes) { crc ^= byte; for (let j = 0; j < 8; j++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0); }
  return (~crc) >>> 0;
}
export function encodeFrame(type: keyof typeof LV_PACKET, payload = new Uint8Array()): Uint8Array {
  const out = new Uint8Array(8 + payload.length), dv = new DataView(out.buffer);
  out[0] = 0x5a; dv.setUint16(1, out.length, true); out[3] = LV_PACKET[type]; out.set(payload, 4); dv.setUint32(out.length - 4, crc32(out.subarray(0, out.length - 4)), true); return out;
}
const LV_TYPE_BY_ID = Object.fromEntries(
  Object.entries(LV_PACKET).map(([name, id]) => [id, name]),
) as Record<number, keyof typeof LV_PACKET>;

export class LibreVNAFrameReader {
  // Unconsumed bytes are buf[start, length). A cursor avoids re-copying the tail for every frame,
  // which matters when one USB transfer carries dozens of 74-byte datapoints.
  private buf = new Uint8Array();
  private start = 0;
  badChecksums = 0;

  push(bytes: Uint8Array) {
    if (!bytes.length) return;
    const live = this.buf.length - this.start;
    const merged = new Uint8Array(live + bytes.length);
    merged.set(this.buf.subarray(this.start), 0);
    merged.set(bytes, live);
    this.buf = merged;
    this.start = 0;
  }

  next(): LibreVNAFrame | null {
    for (;;) {
      const at = this.buf.indexOf(0x5a, this.start);
      if (at < 0) { this.start = this.buf.length; return null; }
      this.start = at;
      if (this.buf.length - at < 4) return null;
      const view = new DataView(this.buf.buffer, this.buf.byteOffset + at);
      const n = view.getUint16(1, true);
      if (n < 8 || n > 8192) { this.start++; continue; }
      if (this.buf.length - at < n) return null;
      const frame = this.buf.subarray(at, at + n);
      const typeId = frame[3];
      const stored = view.getUint32(n - 4, true);
      this.start = at + n;
      // Datapoints always ship a zero CRC (the firmware skips the calculation), so don't spend
      // the bit-by-bit loop on them.
      const skipped = stored === 0 && typeId === LV_PACKET.Datapoint;
      if (!skipped && stored !== crc32(frame.subarray(0, n - 4))) { this.badChecksums++; continue; }
      return { type: LV_TYPE_BY_ID[typeId] ?? `Unknown${typeId}`, payload: frame.slice(4, n - 4) };
    }
  }
}

const u16 = (d: DataView, o: number) => d.getUint16(o, true);
const u32 = (d: DataView, o: number) => d.getUint32(o, true);
const u64 = (d: DataView, o: number) => Number(d.getBigUint64(o, true));
export interface LibreVNAInfo { protocol: number; firmware: string; fwMajor: number; fwMinor: number; fwPatch: number; hardware: number; revision: number; minHz: number; maxHz: number; minIfbw: number; maxIfbw: number; maxPoints: number; minPowerCdbm: number; maxPowerCdbm: number; serial: string }
export function parseDeviceInfo(p: Uint8Array, serial = ""): LibreVNAInfo {
  if (p.length < 7) throw new Error("LibreVNA device information is truncated.");
  const d = new DataView(p.buffer, p.byteOffset, p.byteLength), protocol = u16(d, 0), major=p[2], minor=p[3], patch=p[4], legacy=protocol <= 9, base=legacy?10:7;
  if (p.length < base + 30) throw new Error("LibreVNA device information is truncated.");
  return { protocol, firmware:`${major}.${minor}.${patch}`, fwMajor:major, fwMinor:minor, fwPatch:patch, hardware:legacy?1:p[5], revision:legacy?p[5]:p[6], minHz:u64(d,base), maxHz:u64(d,base+8), minIfbw:u32(d,base+16), maxIfbw:u32(d,base+20), maxPoints:u16(d,base+24), minPowerCdbm:d.getInt16(base+26,true), maxPowerCdbm:d.getInt16(base+28,true), serial };
}
export interface LibreVNADatapoint { frequency: number; index: number; values: { re:number; im:number; descriptor:number }[] }
export function parseDatapoint(p: Uint8Array): LibreVNADatapoint | null {
  if (p.length < 12 || (p.length - 12) % 9) return null;
  const d = new DataView(p.buffer,p.byteOffset,p.byteLength), count=(p.length-12)/9, values=[] as LibreVNADatapoint["values"];
  for(let i=0;i<count;i++) values.push({re:d.getFloat32(12+4*i,true), im:d.getFloat32(12+4*count+4*i,true), descriptor:p[12+8*count+i]});
  return {frequency:u64(d,0), index:u16(d,10), values};
}
export function datapointRatio(p: LibreVNADatapoint, stage: number, port: number): [number,number] | null {
  const wanted = port === 1 ? 1 : 2;
  const reference = p.values.find(v => (v.descriptor >> 5) === stage && (v.descriptor & 0x10) !== 0);
  const value = p.values.find(v => (v.descriptor >> 5) === stage && (v.descriptor & 0x10) === 0 && (v.descriptor & 0x0f) === wanted);
  if (!reference || !value || (reference.re === 0 && reference.im === 0)) return null;
  const den = reference.re*reference.re + reference.im*reference.im;
  return [(value.re*reference.re + value.im*reference.im)/den, (value.im*reference.re-value.re*reference.im)/den];
}
