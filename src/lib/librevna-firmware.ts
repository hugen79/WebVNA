import { crc32 } from "./librevna-protocol";
export const LIBREVNA_FW_CHUNK = 256;
export interface LibreVNAFirmwareHeader { magic: string; fpgaOffset:number; fpgaSize:number; cpuOffset:number; cpuSize:number; crc:number; end:number }
const validMagic = ["VNA!", "VHP1", "VNS1", "VNS2", "VNP2", "VNPT"];
export function parseLibreVNAFirmware(data: Uint8Array): LibreVNAFirmwareHeader {
  if (data.length < 24) throw new Error("Firmware file is shorter than its 24-byte header.");
  if (data.length % LIBREVNA_FW_CHUNK || data.length > 1024*1024) throw new Error("Firmware image must be 256-byte aligned and no larger than 1 MiB.");
  const d=new DataView(data.buffer,data.byteOffset,data.byteLength), magic=String.fromCharCode(...data.subarray(0,4));
  const h={magic,fpgaOffset:d.getUint32(4,true),fpgaSize:d.getUint32(8,true),cpuOffset:d.getUint32(12,true),cpuSize:d.getUint32(16,true),crc:d.getUint32(20,true),end:0}; h.end=h.cpuOffset+h.cpuSize;
  if(!validMagic.includes(magic)) throw new Error(`Unknown LibreVNA firmware magic "${magic}".`);
  if(h.fpgaOffset!==24 || !h.fpgaSize || h.fpgaSize>512000) throw new Error("Invalid FPGA image range in firmware header.");
  if(h.cpuOffset!==h.fpgaOffset+h.fpgaSize || !h.cpuSize || h.cpuSize>128*1024) throw new Error("Invalid CPU image range in firmware header.");
  if(h.end>data.length) throw new Error("Firmware header describes data beyond the end of the file.");
  // AssembleFirmware.py chains binascii.crc32: it starts the FPGA bitstream with a seed of 0xFFFFFFFF,
  // which means the running register starts at 0 — i.e. a plain CRC32 over fpga+cpu with raw state 0,
  // not the usual 0xFFFFFFFF. Later builds may use the standard seed, so accept either.
  const body = data.subarray(h.fpgaOffset, h.end);
  const chained = crc32(body, 0), standard = crc32(body);
  if (h.crc !== chained && h.crc !== standard) {
    throw new Error(`LibreVNA firmware checksum does not match (header ${h.crc.toString(16)}, chained ${chained.toString(16)}, standard ${standard.toString(16)}).`);
  }
  return h;
}
