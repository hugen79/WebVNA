// LiteVNA bootloader (DFU) firmware flashing over the raw link.
//
// These writes target the bootloader's registers — 0xE0 (flash address), 0xE4 (flash
// data FIFO), 0xEF (reboot) — and therefore bypass the normal-mode protection in
// litevna.ts. They are only valid while the device is already in bootloader mode
// (fwMajor 0xff / maxPoints 0).
import type { LinkBase } from "./links";

const CHUNK = 252;
const ACK = 0x32; // '2'

export async function flashLiteVna(
  link: LinkBase,
  data: Uint8Array,
  onProgress?: (done: number, total: number) => void,
): Promise<void> {
  link.flush();
  // Set the flash start address to 0x08004000 (WRITE4 to register 0xE0).
  await link.send(new Uint8Array([0x22, 0xe0, 0x00, 0x40, 0x00, 0x08]));

  const total = data.byteLength;
  for (let start = 0; start < total; ) {
    const n = Math.min(CHUNK, total - start);
    const cmd = new Uint8Array(3 + n + 1);
    cmd[0] = 0x28; cmd[1] = 0xe4; cmd[2] = n; // WRITEFIFO 0xE4
    cmd.set(data.subarray(start, start + n), 3);
    cmd[3 + n] = 0x0d; // chunk terminator
    await link.send(cmd);

    const ack = await link.read(1, 3000);
    if (ack[0] !== ACK) throw new Error(`Bootloader rejected chunk at offset ${start} (got 0x${ack[0].toString(16)}).`);
    start += n;
    onProgress?.(start, total);
  }

  // Reboot into the newly written firmware (WRITE 0x5E to register 0xEF).
  await link.send(new Uint8Array([0x20, 0xef, 0x5e]));
}
