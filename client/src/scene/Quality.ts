/**
 * Graphics quality.
 *
 * The player picks Auto, High, Medium or Low on the menu (saved in
 * localStorage); `?quality=high|medium|low|auto` overrides it for one visit.
 *
 * Auto starts from a guess (phones and tablets: low; few cores or little
 * memory: medium; otherwise high, or whatever Auto settled on last time) and
 * then watches the frame rate: it lowers the render resolution a step at a
 * time when frames run slow, raises it again when there is headroom, and drops
 * to the next tier if the lowest resolution still can't keep up.
 *
 * Every tier uses the same PBR materials, HDRI sky, sun and fog, so the look
 * stays the same; lower tiers drop the expensive screen-space passes, shadow
 * resolution and render resolution.
 */
export type QualityTier = "high" | "medium" | "low";
export type QualitySetting = "auto" | QualityTier;

export interface QualityProfile {
  tier: QualityTier;
  /** Screen-space ambient occlusion. */
  ssao: boolean;
  /** MSAA samples on the HDR target (0 = FXAA instead). */
  msaa: number;
  /** Film grain. */
  grain: boolean;
  /** Chromatic aberration and sharpening. */
  lensFx: boolean;
  bloomKernel: number;
  /** Shadow map size per cascade (fixed for the session: chosen at start). */
  shadowSize: number;
  cascades: number;
  /** Distance (m) shadows reach. */
  shadowDistance: number;
  shadowFilter: "high" | "medium" | "low";
  /** Render pixels per CSS pixel: the most this tier draws, and the least Auto lowers it to. */
  maxPixelRatio: number;
  minPixelRatio: number;
  /** Scenery built once at start. */
  skySize: number;
  forestTrees: number;
  bermRocks: number;
}

export const PROFILES: Record<QualityTier, QualityProfile> = {
  high: {
    tier: "high", ssao: true, msaa: 4, grain: true, lensFx: true, bloomKernel: 64,
    shadowSize: 2048, cascades: 3, shadowDistance: 160, shadowFilter: "high",
    maxPixelRatio: 2, minPixelRatio: 1, skySize: 1024, forestTrees: 160, bermRocks: 24,
  },
  medium: {
    tier: "medium", ssao: false, msaa: 4, grain: true, lensFx: false, bloomKernel: 48,
    shadowSize: 2048, cascades: 2, shadowDistance: 120, shadowFilter: "medium",
    maxPixelRatio: 1.5, minPixelRatio: 0.75, skySize: 1024, forestTrees: 100, bermRocks: 16,
  },
  low: {
    tier: "low", ssao: false, msaa: 0, grain: false, lensFx: false, bloomKernel: 32,
    shadowSize: 1024, cascades: 2, shadowDistance: 90, shadowFilter: "low",
    maxPixelRatio: 0.75, minPixelRatio: 0.5, skySize: 512, forestTrees: 40, bermRocks: 8,
  },
};

const TIERS: QualityTier[] = ["high", "medium", "low"];
const SETTING_KEY = "goon.quality";
const AUTO_TIER_KEY = "goon.autoTier";

function storage(): Storage | null {
  try { return window.localStorage; } catch { return null; }
}

function isSetting(v: string | null | undefined): v is QualitySetting {
  return v === "auto" || v === "high" || v === "medium" || v === "low";
}

/** First guess for Auto, from the device alone. */
function guessTier(): QualityTier {
  const coarse = window.matchMedia?.("(pointer: coarse)").matches ?? false;
  const touch = (navigator.maxTouchPoints ?? 0) > 0;
  if (coarse && touch) return "low";
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  if (mem !== undefined && mem < 4) return "medium";
  if ((navigator.hardwareConcurrency ?? 8) < 4) return "medium";
  return "high";
}

type Listener = (profile: QualityProfile) => void;

class Quality {
  setting: QualitySetting;
  profile: QualityProfile;
  /** Current render pixels per CSS pixel (Auto moves it between the tier's min and max). */
  pixelRatio: number;
  /** Profile the scene was built with; things fixed at start read this. */
  readonly initial: QualityProfile;
  private listeners: Listener[] = [];

