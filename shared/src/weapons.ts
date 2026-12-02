export type AmmoType =
  | "9mm"       // Glock 17, 2011, M9, P226, CZ75, Walther P99, MP5, UZI, PP-Bizon, Scorpion EVO
  | "45acp"     // Colt 1911, 2011 (45), M&P45, HK USP
  | "50ae"      // Desert Eagle .50 AE
  | "44mag"     // S&W Model 29, Colt SAA revolver
  | "556nato"   // M4A1, AUG, FAMAS, G36C, Spectre AR, Havoc AR
  | "762x39"    // AK-47, Galil AR, AKM
  | "762x51"    // SCAR-H, FAL, M14
  | "3006"      // M1 Garand (30-06)
  | "338lapua"  // AWP, CheyTac-inspired
  | "50bmg"     // Barrett M82
  | "12gauge"   // Remington 870, SPAS-12, sawn-off
  | "musketball"// Brown Bess musket, flintlock pistol
  | "grenade"
  | "rocket"
  | "trip"
  | "plasma"
  | "rail"
  | "laser"
  | "quark"     // made-up
  | "antimatter"; // made-up

export const AMMO_TYPES: AmmoType[] = [
  "9mm", "45acp", "50ae", "44mag",
  "556nato", "762x39", "762x51", "3006", "338lapua", "50bmg",
  "12gauge", "musketball",
  "grenade", "rocket", "trip",
  "plasma", "rail", "laser", "quark", "antimatter",
];

export type WeaponCategory = "pistol" | "smg" | "rifle" | "sniper" | "shotgun" | "heavy" | "melee" | "explosive" | "scifi" | "oldschool";

export interface WeaponDef {
  id: number;
  name: string;
  displayName: string;
  category: WeaponCategory;
  ammoType: AmmoType;
  ammoTypeIndex: number;
  magCapacity: number;
  fireRateHz: number;
  reloadTimeMs: number;
  loadBulletTimeMs: number;
  projectileSpeed: number;
  isHitscan: boolean;
  damage: number;
  splashRadius: number;
  maxRange: number;
  isFullAuto: boolean;
  /** Pitch kick per shot in radians. Computed if not specified. */
  recoil?: number;
  primitiveShape: "box" | "cylinder" | "sphere";
  description: string;
}

const idx = (t: AmmoType) => AMMO_TYPES.indexOf(t);

