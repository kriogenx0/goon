/**
 * shared/src/battleRoyale.ts
 *
 * Pure, deterministic helpers for the battle royale game flow: drop-in flight
 * path, zone selection, loot rarity and loot spot generation. Shared so the
 * server can simulate and the client can preview (minimap, drop ship).
 */

import { BUILDINGS } from "./map";
import { POI_LOOT_SPOTS, STRUCTURE_BOXES, LootTier } from "./pois";
import { WORLD_SIZE } from "./constants";
import { WEAPONS, WeaponDef } from "./weapons";

// ── Modes ────────────────────────────────────────────────────────────────────

/** Room names / gameMode values that run the battle royale ruleset. */
export function isBattleRoyaleMode(mode: string): boolean {
  return mode === "br" || mode === "game" || mode === "br_squads";
}

// ── Seeded RNG ───────────────────────────────────────────────────────────────

export type Rng = () => number;

/** mulberry32 — small, fast, deterministic PRNG returning [0, 1). */
export function createRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── Drop-in ──────────────────────────────────────────────────────────────────

export const DROP_ALTITUDE = 110;          // metres above ground the drop ship flies
export const DROP_SHIP_SPEED = 24;         // m/s along the flight path
export const DROP_PATH_HALF_LENGTH = 160;  // path runs from -L to +L through a point near the centre
export const GLIDE_FALL_SPEED = 14;        // m/s straight-and-level glide
export const GLIDE_DIVE_FALL_SPEED = 38;   // m/s when looking straight down
export const GLIDE_HORIZONTAL_SPEED = 16;  // m/s steering speed while level
export const GLIDE_DIVE_HORIZONTAL_SPEED = 7;

/** dropState values on PlayerSchema. */
export const DROP_STATE = { NONE: 0, IN_SHIP: 1, GLIDING: 2 } as const;

export interface FlightPath {
  startX: number; startZ: number;
  endX: number;   endZ: number;
}

/** A straight line across the map passing within 40 m of the centre, random heading. */
export function createFlightPath(rng: Rng): FlightPath {
  const heading = rng() * Math.PI * 2;
  const offset = (rng() - 0.5) * 80;
  // Perpendicular offset keeps the path near — but not always through — the centre
  const px = Math.cos(heading + Math.PI / 2) * offset;
  const pz = Math.sin(heading + Math.PI / 2) * offset;
  const dx = Math.cos(heading) * DROP_PATH_HALF_LENGTH;
  const dz = Math.sin(heading) * DROP_PATH_HALF_LENGTH;
  return { startX: px - dx, startZ: pz - dz, endX: px + dx, endZ: pz + dz };
}

export function flightPathLength(p: FlightPath): number {
  return Math.hypot(p.endX - p.startX, p.endZ - p.startZ);
}

export function pointOnFlightPath(p: FlightPath, t: number): { x: number; z: number } {
  const c = Math.max(0, Math.min(1, t));
  return { x: p.startX + (p.endX - p.startX) * c, z: p.startZ + (p.endZ - p.startZ) * c };
}

/**
 * Glide velocity from look pitch. pitch < 0 = looking down = dive faster
 * but steer slower; level flight glides further.
 */
export function glideVelocity(pitch: number): { fall: number; horizontal: number } {
  const dive = Math.max(0, Math.min(1, -pitch / (Math.PI / 2.2)));
  return {
    fall: GLIDE_FALL_SPEED + (GLIDE_DIVE_FALL_SPEED - GLIDE_FALL_SPEED) * dive,
    horizontal: GLIDE_HORIZONTAL_SPEED + (GLIDE_DIVE_HORIZONTAL_SPEED - GLIDE_HORIZONTAL_SPEED) * dive,
  };
}

// ── Zone ─────────────────────────────────────────────────────────────────────

/**
 * Pick the next safe-zone centre so the next circle lies fully inside the
 * current one. Keeps clear of the world edge.
 */
