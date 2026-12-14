import { describe, expect, it } from "vitest";
import { LibreCal, parseLibreCalCoefficients } from "./librecal";
import { LinkBase } from "./links";

class CoefficientLink extends LinkBase {
  requests: string[] = [];

  protected async write(bytes: Uint8Array) {
    const command = new TextDecoder().decode(bytes).trim();
    this.requests.push(command);
    const response = command.endsWith("P21_THROUGH")
      ? "ERROR\r\n"
      : `${command}\r\nSTART\r\n# MHz S RI R 50\r\n100 0.1 0 0.2 0 0.3 0 0.4 0\r\nEND\r\n`;
    const chunk = new TextEncoder().encode(response);
    for (let i = 0; i < chunk.length; i += 5) this.push(chunk.subarray(i, i + 5));
  }

  async close() { this.markClosed(); }
}

describe("LibreCAL coefficient blocks", () => {
  it("honours the option line and converts complex values from dB/angle", () => {
    const coeff = parseLibreCalCoefficients(["# MHz S DB R 50", "100 -20 90"]);
    expect(coeff.freqs).toEqual([100e6]);
    expect(coeff.s11[0][0]).toBeCloseTo(0);
    expect(coeff.s11[0][1]).toBeCloseTo(0.1);
  });

  it("reads an echoed block and reverses THROUGH when only the other port order exists", async () => {
    const link = new CoefficientLink();
    const cal = new LibreCal(link);
    const coeff = await cal.getThroughCoefficients("FACTORY", 2, 1);
    expect(link.requests).toEqual([":COEFF:GET? FACTORY P21_THROUGH", ":COEFF:GET? FACTORY P12_THROUGH"]);
    expect(coeff).toEqual({ freqs: [100e6], s11: [[0.4, 0]], s21: [[0.3, 0]], s12: [[0.2, 0]], s22: [[0.1, 0]] });
  });
});