export const WEAPONS: WeaponDef[] = [
  // ── PISTOLS ───────────────────────────────────────────────────────────────
  {
    id: 0, name: "glock17", displayName: "Glock 17", category: "pistol",
    ammoType: "9mm", ammoTypeIndex: idx("9mm"),
    magCapacity: 17, fireRateHz: 5, reloadTimeMs: 1600, loadBulletTimeMs: 250,
    projectileSpeed: 0, isHitscan: true, damage: 22, splashRadius: 0, maxRange: 35,
    isFullAuto: false, primitiveShape: "box", description: "9mm semi-auto, high capacity",
  },
  {
    id: 1, name: "colt1911", displayName: "Colt 1911", category: "pistol",
    ammoType: "45acp", ammoTypeIndex: idx("45acp"),
    magCapacity: 7, fireRateHz: 4, reloadTimeMs: 1800, loadBulletTimeMs: 300,
    projectileSpeed: 0, isHitscan: true, damage: 32, splashRadius: 0, maxRange: 30,
    isFullAuto: false, primitiveShape: "box", description: ".45 ACP classic 1911",
  },
  {
    id: 2, name: "2011", displayName: "2011", category: "pistol",
    ammoType: "9mm", ammoTypeIndex: idx("9mm"),
    magCapacity: 20, fireRateHz: 6, reloadTimeMs: 1500, loadBulletTimeMs: 240,
    projectileSpeed: 0, isHitscan: true, damage: 24, splashRadius: 0, maxRange: 35,
    isFullAuto: false, primitiveShape: "box", description: "Double-stack 2011, 20-round 9mm",
  },
  {
    id: 3, name: "deserteagle", displayName: "Desert Eagle", category: "pistol",
    ammoType: "50ae", ammoTypeIndex: idx("50ae"),
    magCapacity: 7, fireRateHz: 3, reloadTimeMs: 2000, loadBulletTimeMs: 400,
    projectileSpeed: 0, isHitscan: true, damage: 52, splashRadius: 0, maxRange: 40,
    isFullAuto: false, primitiveShape: "box", description: ".50 AE hand cannon",
    recoil: 0.040,
  },
  {
    id: 4, name: "sig226", displayName: "SIG P226", category: "pistol",
    ammoType: "9mm", ammoTypeIndex: idx("9mm"),
    magCapacity: 15, fireRateHz: 5, reloadTimeMs: 1600, loadBulletTimeMs: 250,
    projectileSpeed: 0, isHitscan: true, damage: 23, splashRadius: 0, maxRange: 35,
    isFullAuto: false, primitiveShape: "box", description: "SIG Sauer P226 9mm",
  },
  {
    id: 5, name: "cz75", displayName: "CZ 75", category: "pistol",
    ammoType: "9mm", ammoTypeIndex: idx("9mm"),
    magCapacity: 16, fireRateHz: 5, reloadTimeMs: 1600, loadBulletTimeMs: 250,
    projectileSpeed: 0, isHitscan: true, damage: 22, splashRadius: 0, maxRange: 35,
    isFullAuto: false, primitiveShape: "box", description: "Czech classic, smooth trigger",
  },
  {
    id: 6, name: "walther", displayName: "Walther P99", category: "pistol",
    ammoType: "9mm", ammoTypeIndex: idx("9mm"),
    magCapacity: 16, fireRateHz: 5, reloadTimeMs: 1600, loadBulletTimeMs: 250,
    projectileSpeed: 0, isHitscan: true, damage: 22, splashRadius: 0, maxRange: 35,
    isFullAuto: false, primitiveShape: "box", description: "German precision 9mm",
  },
  {
    id: 7, name: "sw29", displayName: "S&W Model 29", category: "pistol",
    ammoType: "44mag", ammoTypeIndex: idx("44mag"),
    magCapacity: 6, fireRateHz: 2.5, reloadTimeMs: 3000, loadBulletTimeMs: 400,
    projectileSpeed: 0, isHitscan: true, damage: 55, splashRadius: 0, maxRange: 40,
    isFullAuto: false, primitiveShape: "cylinder", description: ".44 Magnum revolver — makes your day",
  },

  // ── SMGs ──────────────────────────────────────────────────────────────────
  {
    id: 8, name: "mp5", displayName: "MP5", category: "smg",
    ammoType: "9mm", ammoTypeIndex: idx("9mm"),
    magCapacity: 30, fireRateHz: 13, reloadTimeMs: 2000, loadBulletTimeMs: 250,
    projectileSpeed: 0, isHitscan: true, damage: 20, splashRadius: 0, maxRange: 40,
    isFullAuto: true, primitiveShape: "box", description: "Classic 9mm SMG, high ROF",
  },
  {
    id: 9, name: "ump45", displayName: "UMP-45", category: "smg",
    ammoType: "45acp", ammoTypeIndex: idx("45acp"),
    magCapacity: 25, fireRateHz: 10, reloadTimeMs: 2000, loadBulletTimeMs: 300,
    projectileSpeed: 0, isHitscan: true, damage: 28, splashRadius: 0, maxRange: 40,
    isFullAuto: true, primitiveShape: "box", description: "Compact .45 ACP SMG",
  },
  {
    id: 10, name: "p90", displayName: "P90", category: "smg",
    ammoType: "9mm", ammoTypeIndex: idx("9mm"),
    magCapacity: 50, fireRateHz: 15, reloadTimeMs: 2200, loadBulletTimeMs: 200,
    projectileSpeed: 0, isHitscan: true, damage: 16, splashRadius: 0, maxRange: 40,
    isFullAuto: true, primitiveShape: "box", description: "FN P90, 50-round bullpup",
  },
  {
    id: 11, name: "skorpion", displayName: "Scorpion EVO", category: "smg",
    ammoType: "9mm", ammoTypeIndex: idx("9mm"),
    magCapacity: 30, fireRateHz: 16, reloadTimeMs: 1800, loadBulletTimeMs: 230,
    projectileSpeed: 0, isHitscan: true, damage: 17, splashRadius: 0, maxRange: 35,
    isFullAuto: true, primitiveShape: "box", description: "CZ Scorpion EVO, compact and fast",
  },
  {
    id: 12, name: "spectresmg", displayName: "Spectre SMG", category: "smg",
    ammoType: "9mm", ammoTypeIndex: idx("9mm"),
    magCapacity: 40, fireRateHz: 18, reloadTimeMs: 2000, loadBulletTimeMs: 210,
    projectileSpeed: 0, isHitscan: true, damage: 15, splashRadius: 0, maxRange: 35,
    isFullAuto: true, primitiveShape: "box", description: "Made-up: ultra-compact high-cap SMG",
  },

  // ── ASSAULT RIFLES ────────────────────────────────────────────────────────
  {
    id: 13, name: "ak47", displayName: "AK-47", category: "rifle",
    ammoType: "762x39", ammoTypeIndex: idx("762x39"),
    magCapacity: 30, fireRateHz: 10, reloadTimeMs: 2000, loadBulletTimeMs: 300,
    projectileSpeed: 0, isHitscan: true, damage: 28, splashRadius: 0, maxRange: 60,
    isFullAuto: true, primitiveShape: "box", description: "7.62x39 Soviet workhorse",
  },
  {
    id: 14, name: "m4a1", displayName: "M4A1", category: "rifle",
    ammoType: "556nato", ammoTypeIndex: idx("556nato"),
    magCapacity: 30, fireRateHz: 12, reloadTimeMs: 2000, loadBulletTimeMs: 280,
    projectileSpeed: 0, isHitscan: true, damage: 24, splashRadius: 0, maxRange: 65,
    isFullAuto: true, primitiveShape: "box", description: "5.56 NATO, American standard",
  },
  {
    id: 15, name: "aug", displayName: "AUG", category: "rifle",
    ammoType: "556nato", ammoTypeIndex: idx("556nato"),
    magCapacity: 30, fireRateHz: 11, reloadTimeMs: 2100, loadBulletTimeMs: 280,
    projectileSpeed: 0, isHitscan: true, damage: 25, splashRadius: 0, maxRange: 68,
    isFullAuto: true, primitiveShape: "box", description: "Austrian bullpup with built-in scope",
  },
  {
    id: 16, name: "famas", displayName: "FAMAS", category: "rifle",
    ammoType: "556nato", ammoTypeIndex: idx("556nato"),
    magCapacity: 25, fireRateHz: 14, reloadTimeMs: 2000, loadBulletTimeMs: 260,
    projectileSpeed: 0, isHitscan: true, damage: 22, splashRadius: 0, maxRange: 60,
    isFullAuto: true, primitiveShape: "box", description: "French bullpup, very high ROF",
  },
  {
    id: 17, name: "g36c", displayName: "G36C", category: "rifle",
    ammoType: "556nato", ammoTypeIndex: idx("556nato"),
    magCapacity: 30, fireRateHz: 11, reloadTimeMs: 2000, loadBulletTimeMs: 280,
    projectileSpeed: 0, isHitscan: true, damage: 24, splashRadius: 0, maxRange: 60,
    isFullAuto: true, primitiveShape: "box", description: "HK G36C compact 5.56",
  },
  {
    id: 18, name: "galil", displayName: "Galil AR", category: "rifle",
    ammoType: "762x39", ammoTypeIndex: idx("762x39"),
    magCapacity: 35, fireRateHz: 10, reloadTimeMs: 2000, loadBulletTimeMs: 300,
    projectileSpeed: 0, isHitscan: true, damage: 27, splashRadius: 0, maxRange: 60,
    isFullAuto: true, primitiveShape: "box", description: "Israeli AK-variant",
  },
  {
    id: 19, name: "scarh", displayName: "SCAR-H", category: "rifle",
    ammoType: "762x51", ammoTypeIndex: idx("762x51"),
    magCapacity: 20, fireRateHz: 9, reloadTimeMs: 2300, loadBulletTimeMs: 320,
    projectileSpeed: 0, isHitscan: true, damage: 36, splashRadius: 0, maxRange: 70,
    isFullAuto: true, primitiveShape: "box", description: "FN SCAR-H 7.62 NATO, hard hitting",
  },
  {
    id: 20, name: "havocar", displayName: "Havoc AR", category: "rifle",
    ammoType: "556nato", ammoTypeIndex: idx("556nato"),
    magCapacity: 45, fireRateHz: 13, reloadTimeMs: 2100, loadBulletTimeMs: 260,
    projectileSpeed: 0, isHitscan: true, damage: 21, splashRadius: 0, maxRange: 58,
    isFullAuto: true, primitiveShape: "box", description: "Made-up: lightweight 45-round drum rifle",
  },
  {
    id: 21, name: "kineticdisruptor", displayName: "Kinetic Disruptor", category: "rifle",
    ammoType: "762x51", ammoTypeIndex: idx("762x51"),
    magCapacity: 20, fireRateHz: 8, reloadTimeMs: 2500, loadBulletTimeMs: 350,
    projectileSpeed: 0, isHitscan: true, damage: 42, splashRadius: 0.8, maxRange: 65,
    isFullAuto: true, primitiveShape: "box", description: "Made-up: fires explosive micro-rounds",
  },

  // ── SNIPER RIFLES ─────────────────────────────────────────────────────────
  {
    id: 22, name: "awp", displayName: "AWP", category: "sniper",
    ammoType: "338lapua", ammoTypeIndex: idx("338lapua"),
    magCapacity: 10, fireRateHz: 0.7, reloadTimeMs: 3000, loadBulletTimeMs: 600,
    projectileSpeed: 0, isHitscan: true, damage: 110, splashRadius: 0, maxRange: 120,
    isFullAuto: false, primitiveShape: "box", description: ".338 Lapua bolt-action, 1-shot most",
  },
  {
    id: 23, name: "m24", displayName: "M24 SWS", category: "sniper",
    ammoType: "338lapua", ammoTypeIndex: idx("338lapua"),
    magCapacity: 10, fireRateHz: 0.6, reloadTimeMs: 3500, loadBulletTimeMs: 650,
    projectileSpeed: 0, isHitscan: true, damage: 105, splashRadius: 0, maxRange: 130,
    isFullAuto: false, primitiveShape: "box", description: "US Army .338, excellent accuracy",
  },
  {
    id: 24, name: "barrettm82", displayName: "Barrett M82", category: "sniper",
    ammoType: "50bmg", ammoTypeIndex: idx("50bmg"),
    magCapacity: 10, fireRateHz: 1, reloadTimeMs: 4000, loadBulletTimeMs: 800,
    projectileSpeed: 0, isHitscan: true, damage: 150, splashRadius: 0, maxRange: 150,
    isFullAuto: false, primitiveShape: "box", description: ".50 BMG semi-auto — destroys everything",
  },
  {
    id: 25, name: "quantumsniper", displayName: "Quantum Sniper", category: "sniper",
    ammoType: "quark", ammoTypeIndex: idx("quark"),
    magCapacity: 3, fireRateHz: 0.5, reloadTimeMs: 4000, loadBulletTimeMs: 1000,
    projectileSpeed: 0, isHitscan: true, damage: 200, splashRadius: 0, maxRange: 200,
    isFullAuto: false, primitiveShape: "box", description: "Made-up: fires quark slugs, ignores armor",
  },

  // ── SHOTGUNS ──────────────────────────────────────────────────────────────
  {
    id: 26, name: "rem870", displayName: "Remington 870", category: "shotgun",
    ammoType: "12gauge", ammoTypeIndex: idx("12gauge"),
    magCapacity: 6, fireRateHz: 1.2, reloadTimeMs: 500, loadBulletTimeMs: 600,
    projectileSpeed: 0, isHitscan: true, damage: 70, splashRadius: 0, maxRange: 18,
    isFullAuto: false, primitiveShape: "cylinder", description: "Pump-action 12-gauge, close range terror",
  },
  {
    id: 27, name: "spas12", displayName: "SPAS-12", category: "shotgun",
    ammoType: "12gauge", ammoTypeIndex: idx("12gauge"),
    magCapacity: 8, fireRateHz: 1.5, reloadTimeMs: 600, loadBulletTimeMs: 600,
    projectileSpeed: 0, isHitscan: true, damage: 65, splashRadius: 0, maxRange: 16,
    isFullAuto: false, primitiveShape: "cylinder", description: "Semi-auto or pump, versatile shotgun",
  },
  {
    id: 28, name: "sawnoff", displayName: "Sawn-off", category: "shotgun",
    ammoType: "12gauge", ammoTypeIndex: idx("12gauge"),
    magCapacity: 2, fireRateHz: 1.8, reloadTimeMs: 1500, loadBulletTimeMs: 700,
    projectileSpeed: 0, isHitscan: true, damage: 90, splashRadius: 0, maxRange: 10,
    isFullAuto: false, primitiveShape: "cylinder", description: "Double-barrel sawn-off, massive point-blank damage",
  },

  // ── OLD SCHOOL ────────────────────────────────────────────────────────────
  {
    id: 29, name: "m1garand", displayName: "M1 Garand", category: "oldschool",
    ammoType: "3006", ammoTypeIndex: idx("3006"),
    magCapacity: 8, fireRateHz: 3, reloadTimeMs: 2800, loadBulletTimeMs: 400,
    projectileSpeed: 0, isHitscan: true, damage: 48, splashRadius: 0, maxRange: 80,
    isFullAuto: false, primitiveShape: "box", description: "WWII semi-auto .30-06 en-bloc clip",
  },
  {
    id: 30, name: "winchester", displayName: "Winchester '94", category: "oldschool",
    ammoType: "44mag", ammoTypeIndex: idx("44mag"),
    magCapacity: 13, fireRateHz: 1.8, reloadTimeMs: 4000, loadBulletTimeMs: 500,
    projectileSpeed: 0, isHitscan: true, damage: 44, splashRadius: 0, maxRange: 55,
    isFullAuto: false, primitiveShape: "box", description: "Lever-action .44, load one at a time",
  },
  {
    id: 31, name: "musket", displayName: "Brown Bess Musket", category: "oldschool",
    ammoType: "musketball", ammoTypeIndex: idx("musketball"),
    magCapacity: 1, fireRateHz: 0.3, reloadTimeMs: 5000, loadBulletTimeMs: 1500,
    projectileSpeed: 0, isHitscan: true, damage: 90, splashRadius: 0, maxRange: 30,
    isFullAuto: false, primitiveShape: "box", description: "Black powder musket — one shot, painfully slow reload",
  },
  {
    id: 32, name: "flintlock", displayName: "Flintlock Pistol", category: "oldschool",
    ammoType: "musketball", ammoTypeIndex: idx("musketball"),
    magCapacity: 1, fireRateHz: 0.2, reloadTimeMs: 6000, loadBulletTimeMs: 2000,
    projectileSpeed: 0, isHitscan: true, damage: 75, splashRadius: 0, maxRange: 15,
    isFullAuto: false, primitiveShape: "box", description: "Single-shot flintlock, reload is an art",
  },

  // ── EXPLOSIVES ────────────────────────────────────────────────────────────
  {
    id: 33, name: "grenade", displayName: "Grenade", category: "explosive",
    ammoType: "grenade", ammoTypeIndex: idx("grenade"),
    magCapacity: 1, fireRateHz: 0.5, reloadTimeMs: 0, loadBulletTimeMs: 500,
    projectileSpeed: 15, isHitscan: false, damage: 80, splashRadius: 3, maxRange: 40,
    isFullAuto: false, primitiveShape: "sphere", description: "3-second fuse, physics grenade",
  },
  {
    id: 34, name: "rocketlauncher", displayName: "Rocket Launcher", category: "explosive",
    ammoType: "rocket", ammoTypeIndex: idx("rocket"),
    magCapacity: 1, fireRateHz: 0.8, reloadTimeMs: 3000, loadBulletTimeMs: 1000,
    projectileSpeed: 25, isHitscan: false, damage: 120, splashRadius: 5, maxRange: 80,
    isFullAuto: false, primitiveShape: "cylinder", description: "Lock 'n' load, massive splash",
  },
  {
    id: 35, name: "tripbomb", displayName: "Trip Bomb", category: "explosive",
    ammoType: "trip", ammoTypeIndex: idx("trip"),
    magCapacity: 1, fireRateHz: 0.5, reloadTimeMs: 0, loadBulletTimeMs: 800,
    projectileSpeed: 0, isHitscan: false, damage: 60, splashRadius: 2, maxRange: 0,
    isFullAuto: false, primitiveShape: "box", description: "Place on floor, triggers on crossing",
  },

  // ── SCI-FI ────────────────────────────────────────────────────────────────
  {
    id: 36, name: "plasmagun", displayName: "Plasma Gun", category: "scifi",
    ammoType: "plasma", ammoTypeIndex: idx("plasma"),
    magCapacity: 20, fireRateHz: 8, reloadTimeMs: 1500, loadBulletTimeMs: 200,
    projectileSpeed: 40, isHitscan: false, damage: 22, splashRadius: 0.5, maxRange: 50,
    isFullAuto: true, primitiveShape: "cylinder", description: "Superheated plasma bolts",
  },
  {
    id: 37, name: "railgun", displayName: "Rail Gun", category: "scifi",
    ammoType: "rail", ammoTypeIndex: idx("rail"),
    magCapacity: 5, fireRateHz: 1, reloadTimeMs: 2500, loadBulletTimeMs: 800,
    projectileSpeed: 0, isHitscan: true, damage: 95, splashRadius: 0, maxRange: 100,
    isFullAuto: false, primitiveShape: "box", description: "Electromagnetic slug, penetrates all players",
  },
  {
    id: 38, name: "lasergun", displayName: "Laser Gun", category: "scifi",
    ammoType: "laser", ammoTypeIndex: idx("laser"),
    magCapacity: 40, fireRateHz: 20, reloadTimeMs: 1000, loadBulletTimeMs: 100,
    projectileSpeed: 0, isHitscan: true, damage: 12, splashRadius: 0, maxRange: 50,
    isFullAuto: true, primitiveShape: "cylinder", description: "Continuous laser beam, high DPS",
  },
  {
    id: 39, name: "antimatterrifle", displayName: "Anti-Matter Rifle", category: "scifi",
    ammoType: "antimatter", ammoTypeIndex: idx("antimatter"),
    magCapacity: 4, fireRateHz: 0.8, reloadTimeMs: 3500, loadBulletTimeMs: 1200,
    projectileSpeed: 30, isHitscan: false, damage: 180, splashRadius: 4, maxRange: 90,
    isFullAuto: false, primitiveShape: "box", description: "Made-up: anti-matter bolt, massive explosion",
  },
  // ── MELEE ─────────────────────────────────────────────────────────────────
  {
    id: 40, name: "knife", displayName: "Knife", category: "melee" as any,
    ammoType: "9mm", ammoTypeIndex: idx("9mm"), // ammo doesn't matter for melee
    magCapacity: 1, fireRateHz: 2, reloadTimeMs: 0, loadBulletTimeMs: 0,
    projectileSpeed: 0, isHitscan: true, damage: 40, splashRadius: 0, maxRange: 1.8,
    isFullAuto: false, primitiveShape: "box", description: "Starting knife — always in slot 3",
    recoil: 0,
  },
];

