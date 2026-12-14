// libreCAL electronic calibration module driver (SCPI over the USB CDC serial port).
// Reference: LibreCAL SCPI Programming Guide (Documentation/SCPI_API.pdf) and
// LibreVNA Software/Integrationtests/libreCAL.py.
import type { LinkBase } from "./links";
import { C, type Complex } from "./complex";

export const LIBRECAL_VID = 0x1209, LIBRECAL_PID = 0x4122;

export type LibreCalStandard = "NONE" | "OPEN" | "SHORT" | "LOAD" | "THROUGH";
export const ECAL_STANDARDS: LibreCalStandard[] = ["OPEN", "SHORT", "LOAD", "THROUGH"];

/** Build the LibreCAL coefficient name for a standard on the given port(s). */
export function ecalCoeffName(standard: LibreCalStandard, port1: number, port2?: number): string {
  return standard === "THROUGH" ? `P${port1}${port2 ?? port1 + 1}_THROUGH` : `P${port1}_${standard}`;
}

export interface LibreCalCoefficients {
  freqs: number[]; // Hz
  s11: Complex[];  // one-port reflection (OPEN/SHORT/LOAD)
  s21: Complex[];
  s12: Complex[];
  s22: Complex[];
}

class CoefficientError extends Error {}

export function parseLibreCalCoefficients(lines: readonly string[]): LibreCalCoefficients {
  const data: LibreCalCoefficients = { freqs: [], s11: [], s21: [], s12: [], s22: [] };
  const units: Record<string, number> = { HZ: 1, KHZ: 1e3, MHZ: 1e6, GHZ: 1e9 };
  let unit = 1e9;
  let format = "RI";
  const complex = (a: number, b: number): Complex => format === "RI" ? [a, b]
    : C.polar(format === "DB" ? 10 ** (a / 20) : a, b * Math.PI / 180);
  for (const raw of lines) {
    const line = raw.split("!", 1)[0].trim();
    if (line.startsWith("#")) {
      for (const word of line.slice(1).toUpperCase().trim().split(/\s+/)) {
        if (Object.hasOwn(units, word)) unit = units[word];
        if (word === "RI" || word === "MA" || word === "DB") format = word;
      }
      continue;
    }
    if (!line || /^(START|OPTION)\b/i.test(line)) continue;
    const values = line.split(/[\s,]+/).map(Number);
    if (![3, 5, 9].includes(values.length) || values.some((v) => !Number.isFinite(v))) {
      throw new CoefficientError("Invalid LibreCAL coefficient row.");
    }
    const f = values[0] * unit;
    if (!Number.isFinite(f) || f < (data.freqs.at(-1) ?? 0)) throw new CoefficientError("Invalid LibreCAL frequency order.");
    data.freqs.push(f);
    data.s11.push(complex(values[1], values[2]));
    if (values.length >= 5) data.s21.push(complex(values[3], values[4]));
    if (values.length === 9) {
      data.s12.push(complex(values[5], values[6]));
      data.s22.push(complex(values[7], values[8]));
    }
  }
  if (!data.freqs.length || [data.s21, data.s12, data.s22].some((trace) => trace.length && trace.length !== data.freqs.length)) {
    throw new CoefficientError("Incomplete LibreCAL coefficient data.");
  }
  return data;
}

export class LibreCal {
  readonly link: LinkBase;
  serial = "";
  private queue: Promise<unknown> = Promise.resolve();

  constructor(link: LinkBase) { this.link = link; }

  /** Serialise device access: every public operation runs exclusively. */
  exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private carry = "";
  private decoder = new TextDecoder();

  private async send(command: string): Promise<void> {
    this.carry = "";
    this.decoder = new TextDecoder();
    this.link.flush();
    await this.link.send(new TextEncoder().encode(command + "\r\n"));
  }

