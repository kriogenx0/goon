/**
 * Graphics quality: the saved setting, Auto's starting guess, and the
 * frame-rate governor that lowers resolution and then the tier.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

type Env = { dpr?: number; touch?: boolean; cores?: number; memory?: number; search?: string; saved?: Record<string, string> };

/** Fresh browser-like globals, then a fresh copy of the module. */
async function load(env: Env = {}) {
  const store = new Map(Object.entries(env.saved ?? {}));
  vi.stubGlobal("window", {
    devicePixelRatio: env.dpr ?? 1,
    location: { search: env.search ?? "" },
    matchMedia: () => ({ matches: !!env.touch }),
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    },
  });
  vi.stubGlobal("navigator", { maxTouchPoints: env.touch ? 5 : 0, hardwareConcurrency: env.cores ?? 8, deviceMemory: env.memory });
  vi.stubGlobal("document", { hidden: false });
  vi.resetModules();
  const mod = await import("../client/src/scene/Quality");
  return { ...mod, store };
}

/** Feeds the governor `seconds` of frames at a steady frame rate. */
function run(auto: { tick(dt: number): void }, fps: number, seconds: number) {
  const dt = 1000 / fps;
  for (let t = 0; t < seconds * 1000; t += dt) auto.tick(dt);
}

describe("quality setting", () => {
  beforeEach(() => vi.unstubAllGlobals());

  it("Auto guesses high on a desktop, low on a phone, medium on a weak machine", async () => {
    expect((await load()).quality.tier).toBe("high");
    expect((await load({ touch: true })).quality.tier).toBe("low");
    expect((await load({ cores: 2 })).quality.tier).toBe("medium");
    expect((await load({ memory: 2 })).quality.tier).toBe("medium");
  });

  it("a saved choice wins over the guess, and ?quality wins over both", async () => {
    expect((await load({ saved: { "goon.quality": "low" } })).quality.tier).toBe("low");
    const q = (await load({ saved: { "goon.quality": "low" }, search: "?quality=medium" })).quality;
    expect(q.tier).toBe("medium");
    expect(q.isAuto).toBe(false);
  });

  it("ignores junk in storage and the URL", async () => {
    const q = (await load({ saved: { "goon.quality": "ultra" }, search: "?quality=max" })).quality;
    expect(q.setting).toBe("auto");
    expect(q.tier).toBe("high");
  });

  it("Auto remembers a lower tier it settled on, but never starts higher than the guess", async () => {
    expect((await load({ saved: { "goon.autoTier": "medium" } })).quality.tier).toBe("medium");
    expect((await load({ touch: true, saved: { "goon.autoTier": "high" } })).quality.tier).toBe("low");
  });

  it("never renders above the screen's own pixel ratio or the tier's cap", async () => {
    expect((await load({ dpr: 1 })).quality.pixelRatio).toBe(1);
    expect((await load({ dpr: 3 })).quality.pixelRatio).toBe(2);
    expect((await load({ dpr: 3, touch: true })).quality.pixelRatio).toBe(0.75);
  });

  it("picking a tier saves it and notifies listeners", async () => {
    const { quality, store } = await load();
    const seen: string[] = [];
    quality.onChange((p) => seen.push(p.tier));
    quality.set("low");
    expect(store.get("goon.quality")).toBe("low");
    expect(seen).toEqual(["low"]);
    expect(quality.profile.ssao).toBe(false);
  });
});

describe("Auto governor", () => {
  beforeEach(() => vi.unstubAllGlobals());

  it("leaves a smooth 60 fps alone", async () => {
    const { quality, AutoQuality } = await load({ dpr: 2 });
    const auto = new AutoQuality();
    run(auto, 60, 30);
    expect(quality.tier).toBe("high");
    expect(quality.pixelRatio).toBe(2);
  });

  it("lowers resolution first, then the tier, when frames are slow", async () => {
    const { quality, AutoQuality, store } = await load({ dpr: 2 });
    const auto = new AutoQuality();
    run(auto, 30, 6);
    expect(quality.tier).toBe("high");
    expect(quality.pixelRatio).toBeLessThan(2);
    run(auto, 30, 60);
    expect(quality.tier).not.toBe("high");
    expect(store.get("goon.autoTier")).toBe(quality.tier);
  });

  it("stops at low and its minimum resolution", async () => {
    const { quality, AutoQuality } = await load({ dpr: 2 });
    const auto = new AutoQuality();
    run(auto, 10, 300);
    expect(quality.tier).toBe("low");
    expect(quality.pixelRatio).toBeCloseTo(quality.profile.minPixelRatio);
  });

  it("raises resolution back when there is headroom", async () => {
    const { quality, AutoQuality } = await load({ dpr: 2 });
    const auto = new AutoQuality();
    run(auto, 40, 6);
    const lowered = quality.pixelRatio;
    expect(lowered).toBeLessThan(2);
    run(auto, 60, 40);
    expect(quality.pixelRatio).toBeGreaterThan(lowered);
    expect(quality.tier).toBe("high");
  });

  it("does nothing when the player chose a tier", async () => {
    const { quality, AutoQuality } = await load({ dpr: 2, saved: { "goon.quality": "high" } });
    const auto = new AutoQuality();
    run(auto, 15, 60);
    expect(quality.tier).toBe("high");
    expect(quality.pixelRatio).toBe(2);
  });
});