export function getWeapon(id: number): WeaponDef {
  const w = WEAPONS.find(w => w.id === id);
  if (!w) throw new Error(`Unknown weapon id ${id}`);
  return w;
}

export function getWeaponByName(name: string): WeaponDef | undefined {
  return WEAPONS.find(w => w.name === name);
}

export function getWeaponsByCategory(cat: WeaponCategory): WeaponDef[] {
  return WEAPONS.filter(w => w.category === cat);
}

/**
 * Returns per-shot pitch kick in radians for recoil.
 * Uses the weapon's optional `recoil` override, otherwise computes from damage + category.
 */
export function getRecoil(def: WeaponDef): number {
  if (def.recoil !== undefined) return def.recoil;
  // Base recoil from category
  const base: Partial<Record<WeaponCategory, number>> = {
    pistol:    0.012,
    smg:       0.007,
    rifle:     0.013,
    sniper:    0.035,
    shotgun:   0.032,
    oldschool: 0.040,
    explosive: 0.025,
    scifi:     0.010,
  };
  const b = base[def.category] ?? 0.010;
  // Scale slightly by damage (heavier bullet = more kick)
  return b * (0.8 + def.damage / 150);
}

export const WEAPON_COUNT = WEAPONS.length;
export const AMMO_TYPE_COUNT = AMMO_TYPES.length;

