/**
 * Render quality tier.
 *
 *  - `?quality=high` / `?quality=low` forces a tier.
 *  - Otherwise phones/tablets (coarse pointer + touch) and machines with
 *    little memory or few cores get "low"; everything else gets "high".
 *
 * High: SSAO, 3 shadow cascades at 2048, MSAA, film grain, full-res.
 * Low:  no SSAO, 2 cascades at 1024, FXAA, slightly reduced render scale.
 * Both tiers use the same PBR materials, HDRI sky and lighting so the look
 * is consistent; low only drops the expensive screen-space passes.
 */
export type QualityTier = "high" | "low";

function detect(): QualityTier {
  const q = new URLSearchParams(window.location.search).get("quality");
  if (q === "high" || q === "low") return q;
  const coarse = window.matchMedia?.("(pointer: coarse)").matches ?? false;
  const touch = (navigator.maxTouchPoints ?? 0) > 0;
  if (coarse && touch) return "low";
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  if (mem !== undefined && mem < 4) return "low";
  if ((navigator.hardwareConcurrency ?? 8) < 4) return "low";
  return "high";
}

export const QUALITY: QualityTier = detect();
export const isHighQuality = QUALITY === "high";
