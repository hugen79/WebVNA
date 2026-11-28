// libreCAL electronic calibration module driver (SCPI over the USB CDC serial port).
// Reference: LibreCAL SCPI Programming Guide (Documentation/SCPI_API.pdf) and
// LibreVNA Software/Integrationtests/libreCAL.py.
import type { LinkBase } from "./links";
import type { Complex } from "./complex";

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
  s21: Complex[];  // transmission (THROUGH)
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

  private async readUntil(delimiter: string, timeout = 4000): Promise<Uint8Array> {
    const out: number[] = [];
    const t0 = Date.now();
    for (;;) {
      const left = timeout - (Date.now() - t0);
      if (left <= 0) throw new Error("Timed out waiting for LibreCAL.");
      out.push((await this.link.read(1, left))[0]);
      if (out.length >= delimiter.length && out.slice(-delimiter.length).every((v, i) => v === delimiter.charCodeAt(i))) break;
    }
    return new Uint8Array(out.slice(0, -delimiter.length));
  }

  private async send(command: string): Promise<void> {
    this.link.flush();
    await this.link.send(new TextEncoder().encode(command + "\r\n"));
  }

  private async readLine(timeout = 4000): Promise<string> {
    return new TextDecoder().decode(await this.readUntil("\n", timeout)).trim();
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
  getCoefficients(set: string, paramName: string): Promise<LibreCalCoefficients> {
    return this.exclusive(async () => {
      await this.send(`:COEFF:GET? ${set} ${paramName}`);
      const freqs: number[] = [];
      const s11: Complex[] = [];
      const s21: Complex[] = [];
      for (;;) {
        const line = await this.readLine(8000);
        if (line === "END") break;
        if (line === "ERROR") throw new Error(`LibreCAL returned ERROR for "${paramName}".`);
        if (!line || line.startsWith("!") || line.startsWith("#") || line.startsWith("START") || line.startsWith("OPTION")) continue;
        const vals = line.split(/[\s,]+/).map((v) => parseFloat(v)).filter((v) => Number.isFinite(v));
        if (vals.length >= 3) {
          freqs.push(vals[0] * 1e9);
          s11.push([vals[1], vals[2]]);
          if (vals.length >= 5) s21.push([vals[3], vals[4]]);
        }
      }
      if (!freqs.length) throw new Error(`No coefficient data returned for ${paramName}.`);
      return { freqs, s11, s21 };
    });
  }
}