// ── Ballistics ────────────────────────────────────────────────────────────────
// Gun feel lives here: how far a gun reaches, how damage falls off, how many
// pellets it fires, and how accurate it is moving vs. standing vs. aiming.

export interface Ballistics {
  /** Hitscan reach in metres. */
  range: number;
  /** Full damage up to this distance, then linear falloff to `minDamageMult` at `range`. */
  falloffStart: number;
  minDamageMult: number;
  /** Shotguns fire several pellets; damage is split between them. */
  pellets: number;
  /** Per-pellet damage multiplier applied to def.damage / pellets (shotguns hit harder point-blank). */
  pelletDamageMult: number;
  /** Cone half-angle in radians while standing still, hip-fire. */
  baseSpread: number;
  /** Extra spread while moving. */
  moveSpread: number;
  /** Spread added per shot (sustained-fire bloom) and its cap. */
  bloomPerShot: number;
  maxBloom: number;
  /** Bloom recovered per second when not firing. */
  bloomRecovery: number;
  /** Multiplier applied to spread when aiming down sights. */
  adsSpreadMult: number;
  headshotMult: number;
}

const CATEGORY_BALLISTICS: Record<string, Omit<Ballistics, "range" | "falloffStart"> & { rangeMult: number; falloffFrac: number }> = {
  pistol:    { rangeMult: 1.4, falloffFrac: 0.35, minDamageMult: 0.55, pellets: 1, pelletDamageMult: 1, baseSpread: 0.010, moveSpread: 0.030, bloomPerShot: 0.010, maxBloom: 0.05, bloomRecovery: 0.15, adsSpreadMult: 0.45, headshotMult: 2.0 },
  smg:       { rangeMult: 1.5, falloffFrac: 0.30, minDamageMult: 0.50, pellets: 1, pelletDamageMult: 1, baseSpread: 0.016, moveSpread: 0.020, bloomPerShot: 0.004, maxBloom: 0.05, bloomRecovery: 0.18, adsSpreadMult: 0.55, headshotMult: 1.6 },
  rifle:     { rangeMult: 2.5, falloffFrac: 0.40, minDamageMult: 0.65, pellets: 1, pelletDamageMult: 1, baseSpread: 0.012, moveSpread: 0.040, bloomPerShot: 0.004, maxBloom: 0.045, bloomRecovery: 0.14, adsSpreadMult: 0.35, headshotMult: 1.8 },
  sniper:    { rangeMult: 2.5, falloffFrac: 0.60, minDamageMult: 0.85, pellets: 1, pelletDamageMult: 1, baseSpread: 0.045, moveSpread: 0.080, bloomPerShot: 0.020, maxBloom: 0.06, bloomRecovery: 0.10, adsSpreadMult: 0.04, headshotMult: 2.5 },
  shotgun:   { rangeMult: 1.2, falloffFrac: 0.25, minDamageMult: 0.20, pellets: 8, pelletDamageMult: 1.4, baseSpread: 0.075, moveSpread: 0.015, bloomPerShot: 0.000, maxBloom: 0.00, bloomRecovery: 1.00, adsSpreadMult: 0.80, headshotMult: 1.5 },
  oldschool: { rangeMult: 2.0, falloffFrac: 0.45, minDamageMult: 0.70, pellets: 1, pelletDamageMult: 1, baseSpread: 0.012, moveSpread: 0.045, bloomPerShot: 0.020, maxBloom: 0.05, bloomRecovery: 0.12, adsSpreadMult: 0.25, headshotMult: 2.2 },
  scifi:     { rangeMult: 2.0, falloffFrac: 0.60, minDamageMult: 0.80, pellets: 1, pelletDamageMult: 1, baseSpread: 0.008, moveSpread: 0.020, bloomPerShot: 0.003, maxBloom: 0.03, bloomRecovery: 0.20, adsSpreadMult: 0.40, headshotMult: 1.6 },
  explosive: { rangeMult: 1.0, falloffFrac: 1.00, minDamageMult: 1.00, pellets: 1, pelletDamageMult: 1, baseSpread: 0.000, moveSpread: 0.000, bloomPerShot: 0.000, maxBloom: 0.00, bloomRecovery: 1.00, adsSpreadMult: 1.00, headshotMult: 1.0 },
  melee:     { rangeMult: 1.0, falloffFrac: 1.00, minDamageMult: 1.00, pellets: 1, pelletDamageMult: 1, baseSpread: 0.000, moveSpread: 0.000, bloomPerShot: 0.000, maxBloom: 0.00, bloomRecovery: 1.00, adsSpreadMult: 1.00, headshotMult: 1.0 },
};

