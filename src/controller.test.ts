import { describe, expect, it, vi } from "vitest";

const mem: Record<string, string> = {};
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (k: string) => (k in mem ? mem[k] : null),
    setItem: (k: string, v: string) => { mem[k] = String(v); },
    removeItem: (k: string) => { delete mem[k]; },
    key: (i: number) => Object.keys(mem)[i] ?? null,
    clear: () => { for (const k of Object.keys(mem)) delete mem[k]; },
    get length() { return Object.keys(mem).length; },
  },
});

async function fresh() {
  vi.resetModules();
  localStorage.clear();
  const store = await import("./store");
  const controller = await import("./controller");
  return { store, controller };
}

describe("controller sweep plans", () => {
  it("auto-splices a normal sweep above the device's per-pass limit", async () => {
    const { store, controller } = await fresh();
    await controller.connectSimulator("forward");
    const { get, set } = store;
    const info = get().info!;
    // Pretend the device reports a 401-point single-pass limit (a stock nanoVNA-H4).
    set({ info: { ...info, model: "NanoVNA-H4", maxPoints: 401 }, start: 100e6, stop: 900e6, points: 2001, segmentedSweep: false });
    expect(store.normalPointLimit(get())).toBe(2001);
    expect(store.currentSweepPlan(get()).passes).toHaveLength(5);
    await controller.sweepOnce();
    expect(get().raw).toHaveLength(2001);
    expect(get().dataPlan).toEqual([]);
    expect(get().raw[0].f).toBeCloseTo(100e6, -1);
    expect(get().raw[2000].f).toBeCloseTo(900e6, -1);
  });

  it("runs a custom segmented sweep and records its band plan", async () => {
    const { store, controller } = await fresh();
    await controller.connectSimulator("forward");
    const { get, set } = store;
    set({ segmentedSweep: false });
    controller.setSegmentedSweep(true);
    set({ segments: [{ start: 1e6, stop: 10e6, points: 11 }, { start: 15e6, stop: 20e6, points: 6 }] });
    expect(store.segmentedGapped(get())).toBe(true);
    await controller.sweepOnce();
    const raw = get().raw;
    expect(raw).toHaveLength(17);
    // The second band starts at 15 MHz: the gap is not measured, and the chart plan follows the trace.
    expect(raw[10].f).toBeLessThanOrEqual(10e6 + 2);
    expect(raw[11].f).toBeGreaterThanOrEqual(15e6 - 2);
    expect(store.chartPlan(get())).toHaveLength(2);
    expect(store.tdrEnabled(get())).toBe(false);
  });

  it("refuses calibration capture across a segmented gap", async () => {
    const { store, controller } = await fresh();
    await controller.connectSimulator("forward");
    const { get, set } = store;
    controller.setSegmentedSweep(true);
    set({ segments: [{ start: 1e6, stop: 10e6, points: 11 }, { start: 15e6, stop: 20e6, points: 6 }] });
    await controller.measureStandard("open");
    expect(get().calWork.freqs).toBeNull();
    expect(get().log.at(-1)?.msg).toContain("cannot be captured across a gap");
    // Closing the gap allows the capture.
    set({ segments: [{ start: 1e6, stop: 10e6, points: 11 }, { start: 10e6, stop: 20e6, points: 11 }] });
    await controller.measureStandard("open");
    expect(get().calWork.freqs).toHaveLength(21);
  });

  it("refuses device calibration in segmented mode and clears it when segmented mode is enabled", async () => {
    const { store, controller } = await fresh();
    await controller.connectSimulator("forward");
    const { get, set } = store;
    await controller.setDeviceCal(true);
    expect(get().deviceCal).toBe(true);
    controller.setSegmentedSweep(true);
    expect(get().deviceCal).toBe(false);
    expect(get().log.at(-1)?.msg).toContain("Device calibration disabled in segmented sweep mode");
    controller.setSegmentedSweep(false);
    await controller.setDeviceCal(true);
    expect(get().deviceCal).toBe(true);
    controller.setSegmentedSweep(true);
    await controller.setDeviceCal(true);
    expect(get().deviceCal).toBe(false);
    expect(get().log.at(-1)?.msg).toContain("Device calibration cannot be used in segmented sweep mode");
    set({ segments: [] });
  });
});
