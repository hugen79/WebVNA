import { describe, it, expect, vi } from "vitest";

// Minimal localStorage mock: the node test env has none.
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

describe("settings persistence", () => {
  it("writes start/stop to localStorage after a change", async () => {
    const { set } = await import("../store");
    set({ start: 1_000_000, stop: 2_000_000 });
    await new Promise((r) => setTimeout(r, 700));
    const raw = mem["webvna.settings.v1"];
    expect(raw, "settings blob").toBeTruthy();
    const o = JSON.parse(raw!);
    expect(o.start).toBe(1_000_000);
    expect(o.stop).toBe(2_000_000);
  });

  it("loads persisted start/stop on a fresh store", async () => {
    vi.resetModules();
    mem["webvna.settings.v1"] = JSON.stringify({ start: 5_000_000, stop: 6_000_000 });
    const { get } = await import("../store");
    const s = get();
    expect(s.start).toBe(5_000_000);
    expect(s.stop).toBe(6_000_000);
  });

  it("lets an overlay chart host both rectangular and circular formats", async () => {
    const { chartShows } = await import("../store");
    expect(chartShows("both", "logmag")).toBe(true);
    expect(chartShows("both", "smith")).toBe(true);
    expect(chartShows("both", "polar")).toBe(true);
    expect(chartShows("rect", "smith")).toBe(false);
    expect(chartShows("smith", "logmag")).toBe(false);
    expect(chartShows("off", "logmag")).toBe(false);
  });
});
