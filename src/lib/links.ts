// Byte transports: Web Serial (recommended), WebUSB (raw CDC bulk) and a base with a read queue.

export type TraceFn = (dir: "tx" | "rx", bytes: Uint8Array) => void;

export abstract class LinkBase {
  kind = "link";
  closed = false;
  trace: TraceFn | null = null;
  onClose: (() => void) | null = null;
  // Unconsumed bytes live in buf[head, tail). Keeping a read cursor instead of re-slicing on every
  // read keeps a burst of small frames linear instead of quadratic in the buffered size.
  private buf = new Uint8Array(0);
  private head = 0;
  private tail = 0;
  private waiters: (() => void)[] = [];

  push(chunk: Uint8Array): void {
    this.trace?.("rx", chunk);
    if (!chunk.length) return;
    const live = this.tail - this.head;
    if (this.tail + chunk.length > this.buf.length) {
      if (live + chunk.length <= this.buf.length) {
        this.buf.copyWithin(0, this.head, this.tail);
      } else {
        const grown = new Uint8Array(Math.max(live + chunk.length, this.buf.length * 2, 4096));
        grown.set(this.buf.subarray(this.head, this.tail));
        this.buf = grown;
      }
      this.head = 0;
      this.tail = live;
    }
    this.buf.set(chunk, this.tail);
    this.tail += chunk.length;
    this.wake();
  }

  protected wake(): void {
    const w = this.waiters;
    this.waiters = [];
    w.forEach((f) => f());
  }

  protected markClosed(): void {
    if (!this.closed) { this.closed = true; this.onClose?.(); }
    this.wake();
  }

  flush(): void { this.head = 0; this.tail = 0; }
  get pending(): number { return this.tail - this.head; }

  /** Consume currently buffered bytes without installing a timeout waiter. */
  readAvailable(max = this.pending): Uint8Array {
    const n = Math.min(this.pending, Math.max(0, max));
    if (!n) return new Uint8Array(0);
    const out = this.buf.slice(this.head, this.head + n);
    this.head += n;
    if (this.head === this.tail) { this.head = 0; this.tail = 0; }
    return out;
  }

  /** Resolve on the next push / close, or after `ms`. The waiter removes itself either way. */
  private wait(ms: number): Promise<void> {
    return new Promise<void>((r) => {
      const ready = () => { clearTimeout(timer); r(); };
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((waiter) => waiter !== ready);
        r();
      }, ms);
      this.waiters.push(ready);
    });
  }

  /** Wait until at least one byte is buffered, the link closes or the timeout expires. Never consumes. */
  async waitForData(timeout = 3000): Promise<void> {
    const t0 = Date.now();
    while (this.pending === 0) {
      if (this.closed) return;
      const left = timeout - (Date.now() - t0);
      if (left <= 0) return;
      await this.wait(left);
    }
  }

  async read(n: number, timeout = 3000): Promise<Uint8Array> {
    const t0 = Date.now();
    while (this.pending < n) {
      if (this.closed) throw new Error("The device was disconnected.");
      const left = timeout - (Date.now() - t0);
      if (left <= 0) throw new Error(`No reply from the device (expected ${n} bytes, got ${this.pending}).`);
      await this.wait(left);
    }
    return this.readAvailable(n);
  }

  async send(bytes: Uint8Array): Promise<void> {
    this.trace?.("tx", bytes);
    return this.write(bytes);
  }

  protected abstract write(bytes: Uint8Array): Promise<void>;
  abstract close(): Promise<void>;
}

/** Web Serial — works on macOS, Windows, Linux (Chromium browsers). */
export class SerialLink extends LinkBase {
  kind = "Web Serial";
  private port!: SerialPort;
  private writer!: WritableStreamDefaultWriter<Uint8Array>;
  private reader!: ReadableStreamDefaultReader<Uint8Array>;

  async open(port: SerialPort): Promise<void> {
    this.port = port;
    await port.open({ baudRate: 115200, bufferSize: 65536 }); // baud is ignored by USB CDC
    this.writer = port.writable!.getWriter();
    this.reader = port.readable!.getReader();
    void (async () => {
      try {
        for (;;) {
          const { value, done } = await this.reader.read();
          if (done) break;
          if (value) this.push(value);
        }
      } catch { /* port lost */ }
      this.markClosed();
    })();
  }