  constructor() {
    const url = new URLSearchParams(window.location.search).get("quality");
    const saved = storage()?.getItem(SETTING_KEY);
    this.setting = isSetting(url) ? url : isSetting(saved) ? saved : "auto";
    const learned = storage()?.getItem(AUTO_TIER_KEY) as QualityTier | null;
    const tier = this.setting !== "auto" ? this.setting
      : learned && TIERS.includes(learned) && TIERS.indexOf(learned) > TIERS.indexOf(guessTier()) ? learned
      : guessTier();
    this.profile = PROFILES[tier];
    this.initial = this.profile;
    this.pixelRatio = this.maxRatio();
  }

  get tier(): QualityTier { return this.profile.tier; }
  get isAuto(): boolean { return this.setting === "auto"; }

  /** Highest pixel ratio worth drawing on this screen for the current tier. */
  maxRatio(): number {
    return Math.min(window.devicePixelRatio || 1, this.profile.maxPixelRatio);
  }

  minRatio(): number {
    return Math.min(this.maxRatio(), this.profile.minPixelRatio);
  }

  onChange(fn: Listener) { this.listeners.push(fn); }

  /** The player picked a setting on the menu. */
  set(setting: QualitySetting) {
    this.setting = setting;
    storage()?.setItem(SETTING_KEY, setting);
    if (setting === "auto") {
      storage()?.removeItem(AUTO_TIER_KEY);
      this.useTier(guessTier());
    } else {
      this.useTier(setting);
    }
  }

  /** Auto: frames are too slow even at the lowest resolution. Returns false at the bottom. */
  stepDown(): boolean {
    const i = TIERS.indexOf(this.tier);
    if (i >= TIERS.length - 1) return false;
    this.useTier(TIERS[i + 1]);
    storage()?.setItem(AUTO_TIER_KEY, this.tier);
    return true;
  }

  setPixelRatio(r: number) {
    const clamped = Math.max(this.minRatio(), Math.min(this.maxRatio(), r));
    if (Math.abs(clamped - this.pixelRatio) < 1e-3) return;
    this.pixelRatio = clamped;
    this.emit();
  }

  private useTier(tier: QualityTier) {
    this.profile = PROFILES[tier];
    this.pixelRatio = this.maxRatio();
    this.emit();
  }

  private emit() {
    for (const fn of this.listeners) fn(this.profile);
  }
}

export const quality = new Quality();

/**
 * Auto mode's frame-rate governor. Call `tick(dtMs)` every frame; it averages
 * over two-second windows and nudges the render resolution, or the tier.
 */
export class AutoQuality {
  private acc = 0;
  private frames = 0;
  private fastWindows = 0;
  private warmup = 3000;          // ignore shader compiles and loading hitches

  constructor(private slowFps = 48, private fastFps = 57) {}

  tick(dtMs: number) {
    if (!quality.isAuto || document.hidden) return;
    if (this.warmup > 0) { this.warmup -= dtMs; return; }
    this.acc += Math.min(dtMs, 250);
    this.frames++;
    if (this.acc < 2000) return;
    const fps = (this.frames * 1000) / this.acc;
    this.acc = 0;
    this.frames = 0;

    if (fps < this.slowFps) {
      this.fastWindows = 0;
      if (quality.pixelRatio > quality.minRatio() + 1e-3) {
        // Pixel cost scales with ratio², so step by how far off we are
        const step = Math.max(0.75, Math.min(0.92, Math.sqrt(fps / 60)));
        quality.setPixelRatio(quality.pixelRatio * step);
      } else if (quality.stepDown()) {
        this.warmup = 2000;
      }
    } else if (fps >= this.fastFps) {
      if (++this.fastWindows >= 3 && quality.pixelRatio < quality.maxRatio() - 1e-3) {
        this.fastWindows = 0;
        quality.setPixelRatio(quality.pixelRatio * 1.1);
      }
    } else {
      this.fastWindows = 0;
    }
  }
}