  private async readLine(timeout = 4000): Promise<string> {
    const deadline = Date.now() + timeout;
    for (;;) {
      const end = this.carry.indexOf("\n");
      if (end >= 0) {
        const line = this.carry.slice(0, end).trim();
        this.carry = this.carry.slice(end + 1);
        return line;
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new Error("Timed out waiting for LibreCAL.");
      const n = Math.max(1, Math.min(this.link.pending, 16384));
      this.carry += this.decoder.decode(await this.link.read(n, remaining), { stream: true });
      if (this.carry.length > 65536) throw new CoefficientError("LibreCAL response line is too long.");
    }
  }

  /** Send one SCPI command and return the response line (without the trailing LF). */
  private async cmd(command: string, timeout = 4000): Promise<string> {
    await this.send(command);
    let text = await this.readLine(timeout);
    // Some devices echo the command back before the response; skip the echo only.
    if (text === command) text = await this.readLine(timeout);
    if (text === "ERROR") throw new Error(`LibreCAL returned ERROR for "${command}".`);
    return text;
  }

  init(): Promise<LibreCal> {
    return this.exclusive(async () => {
      const idn = await this.cmd("*IDN?");
      if (!/^LibreCAL/i.test(idn)) throw new Error(`Not a LibreCAL device (*IDN? = "${idn}").`);
      this.serial = (idn.split("_")[1] ?? "").trim();
      return this;
    });
  }

  /** Set a port to a standard. THROUGH additionally takes the destination port. */
  setPort(port: number, standard: LibreCalStandard, port2?: number): Promise<void> {
    return this.exclusive(async () => {
      let c = `:PORT ${port} ${standard}`;
      if (standard === "THROUGH" && port2 != null) c += ` ${port2}`;
      await this.cmd(c);
    });
  }

  /** Set all ports to NONE. */
  reset(): Promise<void> {
    return this.exclusive(async () => {
      for (const p of [1, 2, 3, 4]) await this.cmd(`:PORT ${p} NONE`);
    });
  }

  getTemperature(): Promise<number> {
    return this.exclusive(async () => parseFloat(await this.cmd(":TEMP?")));
  }

  listCoefficientSets(): Promise<string[]> {
    return this.exclusive(async () => (await this.cmd(":COEFFicient:LIST?")).split(/[,\s]+/).filter(Boolean));
  }

  /**
   * Read the stored coefficient S-parameters of a coefficient by name (e.g. "P1_OPEN", "P12_THROUGH").
   * The response is multi-line, touchstone-like (comments/START ignored, "END" terminates).
   */
  async getThroughCoefficients(set: string, port1: number, port2: number): Promise<LibreCalCoefficients> {
    try {
      return await this.getCoefficients(set, ecalCoeffName("THROUGH", port1, port2));
    } catch (error) {
      if (!(error instanceof CoefficientError) || !error.message.startsWith("LibreCAL returned ERROR")) throw error;
      const reverse = await this.getCoefficients(set, ecalCoeffName("THROUGH", port2, port1));
      if (reverse.s22.length && reverse.s12.length) {
        return { freqs: reverse.freqs, s11: reverse.s22, s21: reverse.s12, s12: reverse.s21, s22: reverse.s11 };
      }
      throw error;
    }
  }

  getCoefficients(set: string, paramName: string): Promise<LibreCalCoefficients> {
    return this.exclusive(async () => {
      const command = `:COEFF:GET? ${set} ${paramName}`;
      for (let attempt = 0; ; attempt++) {
        try {
          await this.send(command);
          const lines: string[] = [];
          const deadline = Date.now() + 30000;
          for (;;) {
            const line = await this.readLine(deadline - Date.now());
            if (line === "END") return parseLibreCalCoefficients(lines);
            if (line === "ERROR") throw new CoefficientError(`LibreCAL returned ERROR for "${paramName}".`);
            if (line !== command) lines.push(line);
          }
        } catch (error) {
          if (attempt > 0 || this.link.closed || error instanceof CoefficientError) throw error;
        }
      }
    });
  }
}
