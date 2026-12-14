import { describe, expect, it } from "vitest";
import { createTwoPortDemo } from "./twoPortDemo";
import { solveTwelveTerm, applyTwelveTerm, type TwelveTermInput } from "./calibration12";
import type { Complex } from "./complex";
import { dutS } from "./mock";

const start = 100e6, stop = 200e6;

describe("LibreVNA simulator", () => {
  it("returns all four measured parameters and calibrates its simulated fixture", async () => {
    const { link, driver } = createTwoPortDemo();
    try {
      await driver.init();
      const points = 5;
      const ones = Array.from({ length: points }, () => [1, 0] as Complex);
      const minusOnes = Array.from({ length: points }, () => [-1, 0] as Complex);
      const zeros = Array.from({ length: points }, () => [0, 0] as Complex);
      const sample = async (name: "open" | "short" | "load" | "thru", port: 1 | 2 = 1) => {
        await driver.stop();
        link.standard = { name, port };
        return driver.sweep(start, stop, points);
      };
      const input: TwelveTermInput = {
        openP1: await sample("open"), shortP1: await sample("short"), loadP1: await sample("load"),
        openP2: await sample("open", 2), shortP2: await sample("short", 2), loadP2: await sample("load", 2),
        thru: await sample("thru"), gammas: { open: ones, short: minusOnes, load: zeros },
      };
      await driver.stop();
      link.standard = null;
      const measured = await driver.sweep(start, stop, points);
      const corrected = applyTwelveTerm(measured, solveTwelveTerm(input));
      expect(measured.map((p) => p.f)).toEqual([100e6, 125e6, 150e6, 175e6, 200e6]);
      for (const p of corrected) {
        const truth = dutS("filter", p.f);
        for (const ch of ["s11", "s21", "s12", "s22"] as const) {
          expect(p[ch]?.[0]).toBeCloseTo(truth[ch][0], 5);
          expect(p[ch]?.[1]).toBeCloseTo(truth[ch][1], 5);
        }
      }
      // The firmware keeps sweeping on its own, so a second sweep must complete without re-sending
      // SweepSettings — exactly what continuous mode relies on.
      const again = await driver.sweep(start, stop, points);
      expect(again.map((p) => p.f)).toEqual([100e6, 125e6, 150e6, 175e6, 200e6]);
    } finally {
      await driver.close();
    }
  }, 20000);
});