export function getBallistics(def: WeaponDef): Ballistics {
  const c = CATEGORY_BALLISTICS[def.category] ?? CATEGORY_BALLISTICS.rifle;
  const range = def.maxRange * c.rangeMult;
  const pellets = def.name === "sawnoff" ? 10 : c.pellets;
  return {
    range,
    falloffStart: range * c.falloffFrac,
    minDamageMult: c.minDamageMult,
    pellets,
    pelletDamageMult: c.pelletDamageMult,
    baseSpread: def.name === "sawnoff" ? c.baseSpread * 1.6 : c.baseSpread,
    moveSpread: c.moveSpread,
    bloomPerShot: c.bloomPerShot,
    maxBloom: c.maxBloom,
    bloomRecovery: c.bloomRecovery,
    adsSpreadMult: c.adsSpreadMult,
    headshotMult: c.headshotMult,
  };
}

/** Attachment bits — mirrored in battleRoyale.ts ATTACHMENTS (kept here to avoid an import cycle). */
const ATT_GRIP = 1 << 0, ATT_BARREL = 1 << 1, ATT_SCOPE = 1 << 2;

/** Damage of one pellet/bullet at `distance` metres (before headshot and armor). */
export function damageAtRange(def: WeaponDef, distance: number, attachmentMask = 0): number {
  const b = getBallistics(def);
  const perPellet = b.pellets > 1 ? (def.damage * b.pelletDamageMult) / b.pellets : def.damage;
  const barrel = (attachmentMask & ATT_BARREL) !== 0;
  const falloffStart = barrel ? Math.min(b.range, b.falloffStart * 1.35) : b.falloffStart;
  if (distance <= falloffStart) return perPellet;
  if (distance >= b.range) return perPellet * b.minDamageMult;
  const t = (distance - falloffStart) / Math.max(0.001, b.range - falloffStart);
  return perPellet * (1 - t * (1 - b.minDamageMult));
}

export interface SpreadContext {
  moving: boolean;
  crouched: boolean;
  ads: boolean;
  airborne: boolean;
  bloom: number;
  attachments: number;
}

/** Cone half-angle (radians) for the next shot. */
export function computeSpread(def: WeaponDef, ctx: SpreadContext): number {
  const b = getBallistics(def);
  let s = b.baseSpread + ctx.bloom;
  if (ctx.moving) s += b.moveSpread;
  if (ctx.airborne) s += b.moveSpread * 2;
  if (ctx.crouched) s *= 0.75;
  if (ctx.ads) {
    s *= b.adsSpreadMult;
    if ((ctx.attachments & ATT_SCOPE) !== 0 && b.pellets === 1) s *= 0.6;
  }
  if ((ctx.attachments & ATT_GRIP) !== 0) s *= 0.6;
  return Math.max(0, s);
}

/** Recoil kick including attachments (client camera kick). */
export function getRecoilWithAttachments(def: WeaponDef, attachmentMask: number): number {
  const r = getRecoil(def);
  return (attachmentMask & ATT_GRIP) !== 0 ? r * 0.6 : r;
}