  protected async write(bytes: Uint8Array): Promise<void> { await this.writer.write(bytes); }

  async close(): Promise<void> {
    // Wake pending readers first; otherwise they sit until their own timeout expires.
    this.markClosed();
    try { await this.reader.cancel(); } catch { /* ignore */ }
    try { this.reader.releaseLock(); } catch { /* ignore */ }
    try { this.writer.releaseLock(); } catch { /* ignore */ }
    try { await this.port.close(); } catch { /* ignore */ }
  }
}

/** WebUSB — raw CDC-ACM bulk endpoints. Fails on macOS (kernel owns the interface). */
export class UsbLink extends LinkBase {
  kind = "WebUSB";
  private dev!: USBDevice;
  private epIn = 0;
  private epOut = 0;

  async open(dev: USBDevice): Promise<void> {
    this.dev = dev;
    await dev.open();
    if (!dev.configuration) await dev.selectConfiguration(1);
    let data: USBInterface | null = null, dataAlt: USBAlternateInterface | null = null;
    let ctrl: USBInterface | null = null;
    // 1) Prefer a dedicated CDC data (0x0A) or vendor-specific (0xFF) interface.
    for (const itf of dev.configuration!.interfaces) {
      for (const a of itf.alternates) {
        if (a.interfaceClass === 0x02 && !ctrl) ctrl = itf;
        if (dataAlt) continue;
        const bi = a.endpoints.some((e) => e.type === "bulk" && e.direction === "in");
        const bo = a.endpoints.some((e) => e.type === "bulk" && e.direction === "out");
        if (bi && bo && (a.interfaceClass === 0x0a || a.interfaceClass === 0xff)) { data = itf; dataAlt = a; }
      }
    }
    // 2) Fall back to any interface with a bulk IN/OUT pair (combined CDC, other classes).
    if (!dataAlt) {
      for (const itf of dev.configuration!.interfaces) {
        for (const a of itf.alternates) {
          if (dataAlt) continue;
          const bi = a.endpoints.some((e) => e.type === "bulk" && e.direction === "in");
          const bo = a.endpoints.some((e) => e.type === "bulk" && e.direction === "out");
          if (bi && bo) { data = itf; dataAlt = a; }
        }
      }
    }
    if (!data || !dataAlt) throw new Error("This device has no USB serial data interface.");
    if (ctrl && ctrl.interfaceNumber !== data.interfaceNumber) { try { await dev.claimInterface(ctrl.interfaceNumber); } catch { /* optional */ } }
    try { await dev.claimInterface(data.interfaceNumber); }
    catch { throw new Error("WebUSB couldn't claim the device: the operating system's serial driver owns it. Use Web Serial instead."); }
    this.epIn = dataAlt.endpoints.find((e) => e.direction === "in" && e.type === "bulk")!.endpointNumber;
    this.epOut = dataAlt.endpoints.find((e) => e.direction === "out" && e.type === "bulk")!.endpointNumber;
    if (ctrl) {
      try {
        await dev.controlTransferOut({ requestType: "class", recipient: "interface", request: 0x20, value: 0, index: ctrl.interfaceNumber }, new Uint8Array([0x00, 0xc2, 0x01, 0x00, 0, 0, 8]));
        await dev.controlTransferOut({ requestType: "class", recipient: "interface", request: 0x22, value: 3, index: ctrl.interfaceNumber });
      } catch { /* optional */ }
    }
    void (async () => {
      while (!this.closed) {
        try {
          const r = await dev.transferIn(this.epIn, 4096);
          if (r.data && r.data.byteLength) this.push(new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength));
        } catch { break; }
      }
      this.markClosed();
    })();
  }

  protected async write(bytes: Uint8Array): Promise<void> { await this.dev.transferOut(this.epOut, bytes as BufferSource); }
  async close(): Promise<void> { this.markClosed(); try { await this.dev.close(); } catch { /* ignore */ } }
}
