import { describe, expect, it } from "vitest";
import { NanoVNA, isH4, isDipStick, reportedMaxPoints, ifbwChoices } from "./nanovna";
import { DATA_MODE } from "./protocol";
import { LinkBase } from "./links";

/** Minimal text-protocol peer: echoes the command, returns scripted lines, then "ch>". */
class MockTextLink extends LinkBase {
  private respond: (cmd: string) => string;
  sent: string[] = [];

  constructor(respond: (cmd: string) => string) {
    super();
    this.respond = respond;
  }

  protected async write(bytes: Uint8Array): Promise<void> {
    const cmd = new TextDecoder().decode(bytes).trim();
    this.sent.push(cmd);
    const body = this.respond(cmd);
    this.push(new TextEncoder().encode(cmd + "\r\n" + body + "ch>"));
  }

  async close(): Promise<void> { this.markClosed(); }
}

describe("isH4", () => {
  it("distinguishes the H4 from the H", () => {
    expect(isH4("NanoVNA-H 4.3")).toBe(true);
    expect(isH4("NanoVNA-H4")).toBe(true);
    expect(isH4("NanoVNA-H_AA")).toBe(false);
    expect(isH4("NanoVNA-H")).toBe(false);
  });
});

describe("reported point limit", () => {
  it("uses the firmware [p:NNN] field and falls back to the board rating", () => {
    expect(reportedMaxPoints("Version: 1.2.52 [p:401, IF:12k]", 101)).toBe(401);
    expect(reportedMaxPoints("NanoVNA-H4 Version: 1.2.14", 401)).toBe(401);
    expect(reportedMaxPoints("NanoVNA-H Version: 1.2.14", 101)).toBe(101);
    expect(reportedMaxPoints("Version: 1.2.52 [p:70000]", 401)).toBe(401);
    expect(reportedMaxPoints("gp:999 Version: 1.2.52", 401)).toBe(401);
    expect(reportedMaxPoints("Version: 1.2.52 [p:1, IF:12k]", 401)).toBe(401);
  });
  it("recognises DipStick builds", () => {
    expect(isDipStick("NanoVNA-H4 DipStick 1.2.45")).toBe(true);
    expect(isDipStick("Dude Tested edition")).toBe(true);
    expect(isDipStick("NanoVNA-H 4.3")).toBe(false);
  });
});

