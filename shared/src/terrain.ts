/**
 * shared/src/terrain.ts
 * Deterministic sine-wave terrain height field.
 * No procedural textures — material coloring is handled separately.
 */

import { BUILDINGS, STREETS } from "./map";
import { SPAWN_POINTS } from "./constants";
import { TERRAIN_PADS, LANDFORMS, SPECIAL_BLOCKS } from "./pois";

export const LAKE_FLOOR = 0;
export const WATER_Y    = -999;
export const LAKE_CENTER = { x: 0, z: 0, radius: 0 } as const;
/**
 * Trees planted in each block's courtyard (between its four houses).
 * Shared so the client renders them where the server and client put trunk colliders.
 */
export const TREE_POSITIONS: ReadonlyArray<{ readonly x: number; readonly z: number; readonly rot: number }> = (() => {
  const blockCentres = [-60, -20, 20, 60];
  const offsets = [[-4, -4], [4, -4], [-4, 4], [4, 4], [0, -6], [0, 6], [-6, 0], [6, 0]];
  const out: Array<{ x: number; z: number; rot: number }> = [];
  for (const bx of blockCentres) {
    for (const bz of blockCentres) {
      // The hotel and supermarket fill their blocks; the town square keeps its trees.
      if (SPECIAL_BLOCKS.some(([sx, sz]) => sx === bx && sz === bz) && !(bx === -20 && bz === -20)) continue;
      const count = 2 + (Math.abs(bx + bz) % 3);
      const used = new Set<number>();
      for (let i = 0; i < count; i++) {
        const k = Math.abs(bx * 7 + bz + i * 13) % offsets.length;
        if (used.has(k)) continue; // avoid two trees in the same spot
        used.add(k);
        const [ox, oz] = offsets[k];
        out.push({ x: bx + ox, z: bz + oz, rot: ((Math.abs(bx + bz + i * 31)) % 360) * Math.PI / 180 });
      }
    }
  }
  return out;
})();
/** Collision radius of a tree trunk (m). */
export const TREE_TRUNK_RADIUS = 0.3;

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

// Streets (road + 2.5m sidewalks) are flat meshes at y≈0, so the terrain must
// be flat underneath them, otherwise hills poke through the asphalt or roads
// float in mid-air between intersections.
const STREET_SIDEWALK = 2.5;
const STREET_TRANSITION = 8;

function streetFlatFactor(x: number, z: number): number {
  let min = 1;
  for (const s of STREETS) {
    const half = s.length / 2;
    const along = s.axis === "z" ? z : x;
    const across = s.axis === "z" ? x : z;
    // Distance to the street rectangle (inner = road + sidewalk half-width)
    const inner = s.width / 2 + STREET_SIDEWALK + 0.5;
    const dAcross = Math.max(0, Math.abs(across - s.pos) - inner);
    const dAlong = Math.max(0, Math.abs(along) - half);
    const d = Math.sqrt(dAcross * dAcross + dAlong * dAlong);
    if (d <= 0) return 0;
    if (d < STREET_TRANSITION) {
      const t = smoothstep(d / STREET_TRANSITION);
      if (t < min) min = t;
    }
  }
  return min;
}

/** Hills and pits (Radio Hill, the quarry): flat top/floor, smooth flanks. */
function landformHeight(x: number, z: number): number {
  let h = 0;
  for (const f of LANDFORMS) {
    const d = Math.hypot(x - f.x, z - f.z);
    if (d >= f.outer) continue;
    h += f.height * (1 - smoothstep((d - f.inner) / (f.outer - f.inner)));
  }
  return h;
}

/** Graded lots under the points of interest: exactly pad.y inside, blending out. */
function applyPads(x: number, z: number, h: number): number {
  for (const p of TERRAIN_PADS) {
    const dx = Math.max(0, Math.abs(x - p.x) - p.w / 2);
    const dz = Math.max(0, Math.abs(z - p.z) - p.d / 2);
    const d = Math.hypot(dx, dz);
    if (d >= p.blend) continue;
    const t = smoothstep(d / p.blend);
    h = p.y + (h - p.y) * t;
  }
  return h;
}

/** Returns the terrain Y elevation at world position (x, z). */
export function getTerrainHeight(x: number, z: number): number {
  const raw   = rawHillHeight(x, z);
  const bFlat = buildingFlatFactor(x, z);
  const sFlat = spawnFlatFactor(x, z);
  const rFlat = streetFlatFactor(x, z);
  return applyPads(x, z, raw * Math.min(bFlat, sFlat, rFlat) + landformHeight(x, z));
}

/**
 * Samples getTerrainHeight on a regular grid for a Rapier heightfield.
 * Rapier/parry heightfields are column-major (heights[col * (nrows+1) + row]),
 * with rows running along Z and columns along X, centred on the origin.
 */
export function buildTerrainHeightfield(size: number, subdivisions: number): {
  heights: Float32Array; nrows: number; ncols: number; scale: { x: number; y: number; z: number };
} {
  const n = subdivisions + 1;
  const heights = new Float32Array(n * n);
  const step = size / subdivisions;
  for (let col = 0; col < n; col++) {
    const x = -size / 2 + col * step;
    for (let row = 0; row < n; row++) {
      const z = -size / 2 + row * step;
      heights[col * n + row] = getTerrainHeight(x, z);
    }
  }
  // nrows/ncols are vertex counts (subdivisions + 1) per axis.
  return { heights, nrows: n, ncols: n, scale: { x: size, y: 1, z: size } };
}