export function pickNextZoneCenter(
  cx: number, cz: number, radius: number, nextRadius: number, rng: Rng,
): { x: number; z: number } {
  const maxOffset = Math.max(0, radius - nextRadius);
  const limit = WORLD_SIZE / 2 - nextRadius - 5;
  // sqrt for uniform distribution over the disc
  const r = Math.sqrt(rng()) * maxOffset;
  const a = rng() * Math.PI * 2;
  let x = cx + Math.cos(a) * r;
  let z = cz + Math.sin(a) * r;
  if (limit > 0) {
    x = Math.max(-limit, Math.min(limit, x));
    z = Math.max(-limit, Math.min(limit, z));
  }
  return { x, z };
}

// ── Loot rarity ──────────────────────────────────────────────────────────────

export type Rarity = "common" | "uncommon" | "rare" | "epic" | "legendary";
export const RARITIES: Rarity[] = ["common", "uncommon", "rare", "epic", "legendary"];
export const RARITY_COLORS: Record<Rarity, string> = {
  common: "#c8c8c8",
  uncommon: "#5fd35f",
  rare: "#4aa3ff",
  epic: "#b66cff",
  legendary: "#ffb83d",
};

// Grounded tiers: legendary is the best real-world hardware, not sci-fi.
const RARITY_OVERRIDES: Record<string, Rarity> = {
  knife: "common",
  sawnoff: "common",
  flintlock: "common",
  musket: "common",
  deserteagle: "uncommon",
  sw29: "uncommon",
  scarh: "epic",
  aug: "epic",
  m24: "epic",
  rocketlauncher: "epic",
  awp: "legendary",
  barrettm82: "legendary",
};

const CATEGORY_RARITY: Record<string, Rarity> = {
  pistol: "common",
  oldschool: "common",
  smg: "uncommon",
  shotgun: "uncommon",
  rifle: "rare",
  sniper: "rare",
  explosive: "rare",
  scifi: "legendary",
  melee: "common",
};

/** Fictional / sci-fi guns stay out of battle royale loot to keep it grounded. */
const NON_LOOT_WEAPONS = new Set([
  "knife", "tripbomb", "grenade",
  "plasmagun", "railgun", "lasergun", "antimatterrifle",
  "quantumsniper", "kineticdisruptor", "havocar", "spectresmg",
]);

export function getWeaponRarity(def: WeaponDef): Rarity {
  return RARITY_OVERRIDES[def.name] ?? CATEGORY_RARITY[def.category] ?? "common";
}

/** Ground loot weights — most of the map is pistols/SMGs, a few rifles, rare snipers. */
export const GROUND_RARITY_WEIGHTS: Record<Rarity, number> = {
  common: 46, uncommon: 32, rare: 17, epic: 5, legendary: 0.6,
};
/** Supply drops only carry the good stuff. */
export const SUPPLY_DROP_RARITY_WEIGHTS: Record<Rarity, number> = {
  common: 0, uncommon: 0, rare: 0, epic: 50, legendary: 50,
};

/** Weapons that can show up as loot: real-world guns only (no knife, no sci-fi). */
export function lootableWeapons(): WeaponDef[] {
  return WEAPONS.filter(w => !NON_LOOT_WEAPONS.has(w.name) && w.category !== "scifi");
}

export function rollRarity(weights: Record<Rarity, number>, rng: Rng): Rarity {
  const total = RARITIES.reduce((s, r) => s + weights[r], 0);
  let roll = rng() * total;
  for (const r of RARITIES) {
    roll -= weights[r];
    if (roll < 0) return r;
  }
  return "common";
}

export function rollWeapon(weights: Record<Rarity, number>, rng: Rng): WeaponDef {
  const pool = lootableWeapons();
  // Retry a few times if the rolled tier is empty
  for (let attempt = 0; attempt < 5; attempt++) {
    const rarity = rollRarity(weights, rng);
    const tier = pool.filter(w => getWeaponRarity(w) === rarity);
    if (tier.length) return tier[Math.floor(rng() * tier.length)];
  }
  return pool[Math.floor(rng() * pool.length)];
}

// ── Attachments ──────────────────────────────────────────────────────────────

