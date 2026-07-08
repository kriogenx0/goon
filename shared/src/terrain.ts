/**
 * shared/src/terrain.ts
 * Deterministic sine-wave terrain height field.
 * No procedural textures — material coloring is handled separately.
 */

import { BUILDINGS } from "./map";
import { SPAWN_POINTS } from "./constants";

export const LAKE_FLOOR = 0;
export const WATER_Y    = -999;
export const LAKE_CENTER = { x: 0, z: 0, radius: 0 } as const;
export const TREE_POSITIONS: ReadonlyArray<{ readonly x: number; readonly z: number }> = [];

const BUILDING_TRANSITION = 6;
const SPAWN_INNER_RADIUS  = 5;
const SPAWN_TRANSITION    = 4;

function smoothstep(t: number): number {
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return t * t * (3 - 2 * t);
}

// Gentle rolling hills — max ~2.5 units
const WAVES: ReadonlyArray<[number, number, number, number]> = [
  // [amplitude, kx, kz, phase]
  [1.2,  0.014,  0.009,  0.00],
  [0.8,  0.009,  0.018,  1.57],
  [0.4,  0.022,  0.006,  0.83],
  [0.2,  0.011,  0.031,  2.41],
  [0.1,  0.038,  0.014,  4.00],
];

function rawHillHeight(x: number, z: number): number {
  let h = 0;
  for (const [amp, kx, kz, phase] of WAVES) {
    h += amp * Math.sin(kx * x + kz * z + phase);
  }
  return h;
}

interface Mask { x: number; z: number; innerR: number; outerR: number }

const BUILDING_MASKS: Mask[] = BUILDINGS.map(b => {
  const r = Math.sqrt((b.w / 2) ** 2 + (b.d / 2) ** 2);
  return { x: b.x, z: b.z, innerR: r, outerR: r + BUILDING_TRANSITION };
});

function buildingFlatFactor(x: number, z: number): number {
  let min = 1;
  for (const m of BUILDING_MASKS) {
    const d = Math.sqrt((x - m.x) ** 2 + (z - m.z) ** 2);
    if (d <= m.innerR) return 0;
    if (d < m.outerR) {
      const t = smoothstep((d - m.innerR) / BUILDING_TRANSITION);
      if (t < min) min = t;
    }
  }
  return min;
}

function spawnFlatFactor(x: number, z: number): number {
  let min = 1;
  for (const sp of SPAWN_POINTS) {
    const d = Math.sqrt((x - sp.x) ** 2 + (z - sp.z) ** 2);
    if (d <= SPAWN_INNER_RADIUS) return 0;
    const outer = SPAWN_INNER_RADIUS + SPAWN_TRANSITION;
    if (d < outer) {
      const t = smoothstep((d - SPAWN_INNER_RADIUS) / SPAWN_TRANSITION);
      if (t < min) min = t;
    }
  }
  return min;
}

/** Returns the terrain Y elevation at world position (x, z). */
export function getTerrainHeight(x: number, z: number): number {
  const raw   = rawHillHeight(x, z);
  const bFlat = buildingFlatFactor(x, z);
  const sFlat = spawnFlatFactor(x, z);
  return raw * Math.min(bFlat, sFlat);
}