describe("NanoVNA driver", () => {
  it("adopts the firmware-reported point limit and DipStick name", async () => {
    const link = new MockTextLink((cmd) => {
      if (cmd === "info") return "NanoVNA-H4\r\n";
      if (cmd === "version") return "Version: 1.2.45 [p:201, IF:12k]\r\nDipStick\r\n";
      return "";
    });
    const vna = new NanoVNA(link);
    const info = await vna.init();
    expect(info.model).toBe("NanoVNA-H4 (DipStick)");
    expect(info.maxPoints).toBe(201);
  });
  it("uses scan_mask for modern firmware (H4)", async () => {
    const link = new MockTextLink((cmd) => {
      if (cmd === "info") return "NanoVNA-H 4.3\r\n";
      if (cmd === "version") return "1.2.14\r\n";
      if (cmd.startsWith("scan ") && cmd.endsWith("0b001")) return "1000\r\n2000\r\n";
      if (cmd.startsWith("scan ") && (cmd.endsWith("0b110") || cmd.endsWith("0b1110"))) return "10 -20 1 2\r\n30 -40 3 4\r\n";
      return "";
    });

    const vna = new NanoVNA(link);
    const info = await vna.init();
    expect(info.model).toBe("NanoVNA-H4");
    expect(info.maxPoints).toBe(401);

    const pts = await vna.sweep(1000, 2000, 2);
    expect(pts).toHaveLength(2);
    expect(pts[0]).toEqual({ f: 1000, s11: [10, -20], s21: [1, 2] });
    expect(pts[1]).toEqual({ f: 2000, s11: [30, -40], s21: [3, 4] });
  });

  it("requests raw data by default and calibrated data after setDataMode", async () => {
    const link = new MockTextLink((cmd) => {
      if (cmd === "info") return "NanoVNA-H 4.3\r\n";
      if (cmd === "version") return "1.2.14\r\n";
      if (cmd.startsWith("scan ") && cmd.endsWith("0b001")) return "1000\r\n2000\r\n";
      if (cmd.startsWith("scan ") && (cmd.endsWith("0b110") || cmd.endsWith("0b1110"))) return "10 -20 1 2\r\n30 -40 3 4\r\n";
      return "";
    });
    const vna = new NanoVNA(link);
    await vna.init();

    await vna.sweep(1000, 2000, 2);
    expect(link.sent.some((c) => c.endsWith("0b1110"))).toBe(true);

    await vna.setDataMode(DATA_MODE.DEVICE_CAL);
    await vna.sweep(1000, 2000, 2);
    expect(link.sent.some((c) => c.endsWith("0b110"))).toBe(true);
  });

  it("falls back to sweep for legacy firmware", async () => {
    const link = new MockTextLink((cmd) => {
      if (cmd === "info") return "NanoVNA-H\r\n";
      if (cmd === "version") return "0.1.0\r\n";
      if (cmd.startsWith("sweep")) return "";
      if (cmd === "frequencies") return "1000\r\n2000\r\n";
      if (cmd === "data 0") return "10 -20\r\n30 -40\r\n";
      if (cmd === "data 1") return "1 2\r\n3 4\r\n";
      return "";
    });

    const vna = new NanoVNA(link);
    const info = await vna.init();
    expect(info.model).toBe("NanoVNA-H");

    const pts = await vna.sweep(1000, 2000, 2);
    expect(pts[0]).toEqual({ f: 1000, s11: [10, -20], s21: [1, 2] });
    expect(vna.stats.records).toBe(2); // the text protocol counts points as records
  });

  it("reads battery voltage and sets the clock", async () => {
    const link = new MockTextLink((cmd) => (cmd === "vbat" ? "4213mV\r\n" : ""));
    const vna = new NanoVNA(link);
    await vna.init();

    expect(await vna.readVbat()).toBeCloseTo(4.213, 3);

    await vna.setTime(0);
    const timeCmds = link.sent.filter((c) => c.startsWith("time "));
    expect(timeCmds).toHaveLength(6);
    expect(timeCmds[0]).toMatch(/^time y \d+$/);
    expect(timeCmds[1]).toMatch(/^time m \d+$/);
    expect(timeCmds[5]).toMatch(/^time sec \d+$/);
  });

  it("reads the IF bandwidth range and sends the divisor index", async () => {
    const link = new MockTextLink((cmd) => {
      if (cmd === "info") return "NanoVNA-H4\r\n";
      if (cmd === "version") return "1.0.45\r\n";
      if (cmd === "bandwidth") return "bandwidth 3 (1000Hz)\r\n";
      return "";
    });
    const vna = new NanoVNA(link);
    await vna.init();
    expect(vna.maxBandwidth).toBe(4000); // 1000 Hz × (3 + 1)
    expect(vna.ifbw).toBe(1000); // the device's current setting is adopted
    link.sent.length = 0;

    await vna.setBandwidth(2000);
    expect(link.sent).toContain("bandwidth 1");
    await vna.setBandwidth(333);
    expect(link.sent).toContain("bandwidth 11");
    await vna.setBandwidth(1234); // not a menu value: nearest is 1000 Hz
    expect(link.sent).toContain("bandwidth 3");
  });
});

describe("ifbwChoices", () => {
  // Values from nanovna.h: the GUI menu is a fixed set of divisors of AUDIO_ADC_FREQ/SAMPLES.
  it("maps the H4 (max 4000 Hz) to the firmware menu", () => {
    expect(ifbwChoices(4000)).toEqual([
      { hz: 4000, index: 0 },
      { hz: 2000, index: 1 },
      { hz: 1000, index: 3 },
      { hz: 333, index: 11 },
      { hz: 100, index: 39 },
      { hz: 30, index: 131 },
    ]);
  });

  it("maps the other ADC groupings", () => {
    expect(ifbwChoices(8000).map((c) => c.hz)).toEqual([8000, 4000, 1000, 333, 100, 31]);
    expect(ifbwChoices(2000).map((c) => c.hz)).toEqual([2000, 1000, 333, 100, 30, 10]);
    expect(ifbwChoices(1000).map((c) => c.hz)).toEqual([1000, 333, 100, 30, 10]);
  });

  it("tolerates a truncated maximum and unknown firmware", () => {
    expect(ifbwChoices(3960).map((c) => c.hz)).toEqual([4000, 2000, 1000, 333, 100, 30]);
    expect(ifbwChoices(0)).toEqual([]);
  });
});
