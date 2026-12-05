import { CEILING_Y } from "./constants";
import { SPECIAL_BLOCKS, POI_HOUSES } from "./pois";

export interface Building {
  name: string;
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  floors?: number; // visual floor count (default 1)
}

// ── City layout ───────────────────────────────────────────────────────────────
// 5×5 street grid. Streets at x/z ∈ {-80, -40, 0, 40, 80}, each 10m wide.
// Blocks between adjacent streets: 4×4 = 16 blocks.
// Block centres at x ∈ {-60, -20, 20, 60}, z ∈ {-60, -20, 20, 60}.
// Each block has 4 houses (N/S/W/E faces), offset 10m from block centre.
// Street edge is at 15m from block centre; house edge at 10+3=13m → 2m clearance.

// Houses on the ordinary town blocks (the town square, hotel and supermarket
// blocks are built in pois.ts), with varied widths and the odd empty lot,
// plus the farmhouse and woodland cabins out of town.
function generateBuildings(): Building[] {
  const blockCentres = [-60, -20, 20, 60];
  const buildings: Building[] = [];
  const rnd = (n: number) => {
    let h = (n * 2654435761) >>> 0;
    h ^= h >>> 15; h = Math.imul(h, 2246822519) >>> 0; h ^= h >>> 13;
    return (h >>> 0) / 4294967296;
  };

  let n = 0;
  for (const bx of blockCentres) {
    for (const bz of blockCentres) {
      if (SPECIAL_BLOCKS.some(([sx, sz]) => sx === bx && sz === bz)) continue;
      const tag = `${bx > 0 ? "+" : ""}${bx}_${bz > 0 ? "+" : ""}${bz}`;
      const empty = Math.floor(rnd(bx * 31 + bz * 7 + 5) * 9); // 0–3: one empty lot, else full block
      const faces = [
        { name: `h${tag}_n`, x: bx,      z: bz - 10, long: "w" },
        { name: `h${tag}_s`, x: bx,      z: bz + 10, long: "w" },
        { name: `h${tag}_w`, x: bx - 10, z: bz,      long: "d" },
        { name: `h${tag}_e`, x: bx + 10, z: bz,      long: "d" },
      ] as const;
      faces.forEach((f, i) => {
        n++;
        if (i === empty) return;
        const len = 10 + Math.round(rnd(n * 13 + 1) * 4); // 10–14 m
        buildings.push({
          name: f.name, x: f.x, z: f.z,
          w: f.long === "w" ? len : 6, d: f.long === "w" ? 6 : len,
          h: rnd(n * 17 + 3) < 0.3 ? 3.0 : 2.5,
        });
      });
    }
  }

  for (const hs of POI_HOUSES) buildings.push({ ...hs });
  return buildings;
}

export const BUILDINGS: Building[] = generateBuildings();

/** Street definitions used for road/sidewalk meshes on the client. */
export interface Street {
  axis: "x" | "z";   // x = runs east-west, z = runs north-south
  pos: number;        // position along the perpendicular axis
  length: number;     // total length of the street
  width: number;
}

export const STREETS: Street[] = [
  // N-S streets (axis="z", run along Z axis, fixed X position)
  { axis: "z", pos: -80, length: 220, width: 10 },
  { axis: "z", pos: -40, length: 220, width: 10 },
  { axis: "z", pos:   0, length: 220, width: 10 },
  { axis: "z", pos:  40, length: 220, width: 10 },
  { axis: "z", pos:  80, length: 220, width: 10 },
  // E-W streets (axis="x", run along X axis, fixed Z position)
  { axis: "x", pos: -80, length: 220, width: 10 },
  { axis: "x", pos: -40, length: 220, width: 10 },
  { axis: "x", pos:   0, length: 220, width: 10 },
  { axis: "x", pos:  40, length: 220, width: 10 },
  { axis: "x", pos:  80, length: 220, width: 10 },
];