/** Player-wide attachments (bitmask on PlayerSchema.attachments). They boost every gun you carry. */
export const ATTACHMENTS = {
  grip:    { bit: 1 << 0, displayName: "Vertical Grip",   description: "-40% recoil and spread" },
  barrel:  { bit: 1 << 1, displayName: "Long Barrel",     description: "+35% effective range" },
  scope:   { bit: 1 << 2, displayName: "4x Scope",        description: "Deeper zoom, tighter aim when aiming" },
  extmag:  { bit: 1 << 3, displayName: "Extended Mag",    description: "+50% magazine capacity" },
} as const;
export type AttachmentName = keyof typeof ATTACHMENTS;
export const ATTACHMENT_NAMES = Object.keys(ATTACHMENTS) as AttachmentName[];

export function hasAttachment(mask: number, name: AttachmentName): boolean {
  return (mask & ATTACHMENTS[name].bit) !== 0;
}

/** Magazine capacity for a weapon given the player's attachments (capped to uint8). */
export function effectiveMagCapacity(def: WeaponDef, attachmentMask: number): number {
  if (def.category === "melee") return def.magCapacity;
  const cap = hasAttachment(attachmentMask, "extmag") ? Math.round(def.magCapacity * 1.5) : def.magCapacity;
  return Math.min(255, cap);
}

// ── Loot spots ───────────────────────────────────────────────────────────────

export interface LootSpot {
  x: number; z: number; indoor: boolean;
  /** Floor height for spots on upper floors, roofs and towers (terrain height when absent). */
  y?: number;
  tier?: LootTier;
}

/** Military-grade ground loot (Fort Kessler, Radio Hill): fewer commons, more rares. */
export const HIGH_TIER_RARITY_WEIGHTS: Record<Rarity, number> = {
  common: 12, uncommon: 30, rare: 34, epic: 20, legendary: 4,
};

/**
 * Where loot can appear: a few spots inside every building (most loot is
 * indoors, so you search houses) plus a light scatter on streets and fields.
 */
export function generateLootSpots(rng: Rng): LootSpot[] {
  const spots: LootSpot[] = [];
  const margin = 1.2;
  for (const b of BUILDINGS) {
    const count = 2 + Math.floor(rng() * 2); // 2–3 spots per house
    for (let i = 0; i < count; i++) {
      spots.push({
        x: b.x + (rng() - 0.5) * (b.w - margin * 2),
        z: b.z + (rng() - 0.5) * (b.d - margin * 2),
        indoor: true,
      });
    }
  }
  // Hand-placed spots in the points of interest (floors, roofs, towers, containers).
  for (const s of POI_LOOT_SPOTS) spots.push({ x: s.x, z: s.z, y: s.y, indoor: true, tier: s.tier });
  // Outdoor scatter, avoiding building footprints and structures
  const half = WORLD_SIZE / 2 - 15;
  let placed = 0;
  for (let attempt = 0; attempt < 400 && placed < 40; attempt++) {
    const x = (rng() * 2 - 1) * half;
    const z = (rng() * 2 - 1) * half;
    if (isInsideBuilding(x, z, 1.5) || insideStructure(x, z, 1)) continue;
    spots.push({ x, z, indoor: false });
    placed++;
  }
  return spots;
}

/** Is (x, z) within `pad` of any point-of-interest structure box? */
export function insideStructure(x: number, z: number, pad = 0): boolean {
  for (const s of STRUCTURE_BOXES) {
    if (Math.abs(x - s.x) <= s.w / 2 + pad && Math.abs(z - s.z) <= s.d / 2 + pad) return true;
  }
  return false;
}

export function isInsideBuilding(x: number, z: number, pad = 0): boolean {
  for (const b of BUILDINGS) {
    if (Math.abs(x - b.x) <= b.w / 2 + pad && Math.abs(z - b.z) <= b.d / 2 + pad) return true;
  }
  return false;
}

/** Resolve the exact weapon a weapon pickup represents. */
export function pickupWeaponDef(p: { weaponId: number; weaponType: string }): WeaponDef | undefined {
  if (p.weaponId !== undefined && p.weaponId !== 255) {
    const byId = WEAPONS.find(w => w.id === p.weaponId);
    if (byId) return byId;
  }
  return WEAPONS.find(w => w.ammoType === p.weaponType);
}