/** Street lamp positions — one at each of the 25 street intersections. */
export const LAMP_POSITIONS: Array<{ x: number; z: number }> = [
  { x: -80, z: -80 }, { x: -40, z: -80 }, { x:   0, z: -80 }, { x:  40, z: -80 }, { x:  80, z: -80 },
  { x: -80, z: -40 }, { x: -40, z: -40 }, { x:   0, z: -40 }, { x:  40, z: -40 }, { x:  80, z: -40 },
  { x: -80, z:   0 }, { x: -40, z:   0 }, { x:   0, z:   0 }, { x:  40, z:   0 }, { x:  80, z:   0 },
  { x: -80, z:  40 }, { x: -40, z:  40 }, { x:   0, z:  40 }, { x:  40, z:  40 }, { x:  80, z:  40 },
  { x: -80, z:  80 }, { x: -40, z:  80 }, { x:   0, z:  80 }, { x:  40, z:  80 }, { x:  80, z:  80 },
];

export interface StairDef {
  buildingName: string;
  x: number; z: number;
  steps: number; rise: number; run: number; rotY: number;
}
export const STAIRS: StairDef[] = [];

// ── Street surface layout ─────────────────────────────────────────────────────
// Roads and sidewalks are cut into segments between intersections so that
// crossing streets don't overlap (overlapping coplanar surfaces z-fight, and
// full-length sidewalks used to run straight across the perpendicular road).

export interface FlatRect { x: number; z: number; w: number; d: number }

export const SIDEWALK_WIDTH = 2.5;
export const SIDEWALK_TOP = 0.17;

function cutSegments(half: number, cuts: number[], cutHalf: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let start = -half;
  for (const c of [...cuts].sort((a, b) => a - b)) {
    const a = c - cutHalf, b = c + cutHalf;
    if (a > start) out.push([start, a]);
    start = Math.max(start, b);
  }
  if (start < half) out.push([start, half]);
  return out;
}

function rectAlong(s: Street, a: number, b: number, across: number, width: number): FlatRect {
  const mid = (a + b) / 2, len = b - a;
  return s.axis === "z"
    ? { x: across, z: mid, w: width, d: len }
    : { x: mid, z: across, w: len, d: width };
}

function crossings(s: Street): number[] {
  return STREETS.filter(o => o.axis !== s.axis).map(o => o.pos);
}

/**
 * Road surfaces. N-S roads run the full length (they own the intersections);
 * E-W roads stop at each intersection.
 */
export const ROAD_RECTS: FlatRect[] = STREETS.flatMap(s => {
  const segs = s.axis === "z"
    ? [[-s.length / 2, s.length / 2] as [number, number]]
    : cutSegments(s.length / 2, crossings(s), s.width / 2);
  return segs.map(([a, b]) => rectAlong(s, a, b, s.pos, s.width));
});

/**
 * Raised sidewalks on both sides of every street, gapped where they cross
 * the perpendicular road. N-S sidewalks own the corner squares.
 */
export const SIDEWALK_RECTS: FlatRect[] = STREETS.flatMap(s => {
  const cutHalf = s.axis === "z" ? s.width / 2 : s.width / 2 + SIDEWALK_WIDTH;
  const segs = cutSegments(s.length / 2, crossings(s), cutHalf);
  const off = s.width / 2 + SIDEWALK_WIDTH / 2;
  return [-1, 1].flatMap(side =>
    segs.map(([a, b]) => rectAlong(s, a, b, s.pos + side * off, SIDEWALK_WIDTH)));
});

/** Dashed centre-line segments (3m dash, 3m gap), skipping intersections. */
export const ROAD_DASH_RECTS: FlatRect[] = STREETS.flatMap(s => {
  const cutHalf = s.width / 2 + SIDEWALK_WIDTH;
  const out: FlatRect[] = [];
  for (const [a, b] of cutSegments(s.length / 2, crossings(s), cutHalf)) {
    for (let t = a + 1.5; t + 3 <= b - 1.5; t += 6) out.push(rectAlong(s, t, t + 3, s.pos, 0.18));
  }
  return out;
});

// ── Street cover ──────────────────────────────────────────────────────────────
// Abandoned cars and street clutter between intersections. Shared so the
// client draws each prop where the server and client put its collider.

export type CoverKind = "car" | "barrel" | "crate" | "utility" | "trashcan";

export interface CoverProp {
  kind: CoverKind;
  /** Picks a model variant (e.g. which car). */
  variant: number;
  x: number;
  z: number;
  /** Ground offset: 0 on the road, SIDEWALK_TOP on a sidewalk. */
  base: number;
  /** Yaw in radians (always a multiple of 90°, so the collider stays axis-aligned). */
  rot: number;
  /** Collider size in metres: w along X, d along Z (already rotated), h tall. */
  w: number;
  d: number;
  h: number;
}

/** Real-world sizes (length × height × width) of each kind, nose/front along +Z. */
export const COVER_SIZES: Record<CoverKind, { len: number; h: number; wid: number }> = {
  car:      { len: 4.7, h: 1.5, wid: 1.9 },
  barrel:   { len: 0.6, h: 0.9, wid: 0.6 },
  crate:    { len: 1.0, h: 0.8, wid: 1.0 },
  utility:  { len: 1.0, h: 1.4, wid: 0.5 },
  trashcan: { len: 0.55, h: 0.75, wid: 0.55 },
};

export const COVER_PROPS: CoverProp[] = (() => {
  const out: CoverProp[] = [];
  const hash = (n: number) => {
    let h = (n * 2654435761) >>> 0;
    h ^= h >>> 15; h = Math.imul(h, 2246822519) >>> 0; h ^= h >>> 13;
    return (h >>> 0) / 4294967296;
  };
  const add = (s: Street, along: number, across: number, base: number, kind: CoverKind, variant: number, flip: boolean) => {
    const size = COVER_SIZES[kind];
    // Long side along the street
    const x = s.axis === "z" ? across : along;
    const z = s.axis === "z" ? along : across;
    const rot = (s.axis === "z" ? 0 : Math.PI / 2) + (flip ? Math.PI : 0);
    const w = s.axis === "z" ? size.wid : size.len;
    const d = s.axis === "z" ? size.len : size.wid;
    out.push({ kind, variant, x, z, base, rot, w, d, h: size.h });
  };

  let n = 0;
  for (const s of STREETS) {
    for (const seg of [-60, -20, 20, 60]) {
      const r = hash(++n), side = hash(n + 1000) < 0.5 ? -1 : 1, shift = (hash(n + 2000) - 0.5) * 16;
      const lane = s.pos + side * 2.6;
      const curb = s.pos + side * (s.width / 2 + 0.6);
      if (r < 0.4) {
        // A car left in the lane, sometimes with a barrel beside it
        add(s, seg + shift, lane, 0, "car", Math.floor(hash(n + 3000) * 1000), hash(n + 4000) < 0.5);
        if (hash(n + 5000) < 0.4) add(s, seg + shift + 3.4, lane - side * 0.2, 0, "barrel", 0, false);
      } else if (r < 0.6) {
        // Roadblock: crate between two barrels
        add(s, seg + shift, lane, 0, "crate", 0, false);
        add(s, seg + shift - 1.0, lane + 0.1, 0, "barrel", 0, false);
        add(s, seg + shift + 1.0, lane - 0.1, 0, "barrel", 1, false);
      } else if (r < 0.8) {
        add(s, seg + shift, curb, SIDEWALK_TOP, "utility", 0, side < 0);
      } else {
        add(s, seg + shift, curb, SIDEWALK_TOP, "trashcan", 0, false);
        add(s, seg + shift + 0.7, curb, SIDEWALK_TOP, "trashcan", 1, false);
      }
    }
  }
  return out;
})();
