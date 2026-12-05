/**
 * shared/src/pois.ts
 * Points of interest outside (and inside) the town: a walled military base,
 * a freight yard, a farm, a hilltop radio station, a quarry pit, a gas
 * station, a church with a climbable bell tower, woodland cabins, plus the
 * town square, hotel and supermarket.
 *
 * Everything solid is an axis-aligned box in STRUCTURE_BOXES, shared by the
 * server physics, the client physics and the client renderer (which merges
 * all boxes of a material into one mesh), so what you see is exactly what
 * you collide with and what stops bullets. Purely visual extras (radio mast
 * lattice, silos, pitched roofs) are listed in DECOR, and model props
 * (barriers, shelves, tyres…) in POI_PROPS with their colliders already
 * added as hidden boxes.
 *
 * Coordinates: +x is east, +z is north, y is up, metres. Floors step up by
 * FLOOR_H; stairs are solid blocks of STEP_RISE ≤ the character controller's
 * 0.4 m autostep, so players simply walk up them.
 */

export type StructMat =
  | "concrete" | "brick" | "plaster" | "metal" | "steel" | "wood"
  | "paving" | "sandbag" | "hay" | "hidden";

export interface SolidBox {
  x: number; y: number; z: number; // centre
  w: number; h: number; d: number; // size along x, y, z
  mat: StructMat;
  /** Colour multiplier baked into vertex colours (paint on containers, barn red…). */
  tint?: readonly [number, number, number];
}

/** Rectangle of terrain forced to height y, blending back to nature over `blend` m. */
export interface TerrainPad { x: number; z: number; w: number; d: number; y: number; blend: number }

/** Round hill (height > 0) or pit (height < 0) with a flat top/floor of radius `inner`. */
export interface Landform { x: number; z: number; height: number; inner: number; outer: number }

export type LootTier = "normal" | "high";
export interface PoiLootSpot { x: number; y: number; z: number; tier: LootTier }

export type PoiPropKind =
  | "barrier" | "shelves" | "tyre" | "jerrycan" | "barrel" | "crate"
  | "militaryCrate" | "ammoBox" | "car" | "rock" | "boulder";

export interface PoiProp {
  kind: PoiPropKind;
  x: number; y: number; z: number;
  rot: number;
  /** Model fit size in metres (kind-specific default when omitted). */
  size?: number;
  variant?: number;
}

export type Decor =
  | { kind: "groundPatch"; x: number; y: number; z: number; w: number; d: number; mat: "paving" | "gravel" }
  /** Round patch of gravel draped over the terrain (quarry floor and walls). */
  | { kind: "drape"; x: number; y: number; z: number; radius: number }
  | { kind: "mast"; x: number; y: number; z: number; width: number; height: number }
  | { kind: "silo"; x: number; y: number; z: number; radius: number; height: number }
  | { kind: "waterTower"; x: number; y: number; z: number; radius: number; legH: number; tankH: number; spread: number }
  | { kind: "gableRoof"; x: number; y: number; z: number; w: number; d: number; rise: number; ridge: "x" | "z";
      mat: "tiles" | "metal"; gable: StructMat; tint?: readonly [number, number, number] }
  | { kind: "spire"; x: number; y: number; z: number; w: number; h: number }
  | { kind: "helipad"; x: number; y: number; z: number; size: number };

export interface PointOfInterest {
  name: string; x: number; z: number; radius: number; tier: LootTier;
  /** Where the map puts the name (default above), so neighbours in town don't overlap. */
  label?: "above" | "below";
}

/** A country road: a gravel strip draped over the terrain along a polyline. */
export interface DirtRoad { width: number; points: ReadonlyArray<readonly [number, number]> }

export interface PoiHouse { name: string; x: number; z: number; w: number; d: number; h: number }

// ── Building dimensions ───────────────────────────────────────────────────────

export const WALL_T = 0.3;
/** Height from one floor's walking surface to the next. */
export const FLOOR_H = 3.2;
export const SLAB_T = 0.25;
/** Ground-floor slab top above the pad. */
export const GROUND_SLAB = 0.15;
export const STEP_RUN = 0.3;
const MAX_STEP = 0.25;

type Face = "n" | "s" | "e" | "w";
type Dir = "+x" | "-x" | "+z" | "-z";
interface Opening { at: number; w: number; y0: number; y1: number }
interface Rect { x0: number; x1: number; z0: number; z1: number }

const DOOR = { w: 1.3, h: 2.3 };
const WINDOW = { w: 1.2, y0: 1.0, y1: 2.15 };

// ── Builder ───────────────────────────────────────────────────────────────────

class Builder {
  boxes: SolidBox[] = [];
  loot: PoiLootSpot[] = [];
  props: PoiProp[] = [];
  decor: Decor[] = [];
  private ox = 0; private oy = 0; private oz = 0;

  /** Sets the origin that all following local coordinates are relative to. */
  at(x: number, y: number, z: number) { this.ox = x; this.oy = y; this.oz = z; return this; }

  /** Box by its bottom-centre (local coordinates). */
  box(x: number, y0: number, z: number, w: number, h: number, d: number, mat: StructMat, tint?: SolidBox["tint"]) {
    if (w <= 0.001 || h <= 0.001 || d <= 0.001) return;
    this.boxes.push({ x: this.ox + x, y: this.oy + y0 + h / 2, z: this.oz + z, w, h, d, mat, tint });
  }

  /** Box by its min/max corners (local). */
  span(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, mat: StructMat, tint?: SolidBox["tint"]) {
    this.box((x0 + x1) / 2, y0, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, mat, tint);
  }

  /**
   * A straight wall of length `len` centred on (cx, cz), running along `axis`,
   * from y0 up `h`, with door/window openings cut out of it (openings are
   * given relative to the wall's centre and base and must not overlap).
   */
  wall(axis: "x" | "z", cx: number, cz: number, y0: number, len: number, h: number, t: number,
       mat: StructMat, openings: Opening[] = [], tint?: SolidBox["tint"]) {
    const piece = (a: number, b: number, lo: number, hi: number) => {
      if (b - a < 0.01 || hi - lo < 0.01) return;
      const mid = (a + b) / 2;
      if (axis === "x") this.box(cx + mid, y0 + lo, cz, b - a, hi - lo, t, mat, tint);
      else this.box(cx, y0 + lo, cz + mid, t, hi - lo, b - a, mat, tint);
    };
    let s = -len / 2;
    for (const o of [...openings].sort((p, q) => p.at - q.at)) {
      const a = Math.max(-len / 2, o.at - o.w / 2), b = Math.min(len / 2, o.at + o.w / 2);
      piece(s, a, 0, h);
      piece(a, b, 0, Math.max(0, o.y0));
      piece(a, b, Math.min(h, o.y1), h);
      s = Math.max(s, b);
    }
    piece(s, len / 2, 0, h);
  }

  /**
   * Four walls of a w×d room centred on (x, z), from y0 up h. Doors and
   * windows per face; windows are spread evenly and skip any door.
   */
  walls(x: number, z: number, y0: number, w: number, d: number, h: number, mat: StructMat, opts: {
    doors?: Array<{ face: Face; at?: number; w?: number; h?: number }>;
    windows?: Partial<Record<Face, number>>;
    win?: { w?: number; y0?: number; y1?: number };
    t?: number;
    tint?: SolidBox["tint"];
    skip?: Face[];
  } = {}) {
    const t = opts.t ?? WALL_T;
    const ww = opts.win?.w ?? WINDOW.w, wy0 = opts.win?.y0 ?? WINDOW.y0, wy1 = Math.min(h - 0.2, opts.win?.y1 ?? WINDOW.y1);
    for (const face of ["n", "s", "e", "w"] as Face[]) {
      if (opts.skip?.includes(face)) continue;
      const alongX = face === "n" || face === "s";
      const len = alongX ? w : d - 2 * t;
      const ops: Opening[] = [];
      for (const dr of opts.doors ?? []) {
        if (dr.face !== face) continue;
        ops.push({ at: dr.at ?? 0, w: dr.w ?? DOOR.w, y0: 0, y1: Math.min(h, dr.h ?? DOOR.h) });
      }
      const n = opts.windows?.[face] ?? 0;
      for (let i = 0; i < n; i++) {
        const at = -len / 2 + (i + 0.5) * (len / n);
        if (ops.some(o => o.y0 === 0 && Math.abs(o.at - at) < (o.w + ww) / 2 + 0.3)) continue;
        if (Math.abs(at) + ww / 2 > len / 2 - 0.3) continue;
        ops.push({ at, w: ww, y0: wy0, y1: wy1 });
      }
      const cx = face === "e" ? x + w / 2 - t / 2 : face === "w" ? x - w / 2 + t / 2 : x;
      const cz = face === "n" ? z + d / 2 - t / 2 : face === "s" ? z - d / 2 + t / 2 : z;
      this.wall(alongX ? "x" : "z", cx, cz, y0, len, h, t, mat, ops, opts.tint);
    }
  }

  /** Horizontal slab with optional rectangular holes cut out (holes must not overlap). */
  slab(x: number, z: number, top: number, w: number, d: number, t: number, mat: StructMat, holes: Rect[] = [], tint?: SolidBox["tint"]) {
    let rects: Rect[] = [{ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 }];
    for (const h of holes) {
      const next: Rect[] = [];
      for (const r of rects) {
        if (h.x1 <= r.x0 || h.x0 >= r.x1 || h.z1 <= r.z0 || h.z0 >= r.z1) { next.push(r); continue; }
        const hz0 = Math.max(h.z0, r.z0), hz1 = Math.min(h.z1, r.z1);
        if (hz0 > r.z0) next.push({ ...r, z1: hz0 });
        if (hz1 < r.z1) next.push({ ...r, z0: hz1 });
        if (h.x0 > r.x0) next.push({ x0: r.x0, x1: h.x0, z0: hz0, z1: hz1 });
        if (h.x1 < r.x1) next.push({ x0: h.x1, x1: r.x1, z0: hz0, z1: hz1 });
      }
      rects = next;
    }
    for (const r of rects) this.span(r.x0, r.x1, top - t, top, r.z0, r.z1, mat, tint);
  }

  /**
   * Solid stairs. (fx, fz) is the middle of the bottom step's leading edge;
   * the flight climbs `rise` metres while running along `dir`.
   * Returns the run length.
   */
  stairs(fx: number, fz: number, y0: number, dir: Dir, width: number, rise: number, mat: StructMat, tint?: SolidBox["tint"]) {
    const n = Math.ceil(rise / MAX_STEP - 1e-6), r = rise / n;
    for (let i = 0; i < n; i++) {
      const a = (i + 0.5) * STEP_RUN, top = (i + 1) * r;
      const sx = dir === "+x" ? fx + a : dir === "-x" ? fx - a : fx;
      const sz = dir === "+z" ? fz + a : dir === "-z" ? fz - a : fz;
      const alongX = dir === "+x" || dir === "-x";
      this.box(sx, y0, sz, alongX ? STEP_RUN : width, top, alongX ? width : STEP_RUN, mat, tint);
    }
    return n * STEP_RUN;
  }

  lootAt(x: number, y: number, z: number, tier: LootTier = "normal") {
    this.loot.push({ x: this.ox + x, y: this.oy + y, z: this.oz + z, tier });
  }

  /** Model prop; with `collider` [w, h, d] (already rotated) it also gets a hidden box. */
  prop(kind: PoiPropKind, x: number, y0: number, z: number, rot = 0, collider?: [number, number, number], size?: number, variant?: number) {
    this.props.push({ kind, x: this.ox + x, y: this.oy + y0, z: this.oz + z, rot, size, variant });
    if (collider) this.box(x, y0, z, collider[0], collider[1], collider[2], "hidden");
  }

  deco(d: Decor) {
    const moved = { ...d, x: d.x + this.ox, y: d.y + this.oy, z: d.z + this.oz } as Decor;
    this.decor.push(moved);
  }

  /**
   * Multi-storey building with flat roof, parapet, and a switchback
   * stairwell in its north-west corner that reaches the roof.
   * Openings per floor: doors on the ground floor, windows on every floor.
   */
  tower(x: number, z: number, w: number, d: number, floors: number, mat: StructMat, opts: {
    doors: Array<{ face: Face; at?: number; w?: number }>;
    windows: Partial<Record<Face, number>>;
    tint?: SolidBox["tint"];
    parapet?: number;
    tier?: LootTier;
    lootPerFloor?: number;
  }) {
    const t = WALL_T;
    const run = Math.ceil(FLOOR_H / MAX_STEP - 1e-6) * STEP_RUN;
    // Stairwell: two 1.2 m lanes against the north wall, 1.3 m landing at the west end.
    const wx0 = x - w / 2 + t + 1.3, wx1 = wx0 + run;
    const laneA = { z0: z + d / 2 - t - 2.4, z1: z + d / 2 - t - 1.2 };
    const laneB = { z0: z + d / 2 - t - 1.2, z1: z + d / 2 - t };
    const lane = (k: number) => (k % 2 === 0 ? laneA : laneB);
    const floorTop = (k: number) => GROUND_SLAB + k * FLOOR_H;

    // Ground slab doubles as a plinth around the walls.
    this.span(x - w / 2 - 0.1, x + w / 2 + 0.1, -0.1, GROUND_SLAB, z - d / 2 - 0.1, z + d / 2 + 0.1, "concrete");
    for (let k = 0; k < floors; k++) {
      const base = k === 0 ? 0 : floorTop(k) - SLAB_T;
      const h = floorTop(k + 1) - base;
      const winOffset = floorTop(k) - base;
      this.walls(x, z, base, w, d, h, mat, {
        doors: k === 0 ? opts.doors : [],
        windows: opts.windows,
        win: { y0: winOffset + WINDOW.y0, y1: winOffset + WINDOW.y1 + 0.1 },
        tint: opts.tint,
      });
      // Stairs from floor k to k+1, alternating lanes and directions.
      const ln = lane(k);
      const even = k % 2 === 0;
      this.stairs(even ? wx0 : wx1, (ln.z0 + ln.z1) / 2, floorTop(k), even ? "+x" : "-x", 1.2, FLOOR_H, "concrete");
      // Slab above: open over the lane the stairs just climbed.
      const top = floorTop(k + 1);
      this.slab(x, z, top, w - 2 * t, d - 2 * t, SLAB_T, "concrete", [{ x0: wx0, x1: wx1, z0: ln.z0, z1: ln.z1 }]);
      for (let i = 0; i < (opts.lootPerFloor ?? 3); i++) {
        const lx = x + (i - 1) * (w / 3.4) + 0.5, lz = z - d / 4 + (i % 2) * 1.5;
        this.lootAt(lx, floorTop(k) + 0.05, lz, opts.tier ?? "normal");
      }
    }
    const roof = floorTop(floors);
    const p = opts.parapet ?? 1.0;
    this.walls(x, z, roof, w, d, p, mat, { t: 0.25, tint: opts.tint });
    // Belt course at each upper floor and a cornice on the parapet, so the
    // facade reads as storeys rather than one flat block.
    const band = (y0: number, h: number, out: number) => {
      this.span(x - w / 2 - out, x + w / 2 + out, y0, y0 + h, z + d / 2, z + d / 2 + out, "concrete", [0.9, 0.88, 0.84]);
      this.span(x - w / 2 - out, x + w / 2 + out, y0, y0 + h, z - d / 2 - out, z - d / 2, "concrete", [0.9, 0.88, 0.84]);
      this.span(x + w / 2, x + w / 2 + out, y0, y0 + h, z - d / 2, z + d / 2, "concrete", [0.9, 0.88, 0.84]);
      this.span(x - w / 2 - out, x - w / 2, y0, y0 + h, z - d / 2, z + d / 2, "concrete", [0.9, 0.88, 0.84]);
    };
    for (let k = 1; k < floors; k++) band(floorTop(k) - SLAB_T, 0.22, 0.1);
    band(roof + p - 0.05, 0.2, 0.15);
    this.lootAt(x + w / 4, roof + 0.05, z - d / 4, opts.tier ?? "normal");
    return { roof };
  }
}

// ── Layout ────────────────────────────────────────────────────────────────────

const b = new Builder();
const PADS: TerrainPad[] = [];
const FORMS: Landform[] = [];
const POI_LIST: PointOfInterest[] = [];
const HOUSES: PoiHouse[] = [];
const ROADS: DirtRoad[] = [];

const RED_BARN = [0.78, 0.36, 0.3] as const;
const OLIVE = [0.55, 0.6, 0.42] as const;
const STEEL_GREY = [0.6, 0.62, 0.64] as const;
// Paint over the dark corrugated-iron texture, so brighter than the colour you see.
const CONTAINER_COLOURS = [
  [1.45, 0.55, 0.38], [0.45, 0.75, 1.25], [0.6, 1.0, 0.62], [1.55, 1.05, 0.4], [1.2, 1.22, 1.25],
] as const;

/** Container 6.06 × 2.59 × 2.44; open ones have one end missing so you can walk in. */
function container(x: number, y0: number, z: number, alongX: boolean, colour: readonly [number, number, number], open = false) {
  const L = 6.06, H = 2.59, W = 2.44, t = 0.12;
  if (!open) {
    b.box(x, y0, z, alongX ? L : W, H, alongX ? W : L, "metal", colour);
    return;
  }
  // Open towards -x / -z: floor, roof, two long sides and the closed far end.
  if (alongX) {
    b.span(x - L / 2, x + L / 2, y0, y0 + 0.15, z - W / 2, z + W / 2, "metal", colour);
    b.span(x - L / 2, x + L / 2, y0 + H - t, y0 + H, z - W / 2, z + W / 2, "metal", colour);
    b.span(x - L / 2, x + L / 2, y0, y0 + H, z - W / 2, z - W / 2 + t, "metal", colour);
    b.span(x - L / 2, x + L / 2, y0, y0 + H, z + W / 2 - t, z + W / 2, "metal", colour);
    b.span(x + L / 2 - t, x + L / 2, y0, y0 + H, z - W / 2 + t, z + W / 2 - t, "metal", colour);
  } else {
    b.span(x - W / 2, x + W / 2, y0, y0 + 0.15, z - L / 2, z + L / 2, "metal", colour);
    b.span(x - W / 2, x + W / 2, y0 + H - t, y0 + H, z - L / 2, z + L / 2, "metal", colour);
    b.span(x - W / 2, x - W / 2 + t, y0, y0 + H, z - L / 2, z + L / 2, "metal", colour);
    b.span(x + W / 2 - t, x + W / 2, y0, y0 + H, z - L / 2, z + L / 2, "metal", colour);
    b.span(x - W / 2 + t, x + W / 2 - t, y0, y0 + H, z + L / 2 - t, z + L / 2, "metal", colour);
  }
  b.lootAt(x, y0 + 0.2, z);
}

/** Watchtower: 3.4 m platform 4.7 m up, parapet on three sides, stairs up the open side. */
function watchtower(x: number, z: number, open: "n" | "s") {
  const top = 4.7, half = 1.7;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    b.box(x + sx * (half - 0.15), 0, z + sz * (half - 0.15), 0.3, 7.2, 0.3, "wood", [0.8, 0.75, 0.68]);
  }
  b.box(x, top - 0.25, z, 3.4, 0.25, 3.4, "wood");
  const pw = 1.1, pt = 0.15;
  const closed = open === "s" ? "n" : "s";
  b.span(x - half, x + half, top, top + pw, closed === "n" ? z + half - pt : z - half, closed === "n" ? z + half : z - half + pt, "sandbag");
  b.span(x - half, x - half + pt, top, top + pw, z - half, z + half, "sandbag");
  b.span(x + half - pt, x + half, top, top + pw, z - half, z + half, "sandbag");
  b.box(x, 7.2, z, 3.9, 0.2, 3.9, "metal", OLIVE);
  const dir = open === "s" ? "+z" : "-z";
  const runLen = Math.ceil(top / MAX_STEP - 1e-6) * STEP_RUN;
  const footZ = open === "s" ? z - half - runLen : z + half + runLen;
  b.stairs(x, footZ, 0, dir, 1.1, top, "wood");
  b.lootAt(x, top + 0.05, z, "high");
}

// ── Town: square, hotel, supermarket ─────────────────────────────────────────

/** Town blocks (centre x, z) that no longer hold the four-house layout. */
export const SPECIAL_BLOCKS: ReadonlyArray<readonly [number, number]> = [[-20, -20], [20, 20], [20, -20]];

{
  // Town square: paved plaza, a stone monument (landmark + cover), low planters, benches.
  b.at(-20, 0, -20);
  PADS.push({ x: -20, z: -20, w: 25, d: 25, y: 0, blend: 3 });
  b.deco({ kind: "groundPatch", x: 0, y: 0.03, z: 0, w: 25, d: 25, mat: "paving" });
  b.box(0, 0, 0, 4.2, 0.8, 4.2, "concrete", [0.92, 0.9, 0.86]);
  b.box(0, 0.8, 0, 2.4, 1.6, 2.4, "concrete", [0.92, 0.9, 0.86]);
  b.box(0, 2.4, 0, 1.1, 7.5, 1.1, "concrete", [0.95, 0.93, 0.9]);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    b.box(sx * 8.5, 0, sz * 10.5, 5, 0.65, 0.6, "concrete", [0.85, 0.82, 0.78]);
    b.box(sx * 10.5, 0, sz * 8.5, 0.6, 0.65, 3.4, "concrete", [0.85, 0.82, 0.78]);
    b.box(sx * 4.5, 0, sz * 1.2 + sz * 7, 1.9, 0.48, 0.5, "wood");
  }
  b.lootAt(-1.5, 0.05, 3.2); b.lootAt(3.5, 0.05, -2); b.lootAt(-6, 0.05, -6);
  POI_LIST.push({ name: "Town Square", x: -20, z: -20, radius: 12, tier: "normal" });
}

{
  // Grand Hotel: three floors, stairwell to a roof with a parapet — a sniper nest over town.
  b.at(0, 0, 0);
  PADS.push({ x: 20, z: 20, w: 25, d: 25, y: 0, blend: 3 });
  b.tower(20, 20, 22, 15, 3, "plaster", {
    doors: [{ face: "s", at: -3, w: 2.2 }, { face: "s", at: 4 }, { face: "e", at: -2 }],
    windows: { n: 5, s: 6, e: 3, w: 3 },
    tint: [0.98, 0.9, 0.78],
    lootPerFloor: 3,
  });
  // Interior wall on each floor with doorways, so floors have rooms to clear.
  for (let k = 0; k < 3; k++) {
    const y0 = GROUND_SLAB + k * FLOOR_H;
    b.wall("x", 20 + 1.5, 20 - 1.0, y0, 19 - 0.6, FLOOR_H - SLAB_T, 0.15, "plaster",
      [{ at: -6, w: 1.1, y0: 0, y1: 2.2 }, { at: 1, w: 1.1, y0: 0, y1: 2.2 }, { at: 7, w: 1.1, y0: 0, y1: 2.2 }], [0.95, 0.93, 0.88]);
  }
  POI_LIST.push({ name: "Grand Hotel", x: 20, z: 20, radius: 12, tier: "normal" });
}

{
  // Supermarket: one big open floor with shelving aisles, glass front, roof access stairs.
  const cx = 20, cz = -20, w = 23, d = 21, h = 4.4;
  b.at(0, 0, 0);
  PADS.push({ x: cx, z: cz, w: 25, d: 25, y: 0, blend: 3 });
  b.span(cx - w / 2 - 0.1, cx + w / 2 + 0.1, -0.1, GROUND_SLAB, cz - d / 2 - 0.1, cz + d / 2 + 0.1, "concrete");
  const wallH = GROUND_SLAB + h;
  b.walls(cx, cz, 0, w, d, wallH, "brick", {
    doors: [{ face: "w", at: 0, w: 2.6, h: 2.6 }, { face: "n", at: 6 }],
    windows: { w: 4, n: 3, s: 3 },
    win: { w: 2.6, y0: 0.7, y1: 3.0 },
    tint: [0.85, 0.82, 0.8],
  });
  // Stairs to the roof inside along the south wall, climbing east.
  const run = Math.ceil(h / MAX_STEP - 1e-6) * STEP_RUN;
  const sz = cz - d / 2 + WALL_T + 0.6;
  const sx0 = cx + w / 2 - WALL_T - 1.0 - run;
  b.stairs(sx0, sz, GROUND_SLAB, "+x", 1.2, h, "steel", STEEL_GREY);
  const roof = GROUND_SLAB + h;
  b.slab(cx, cz, roof + SLAB_T, w, d, SLAB_T, "concrete",
    [{ x0: sx0, x1: sx0 + run, z0: sz - 0.6, z1: sz + 0.6 }]);
  b.walls(cx, cz, roof + SLAB_T, w, d, 0.9, "brick", { t: 0.25, tint: [0.85, 0.82, 0.8] });
  // Aisles of steel shelving (props) with one collider per row.
  for (let r = 0; r < 4; r++) {
    const z = cz - 5 + r * 3.6;
    for (let i = 0; i < 4; i++) b.prop("shelves", cx - 1.5 + i * 1.05, GROUND_SLAB, z, 0);
    b.box(cx - 1.5 + 1.5 * 1.05, GROUND_SLAB, z, 4.2, 2.0, 0.5, "hidden");
    b.lootAt(cx - 4.5, GROUND_SLAB + 0.05, z + 1.8);
  }
  // Checkout counters by the entrance.
  for (const z of [cz - 6, cz + 6]) b.box(cx - 7, GROUND_SLAB, z, 0.9, 1.0, 2.4, "steel", [0.5, 0.52, 0.55]);
  b.lootAt(cx + 7, GROUND_SLAB + 0.05, cz + 6); b.lootAt(cx + 8, roof + SLAB_T + 0.05, cz + 3);
  POI_LIST.push({ name: "Supermarket", x: cx, z: cz, radius: 12, tier: "normal", label: "below" });
}

// ── Fort Kessler (military base, south-east) ──────────────────────────────────

{
  const ox = 145, oz = -145;
  PADS.push({ x: ox, z: oz, w: 86, d: 86, y: 0, blend: 12 });
  b.at(ox, 0, oz);
  const half = 34, wallH = 2.8, t = 0.4;
  const WALL_TINT = [0.88, 0.86, 0.8] as const;
  b.wall("x", 0, half - t / 2, 0, 2 * half, wallH, t, "concrete", [{ at: -10, w: 8, y0: 0, y1: 9 }], WALL_TINT);
  b.wall("x", 0, -half + t / 2, 0, 2 * half, wallH, t, "concrete", [], WALL_TINT);
  b.wall("z", -half + t / 2, 0, 0, 2 * half - 2 * t, wallH, t, "concrete", [{ at: 0, w: 10, y0: 0, y1: 9 }], WALL_TINT);
  b.wall("z", half - t / 2, 0, 0, 2 * half - 2 * t, wallH, t, "concrete", [], WALL_TINT);

  watchtower(-29, 29, "s");
  watchtower(29, -29, "n");

  // HQ: two floors and a roof over the parade ground.
  b.at(ox, 0, oz);
  b.tower(12, 16, 14, 10, 2, "concrete", {
    doors: [{ face: "s", at: -2 }, { face: "w", at: -1 }],
    windows: { n: 3, s: 3, e: 2, w: 1 },
    tint: [0.8, 0.8, 0.74],
    tier: "high",
    lootPerFloor: 3,
  });

  // Barracks: long single-storey blocks with doors at both ends.
  for (const [bx, bz, doorFace] of [[-14, -20, "n"], [-14, -6, "s"]] as const) {
    b.span(bx - 10.1, bx + 10.1, -0.1, GROUND_SLAB, bz - 4.1, bz + 4.1, "concrete");
    b.walls(bx, bz, 0, 20, 8, 3.3, "concrete", {
      doors: [{ face: doorFace, at: -6 }, { face: doorFace, at: 6 }, { face: "e" }],
      windows: { n: 5, s: 5, w: 2 },
      tint: OLIVE,
    });
    b.slab(bx, bz, 3.55, 20.4, 8.4, SLAB_T, "metal", [], OLIVE);
    for (let i = 0; i < 4; i++) b.box(bx - 7.5 + i * 5, GROUND_SLAB, bz + (doorFace === "n" ? -2.6 : 2.6), 0.9, 0.55, 2.0, "steel", [0.45, 0.48, 0.42]);
    for (let i = 0; i < 3; i++) b.lootAt(bx - 6 + i * 6, GROUND_SLAB + 0.05, bz, "high");
  }

  // Hangar: tall corrugated shed, open to the parade ground.
  {
    const hx = 14, hz = -14, hw = 22, hd = 16, hh = 7.5;
    b.span(hx - hw / 2, hx + hw / 2, -0.1, 0.1, hz - hd / 2, hz + hd / 2, "concrete");
    b.walls(hx, hz, 0, hw, hd, hh, "metal", {
      doors: [{ face: "n", at: 0, w: 14, h: 6 }, { face: "e", at: 3 }],
      windows: {},
      tint: [0.72, 0.76, 0.7],
    });
    b.slab(hx, hz, hh + 0.3, hw + 0.6, hd + 0.6, 0.3, "metal", [], [0.6, 0.64, 0.6]);
    b.prop("car", hx - 4, 0.1, hz - 1, Math.PI / 2, [4.7, 1.5, 1.9], undefined, 3);
    b.prop("militaryCrate", hx + 5, 0.1, hz - 5, 0, [1.0, 0.8, 1.0]);
    b.prop("militaryCrate", hx + 6.2, 0.1, hz - 5, 0.2, [1.0, 0.8, 1.0]);
    b.prop("militaryCrate", hx + 5.6, 0.9, hz - 5, 1.2);
    b.prop("ammoBox", hx + 7, 0.1, hz + 4, 0.4);
    b.prop("barrel", hx - 9, 0.1, hz - 6.5, 0, [0.6, 0.9, 0.6]);
    b.prop("barrel", hx - 8.2, 0.1, hz - 6.7, 0, [0.6, 0.9, 0.6]);
    for (const [lx, lz] of [[-6, 3], [2, -3], [6, 3], [8, -6]]) b.lootAt(hx + lx, 0.15, hz + lz, "high");
  }

  // Containers and sandbags in the yard; helipad by the HQ.
  container(-2, 0, 6, true, OLIVE);
  container(-2, 2.59, 6, true, OLIVE);
  container(4, 0, 4, false, OLIVE, true);
  b.deco({ kind: "helipad", x: -12, y: 0.04, z: 16, size: 12 });
  for (const z of [-7, 7]) b.box(-28, 0, z, 1.0, 1.1, 5, "sandbag");
  b.box(-14, 0, 6.5, 6, 1.1, 1.0, "sandbag");
  b.box(4, 0, -26, 1.0, 1.1, 6, "sandbag");
  // Chicane of concrete barriers at the west gate.
  for (const [lx, lz] of [[-37, -3.6], [-37, -2.05], [-41, 2.1], [-41, 3.65], [-37, 10.5], [-37, 12.05]] as const) {
    b.prop("barrier", lx, 0, lz, Math.PI / 2, [0.65, 0.85, 1.55]);
  }
  b.lootAt(-24, 0.1, 22, "high"); b.lootAt(22, 0.1, 22, "high"); b.lootAt(0, 5.3, 6, "high");
  POI_LIST.push({ name: "Fort Kessler", x: ox, z: oz, radius: 36, tier: "high" });
}

// ── Varna Freight Yard (industrial, north-east) ──────────────────────────────

{
  const ox = 145, oz = 145;
  PADS.push({ x: ox, z: oz, w: 82, d: 78, y: 0, blend: 14 });
  b.at(ox, 0, oz);
  b.deco({ kind: "groundPatch", x: 0, y: 0.03, z: 0, w: 74, d: 70, mat: "paving" });

  // Warehouse with a mezzanine along the north wall and high clerestory windows.
  {
    const wx = -14, wz = 20, w = 32, d = 18, h = 8.5;
    b.span(wx - w / 2 - 0.1, wx + w / 2 + 0.1, -0.1, GROUND_SLAB, wz - d / 2 - 0.1, wz + d / 2 + 0.1, "concrete");
    b.walls(wx, wz, 0, w, d, h, "brick", {
      doors: [{ face: "s", at: -8, w: 5, h: 4.6 }, { face: "s", at: 7, w: 5, h: 4.6 }, { face: "e", at: 0 }, { face: "w", at: 3 }],
      windows: { n: 6, s: 6, e: 3, w: 3 },
      win: { w: 1.6, y0: 4.8, y1: 6.1 },
      tint: [0.92, 0.8, 0.74],
    });
    b.slab(wx, wz, h + 0.3, w + 0.4, d + 0.4, 0.3, "metal", [], [0.55, 0.57, 0.6]);
    const mezzTop = 3.8, mezzEdge = wz + d / 2 - WALL_T - 5;
    b.slab(wx, (mezzEdge + wz + d / 2 - WALL_T) / 2, mezzTop, w - 2 * WALL_T, 5, 0.25, "steel", [], STEEL_GREY);
    const run = Math.ceil((mezzTop - GROUND_SLAB) / MAX_STEP - 1e-6) * STEP_RUN;
    const stairEnd = wx + 4;
    b.stairs(stairEnd - run, mezzEdge - 0.6, GROUND_SLAB, "+x", 1.2, mezzTop - GROUND_SLAB, "steel", STEEL_GREY);
    b.wall("x", wx, mezzEdge + 0.05, mezzTop, w - 2 * WALL_T, 1.05, 0.1, "steel",
      [{ at: stairEnd - 0.7 - wx, w: 1.4, y0: 0, y1: 2 }], STEEL_GREY);
    for (const lx of [-12, -2, 9]) b.lootAt(wx + lx, mezzTop + 0.05, mezzEdge + 2.5);
    for (const [lx, lz] of [[-10, -4], [0, -2], [10, -5], [12, 2]]) b.lootAt(wx + lx, GROUND_SLAB + 0.05, wz + lz);
    for (let i = 0; i < 3; i++) b.prop("crate", wx - 12 + i * 1.1, GROUND_SLAB, wz - 6, 0.3 * i, [1.0, 0.8, 1.0]);
    b.prop("barrel", wx + 13, GROUND_SLAB, wz - 6, 0, [0.6, 0.9, 0.6]);
  }

  // Container stacks: rows of 6 m boxes, some double-stacked with stairs up.
  const C = CONTAINER_COLOURS;
  const rows: Array<[number, number, number, boolean, number]> = [
    // x, z, level, open, colour
    [-28, -4, 0, false, 0], [-21.5, -4, 0, false, 1], [-21.5, -4, 1, false, 3], [-6, -4, 0, true, 2], [0.5, -4, 0, false, 4],
    [-28, -12, 0, true, 3], [-14, -12, 0, false, 0], [-7, -12, 0, false, 1], [-7, -12, 1, false, 2], [8, -12, 0, false, 3],
    [-24, -22, 0, false, 2], [-17.5, -22, 0, false, 4], [-4, -22, 0, true, 0], [10, -22, 0, false, 1], [10, -22, 1, false, 0],
    [16.5, -22, 0, false, 2],
  ];
  for (const [x, z, lvl, open, col] of rows) container(x, lvl * 2.59, z, true, C[col], open);
  // Stairs up the south side of the stack at (-7, -12).
  b.stairs(-10.03 - 0.3, -13.22 - 0.6, 0, "+x", 1.2, 5.18, "steel", STEEL_GREY);
  b.lootAt(-7, 5.2, -12); b.lootAt(-21.5, 5.2, -4); b.lootAt(10, 5.2, -22);

  b.deco({ kind: "waterTower", x: 24, y: 0, z: 24, radius: 3.2, legH: 14, tankH: 5.5, spread: 2.4 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(24 + sx * 2.4, 0, 24 + sz * 2.4, 0.4, 14, 0.4, "hidden");
  b.box(24, 14, 24, 5, 5.5, 5, "hidden");
  for (const [lx, lz, r] of [[22, 4, 0], [26, 9, 1.2], [-34, 8, 0.4]] as const) b.prop("tyre", lx, 0, lz, r, undefined, 0.9);
  b.prop("barrier", -38, 0, -12, 0, [1.55, 0.85, 0.65]);
  b.prop("barrier", -38, 0, -16, 0, [1.55, 0.85, 0.65]);
  POI_LIST.push({ name: "Varna Freight Yard", x: ox, z: oz, radius: 38, tier: "normal" });
}

// ── Holloway Farm (north-west) ────────────────────────────────────────────────

{
  const ox = -145, oz = 145;
  PADS.push({ x: ox, z: oz, w: 80, d: 72, y: 0, blend: 14 });
  HOUSES.push({ name: "farm_house", x: ox - 20, z: oz + 22, w: 12, d: 7, h: 2.8 });
  b.at(ox, 0, oz);

  // Big red barn with a hayloft over its north half.
  {
    const bx = 6, bz = 8, w = 14, d = 22, h = 5.2;
    b.span(bx - w / 2, bx + w / 2, -0.1, GROUND_SLAB, bz - d / 2, bz + d / 2, "concrete");
    b.walls(bx, bz, 0, w, d, h, "wood", {
      doors: [{ face: "s", at: 0, w: 4.5, h: 4.2 }, { face: "n", at: 0, w: 3, h: 2.6 }, { face: "e", at: -6 }],
      windows: { e: 2, w: 3 },
      tint: RED_BARN,
    });
    b.slab(bx, bz, h + 0.25, w, d, 0.25, "wood");
    b.deco({ kind: "gableRoof", x: bx, y: h + 0.25, z: bz, w: w + 0.6, d: d + 0.6, rise: 3.6, ridge: "z", mat: "metal", gable: "wood", tint: RED_BARN });
    const loftTop = 3.0, loftZ0 = bz;
    b.slab(bx, (loftZ0 + bz + d / 2 - WALL_T) / 2, loftTop, w - 2 * WALL_T, bz + d / 2 - WALL_T - loftZ0, 0.25, "wood");
    // Stairs up the inside of the east wall onto the loft edge.
    const run = Math.ceil((loftTop - GROUND_SLAB) / MAX_STEP - 1e-6) * STEP_RUN;
    const lx = bx + w / 2 - WALL_T - 0.6;
    b.stairs(lx, loftZ0 - run, GROUND_SLAB, "+z", 1.2, loftTop - GROUND_SLAB, "wood");
    b.wall("x", bx - 0.6, loftZ0 + 0.05, loftTop, w - 2 * WALL_T - 1.2, 1.0, 0.1, "wood");
    // Hay bales below and on the loft.
    const G = GROUND_SLAB;
    for (const [hx, hz, y, along] of [[-4, -6, G, 1], [-4, -3.4, G, 1], [-4, -4.7, G + 0.9, 1], [2, 4, loftTop, 0], [-3, 7, loftTop, 1]] as const) {
      b.box(bx + hx, y, bz + hz, along ? 2.4 : 1.2, 0.9, along ? 1.2 : 2.4, "hay");
    }
    b.lootAt(bx - 3, loftTop + 0.05, bz + 5); b.lootAt(bx + 3, loftTop + 0.05, bz + 9);
    b.lootAt(bx + 2, GROUND_SLAB + 0.05, bz - 6); b.lootAt(bx - 2, GROUND_SLAB + 0.05, bz + 2);
  }

  // Grain silos beside the barn.
  for (const [sx, sz] of [[-6, 16], [-6, 9]]) {
    b.deco({ kind: "silo", x: sx, y: 0, z: sz, radius: 2.4, height: 12 });
    b.box(sx, 0, sz, 3.6, 12, 3.6, "hidden");
  }

  // Fenced field of hay bales to the south.
  const fx0 = -32, fx1 = 18, fz0 = -32, fz1 = -10;
  const rail = (axis: "x" | "z", c: number, a: number, bb: number, gapAt: number) => {
    const len = bb - a, mid = (a + bb) / 2;
    if (axis === "x") b.wall("x", mid, c, 0, len, 1.1, 0.12, "wood", [{ at: gapAt - mid, w: 3.5, y0: 0, y1: 2 }], [0.75, 0.68, 0.6]);
    else b.wall("z", c, mid, 0, len, 1.1, 0.12, "wood", [{ at: gapAt - mid, w: 3.5, y0: 0, y1: 2 }], [0.75, 0.68, 0.6]);
  };
  rail("x", fz1, fx0, fx1, -4); rail("x", fz0, fx0, fx1, 10);
  rail("z", fx0, fz0, fz1, -20); rail("z", fx1, fz0, fz1, -24);
  const bales: Array<[number, number, number]> = [
    [-26, -16, 0], [-20, -26, 1], [-12, -20, 0], [-12, -21.2, 0], [-4, -27, 1], [4, -15, 0], [10, -24, 1], [-24, -24, 0],
  ];
  for (const [x, z, along] of bales) b.box(x, 0, z, along ? 2.4 : 1.2, 0.9, along ? 1.2 : 2.4, "hay");
  b.box(-12, 0.9, -20.6, 1.2, 0.9, 2.4, "hay");
  b.lootAt(-12, 0.1, -18.5); b.lootAt(4, 0.1, -16.5);
  b.prop("car", -22, 0, 12, 0, [1.9, 1.5, 4.7], undefined, 2);
  b.prop("jerrycan", -19.8, 0, 13.6, 0.5);
  POI_LIST.push({ name: "Holloway Farm", x: ox, z: oz, radius: 36, tier: "normal" });
}

// ── Radio Hill (south-west) ───────────────────────────────────────────────────

{
  const ox = -140, oz = -140, top = 16;
  FORMS.push({ x: ox, z: oz, height: top, inner: 20, outer: 58 });
  PADS.push({ x: ox, z: oz, w: 28, d: 28, y: top, blend: 7 });
  b.at(ox, top, oz);
  b.deco({ kind: "mast", x: 6, y: 0, z: 6, width: 2.2, height: 46 });
  b.box(6, 0, 6, 2.2, 46, 2.2, "hidden");
  b.box(6, 0, 6, 3.4, 0.5, 3.4, "concrete");

  // Transmitter hut with stairs on its north side up to the roof.
  const hx = -5, hz = 1, w = 10, d = 7, h = 3.2;
  b.span(hx - w / 2 - 0.1, hx + w / 2 + 0.1, -0.1, GROUND_SLAB, hz - d / 2 - 0.1, hz + d / 2 + 0.1, "concrete");
  b.walls(hx, hz, 0, w, d, GROUND_SLAB + h, "concrete", {
    doors: [{ face: "e", at: -1 }], windows: { s: 3, w: 1, n: 2 }, tint: [0.86, 0.86, 0.82],
  });
  const roof = GROUND_SLAB + h + SLAB_T;
  b.slab(hx, hz, roof, w + 0.2, d + 0.2, SLAB_T, "concrete");
  b.walls(hx, hz, roof, w, d, 0.9, "concrete", { t: 0.2, tint: [0.86, 0.86, 0.82], skip: ["n"] });
  b.wall("x", hx + 1.5, hz + d / 2 - 0.1, roof, w - 3, 0.9, 0.2, "concrete", [], [0.86, 0.86, 0.82]);
  const run = Math.ceil(roof / MAX_STEP - 1e-6) * STEP_RUN;
  // The flight runs west along the north wall and tops out at the gap in the parapet.
  b.stairs(hx - 4 + run, hz + d / 2 + 0.6, 0, "-x", 1.2, roof, "steel", STEEL_GREY);
  b.lootAt(hx - 2, GROUND_SLAB + 0.05, hz - 1, "high"); b.lootAt(hx + 2, GROUND_SLAB + 0.05, hz + 1);
  b.lootAt(hx, roof + 0.05, hz - 1, "high");

  // Sandbag bunker facing town.
  b.box(6, 0, -8.5, 6, 1.1, 0.9, "sandbag");
  b.box(3.4, 0, -6, 0.9, 1.1, 4.2, "sandbag");
  b.box(8.6, 0, -6, 0.9, 1.1, 4.2, "sandbag");
  b.prop("ammoBox", 6, 0, -6.5, 0.3);
  b.lootAt(6, 0.1, -5.5, "high");
  for (const [lx, lz, s] of [[-14, 12, 2.4], [14, -14, 3], [-16, -10, 2]] as const) b.prop("boulder", lx, -0.3, lz, lx * 0.3, [s * 0.75, s * 0.6, s * 0.75], s);
  POI_LIST.push({ name: "Radio Hill", x: ox, z: oz, radius: 30, tier: "high" });
}

// ── Gravel quarry (east) ──────────────────────────────────────────────────────

{
  const ox = 157, oz = 0, floor = -9;
  FORMS.push({ x: ox, z: oz, height: floor, inner: 18, outer: 38 });
  PADS.push({ x: ox, z: oz, w: 26, d: 26, y: floor, blend: 4 });
  b.at(ox, floor, oz);
  b.deco({ kind: "drape", x: 0, y: 0, z: 0, radius: 35 });

  // Steel loading platform on legs with stairs.
  const px0 = -7, px1 = -1, pz0 = 2, pz1 = 6, ptop = 4.5;
  for (const x of [px0 + 0.15, px1 - 0.15]) for (const z of [pz0 + 0.15, pz1 - 0.15]) b.span(x - 0.15, x + 0.15, 0, ptop - 0.25, z - 0.15, z + 0.15, "steel", STEEL_GREY);
  b.span(px0, px1, ptop - 0.25, ptop, pz0, pz1, "steel", STEEL_GREY);
  b.span(px0, px1, ptop, ptop + 1.0, pz1 - 0.08, pz1, "steel", STEEL_GREY);
  b.span(px0, px1, ptop, ptop + 1.0, pz0, pz0 + 0.08, "steel", STEEL_GREY);
  b.span(px1 - 0.08, px1, ptop, ptop + 1.0, pz0, pz1, "steel", STEEL_GREY);
  const run = Math.ceil(ptop / MAX_STEP - 1e-6) * STEP_RUN;
  b.stairs(px0 - run, (pz0 + pz1) / 2, 0, "+x", 1.2, ptop, "steel", STEEL_GREY);
  b.lootAt(-4, ptop + 0.05, 4, "high"); b.lootAt(-2, ptop + 0.05, 3);

  container(6, 0, -6, true, CONTAINER_COLOURS[3], true);
  container(6, 0, 7, false, CONTAINER_COLOURS[4]);
  for (const [lx, lz, s] of [[2, 2, 3.4], [-6, -7, 2.8], [10, 1, 2.4], [-10, 9, 3]] as const) {
    b.prop("boulder", lx, -0.3, lz, lx * 0.7, [s * 0.75, s * 0.6, s * 0.75], s);
  }
  b.lootAt(0, 0.1, -3); b.lootAt(-9, 0.1, -3);
  POI_LIST.push({ name: "Quarry", x: ox, z: oz, radius: 30, tier: "normal" });
}

// ── Route 9 gas station (north) ───────────────────────────────────────────────

{
  const ox = 20, oz = 160;
  PADS.push({ x: ox, z: oz, w: 36, d: 30, y: 0, blend: 10 });
  b.at(ox, 0, oz);
  b.deco({ kind: "groundPatch", x: -2, y: 0.03, z: 1, w: 30, d: 24, mat: "paving" });
  // Canopy over two pump islands.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(-4 + sx * 4.5, 0, sz * 3, 0.4, 5.0, 0.4, "steel", [0.85, 0.85, 0.85]);
  b.box(-4, 5.0, 0, 13, 0.6, 9, "metal", [0.9, 0.9, 0.9]);
  for (const ix of [-7, -1]) {
    b.box(ix, 0, 0, 1.1, 0.25, 4.2, "concrete");
    for (const pz of [-1.1, 1.1]) b.box(ix, 0.25, pz, 0.6, 1.6, 0.8, "metal", [0.8, 0.22, 0.18]);
  }
  b.prop("car", -4, 0, 0, 0, [1.9, 1.5, 4.7], undefined, 0);
  // Shop with a glass front, shelves inside and a flat roof.
  const sx = 6, sz = 10, w = 12, d = 8, h = 3.4;
  b.span(sx - w / 2 - 0.1, sx + w / 2 + 0.1, -0.1, GROUND_SLAB, sz - d / 2 - 0.1, sz + d / 2 + 0.1, "concrete");
  b.walls(sx, sz, 0, w, d, GROUND_SLAB + h, "plaster", {
    doors: [{ face: "s", at: -2.5, w: 1.6 }],
    windows: { s: 3, w: 2, e: 1 },
    win: { w: 2.0, y0: 0.8, y1: 2.6 },
    tint: [0.95, 0.95, 0.92],
  });
  b.slab(sx, sz, GROUND_SLAB + h + SLAB_T, w + 0.6, d + 0.6, SLAB_T, "concrete");
  for (let r = 0; r < 2; r++) {
    for (let i = 0; i < 3; i++) b.prop("shelves", sx + 0.5 + i * 1.05, GROUND_SLAB, sz + 0.5 + r * 2.4, 0);
    b.box(sx + 0.5 + 1.05, GROUND_SLAB, sz + 0.5 + r * 2.4, 3.2, 2.0, 0.5, "hidden");
  }
  b.box(sx - 4, GROUND_SLAB, sz + 1.5, 0.8, 1.0, 2.0, "steel", [0.5, 0.52, 0.55]);
  b.lootAt(sx + 1, GROUND_SLAB + 0.05, sz - 1); b.lootAt(sx + 3.5, GROUND_SLAB + 0.05, sz + 1.7); b.lootAt(sx - 3, GROUND_SLAB + 0.05, sz - 2);
  for (const [lx, lz] of [[-13, -8], [-12, -9.2]] as const) b.prop("barrel", lx, 0, lz, 0, [0.6, 0.9, 0.6]);
  b.prop("tyre", 10, 0, 3, 0.7, undefined, 0.9);
  b.prop("jerrycan", -1, 0, 3.2, 0.3);
  POI_LIST.push({ name: "Route 9 Fuel", x: ox, z: oz, radius: 18, tier: "normal" });
}

// ── Fairview Church (south) ───────────────────────────────────────────────────

{
  const ox = 0, oz = -158;
  PADS.push({ x: ox + 6, z: oz, w: 44, d: 44, y: 0, blend: 12 });
  b.at(ox, 0, oz);
  const STONE = [0.86, 0.82, 0.76] as const;
  // Nave: tall hall with pews; door faces town (north).
  const w = 12, d = 22, h = 6;
  b.span(-w / 2 - 0.1, w / 2 + 0.1, -0.1, GROUND_SLAB, -d / 2 - 0.1, d / 2 + 0.1, "concrete");
  b.walls(0, 0, 0, w, d, h, "brick", {
    doors: [{ face: "n", at: 0, w: 2.4, h: 3.2 }, { face: "s", at: 0, w: 1.2, h: 2.3 }, { face: "e", at: 6 }],
    windows: { e: 4, w: 4 },
    win: { w: 1.2, y0: 2.0, y1: 4.6 },
    tint: STONE,
  });
  b.slab(0, 0, h + 0.25, w, d, 0.25, "wood");
  b.deco({ kind: "gableRoof", x: 0, y: h + 0.25, z: 0, w: w + 0.6, d: d + 0.6, rise: 4.2, ridge: "z", mat: "tiles", gable: "brick", tint: STONE });
  for (let r = 0; r < 6; r++) for (const sx of [-1, 1]) b.box(sx * 3, GROUND_SLAB, 6 - r * 2.2, 3.6, 0.9, 0.6, "wood");
  b.lootAt(0, GROUND_SLAB + 0.05, -8); b.lootAt(-4.5, GROUND_SLAB + 0.05, 2);

  // Bell tower at the south end: switchback flights with landings, open belfry, spire.
  const tw = 5.3, tz = -d / 2 - tw / 2, inner = tw - 2 * WALL_T;
  const flightH = 2.2, flights = 5;
  const run = Math.ceil(flightH / MAX_STEP - 1e-6) * STEP_RUN;
  const belfry = GROUND_SLAB + flights * flightH;
  b.span(-tw / 2 - 0.1, tw / 2 + 0.1, -0.1, GROUND_SLAB, tz - tw / 2 - 0.1, tz + tw / 2, "concrete");
  b.walls(0, tz, 0, tw, tw, belfry - 0.25, "brick", { windows: { e: 1, w: 1 }, win: { w: 0.5, y0: 5, y1: 6.5 }, tint: STONE, skip: ["n"] });
  // Close the corners where the tower meets the nave's south wall.
  for (const sx of [-1, 1]) b.span(sx * tw / 2 - (sx > 0 ? WALL_T : 0), sx * tw / 2 + (sx < 0 ? WALL_T : 0), 0, belfry - 0.25, -d / 2 - WALL_T, -d / 2, "brick", STONE);
  const x0 = -run / 2, x1 = run / 2;
  const laneA = { z0: tz - inner / 2, z1: tz - inner / 2 + 1.1 };
  const laneB = { z0: laneA.z1, z1: laneA.z1 + 1.1 };
  for (let k = 0; k < flights; k++) {
    const ln = k % 2 === 0 ? laneA : laneB, even = k % 2 === 0;
    const y0 = GROUND_SLAB + k * flightH;
    b.stairs(even ? x0 : x1, (ln.z0 + ln.z1) / 2, y0, even ? "+x" : "-x", 1.1, flightH, "wood");
    if (k > 0) {
      // Landing where this flight starts (the previous one arrived here).
      const lx0 = even ? -inner / 2 : x1, lx1 = even ? x0 : inner / 2;
      b.span(lx0, lx1, y0 - 0.2, y0, laneA.z0, laneB.z1, "wood");
    }
  }
  const lastLane = (flights - 1) % 2 === 0 ? laneA : laneB;
  b.slab(0, tz, belfry, inner, inner, 0.25, "wood", [{ x0, x1, z0: lastLane.z0, z1: lastLane.z1 }]);
  b.walls(0, tz, belfry - 0.25, tw, tw, 3.6, "brick", {
    windows: { n: 1, s: 1, e: 1, w: 1 }, win: { w: 2.2, y0: 1.15, y1: 2.9 }, tint: STONE,
  });
  b.box(0, belfry + 3.35, tz, tw + 0.3, 0.3, tw + 0.3, "brick", STONE);
  b.deco({ kind: "spire", x: 0, y: belfry + 3.65, z: tz, w: tw - 0.4, h: 7 });
  b.lootAt(1.2, belfry + 0.05, tz + 1.2, "high");

  // Graveyard east of the church inside a low stone wall.
  const gx = 16, gz = 0;
  for (const [axis, cx, cz, len] of [["x", gx, gz + 10, 14], ["x", gx, gz - 10, 14], ["z", gx + 7, gz, 20]] as const) {
    b.wall(axis, cx, cz, 0, len, 0.9, 0.45, "concrete", [], STONE);
  }
  for (let i = 0; i < 4; i++) for (let j = 0; j < 6; j++) {
    if ((i * 7 + j * 3) % 5 === 0) continue;
    b.box(gx - 4 + i * 2.6, 0, gz - 7 + j * 2.8, 0.7, 0.95, 0.22, "concrete", [0.75, 0.75, 0.73]);
  }
  b.lootAt(gx + 2, 0.1, gz + 3);
  POI_LIST.push({ name: "Fairview Church", x: ox, z: oz - 6, radius: 18, tier: "normal" });
}

// ── Pinewood cabins (west) ────────────────────────────────────────────────────

{
  HOUSES.push(
    { name: "cabin_a", x: -166, z: -10, w: 8, d: 6, h: 2.6 },
    { name: "cabin_b", x: -150, z: 9, w: 7, d: 6, h: 2.6 },
    { name: "cabin_c", x: -173, z: 14, w: 8, d: 6, h: 2.6 },
  );
  b.at(0, 0, 0);
  b.box(-160, 0, -12, 2.4, 0.9, 1.0, "wood", [0.8, 0.65, 0.5]);
  b.box(-160, 0.9, -12, 2.4, 0.6, 1.0, "wood", [0.8, 0.65, 0.5]);
  b.box(-156, 0, 14, 1.0, 0.9, 2.4, "wood", [0.8, 0.65, 0.5]);
  POI_LIST.push({ name: "Pinewood", x: -162, z: 4, radius: 22, tier: "normal" });
}

// ── Country roads ─────────────────────────────────────────────────────────────

ROADS.push(
  { width: 5, points: [[0, 112], [0, 196]] },
  { width: 5, points: [[0, -112], [0, -146]] },
  { width: 5, points: [[112, 0], [126, 0], [150, 0]] },
  { width: 5, points: [[-112, 0], [-148, 2]] },
  { width: 5, points: [[80, -112], [84, -128], [100, -142], [111, -145]] },
  { width: 5, points: [[112, 80], [118, 100], [124, 116]] },
  { width: 5, points: [[-80, 112], [-98, 130], [-118, 140]] },
  { width: 5, points: [[-80, -112], [-98, -118], [-114, -124], [-126, -132]] },
);

// ── Woods (trunk colliders shared; trees drawn with thin instances) ───────────

function hash(n: number) {
  let h = (n * 2654435761) >>> 0;
  h ^= h >>> 15; h = Math.imul(h, 2246822519) >>> 0; h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

function distToRoad(x: number, z: number): number {
  let best = Infinity;
  for (const r of ROADS) {
    for (let i = 0; i + 1 < r.points.length; i++) {
      const [ax, az] = r.points[i], [bx, bz] = r.points[i + 1];
      const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
      best = Math.min(best, Math.hypot(x - ax - t * dx, z - az - t * dz));
    }
  }
  return best;
}

function clearOfStructures(x: number, z: number, pad: number): boolean {
  for (const p of PADS) if (Math.abs(x - p.x) < p.w / 2 + pad && Math.abs(z - p.z) < p.d / 2 + pad) return false;
  for (const h of HOUSES) if (Math.abs(x - h.x) < h.w / 2 + pad + 2 && Math.abs(z - h.z) < h.d / 2 + pad + 2) return false;
  for (const f of FORMS) if (f.height < 0 && Math.hypot(x - f.x, z - f.z) < f.outer) return false;
  return true;
}

export interface WoodTree { x: number; z: number; rot: number; height: number; variant: number }

export const WOOD_TREES: WoodTree[] = (() => {
  const out: WoodTree[] = [];
  const groves: Array<[number, number, number, number]> = [
    // centre x, z, radius, count
    [-160, 2, 34, 70], [-178, 78, 18, 22], [175, -62, 18, 20], [-96, -174, 20, 18], [92, 178, 18, 16], [-60, 165, 16, 12],
  ];
  let seed = 1;
  const half = 196;
  for (const [cx, cz, r, count] of groves) {
    let placed = 0;
    for (let i = 0; i < count * 6 && placed < count; i++) {
      seed++;
      const a = hash(seed) * Math.PI * 2, rr = Math.sqrt(hash(seed + 7777)) * r;
      const x = cx + Math.cos(a) * rr, z = cz + Math.sin(a) * rr;
      if (Math.abs(x) > half || Math.abs(z) > half) continue;
      if (Math.abs(x) < 118 && Math.abs(z) < 118) continue; // keep the town clear
      if (distToRoad(x, z) < 5) continue;
      if (!clearOfStructures(x, z, 2)) continue;
      if (out.some(t => Math.hypot(t.x - x, t.z - z) < 3.2)) continue;
      out.push({ x, z, rot: hash(seed + 3) * Math.PI * 2, height: 9 + hash(seed + 5) * 8, variant: Math.floor(hash(seed + 9) * 4) });
      placed++;
    }
  }
  return out;
})();

// ── Exports ───────────────────────────────────────────────────────────────────

export const STRUCTURE_BOXES: ReadonlyArray<SolidBox> = b.boxes;
export const POI_LOOT_SPOTS: ReadonlyArray<PoiLootSpot> = b.loot;
export const POI_PROPS: ReadonlyArray<PoiProp> = b.props;
export const DECOR: ReadonlyArray<Decor> = b.decor;
export const TERRAIN_PADS: ReadonlyArray<TerrainPad> = PADS;
export const LANDFORMS: ReadonlyArray<Landform> = FORMS;
export const POIS: ReadonlyArray<PointOfInterest> = POI_LIST;
export const POI_HOUSES: ReadonlyArray<PoiHouse> = HOUSES;
export const DIRT_ROADS: ReadonlyArray<DirtRoad> = ROADS;

/**
 * Every static collider box the points of interest add (structures, props
 * and tree trunks), as centre + size. Server and client physics both use it.
 */
export function poiColliderBoxes(groundAt: (x: number, z: number) => number):
  Array<{ x: number; y: number; z: number; w: number; h: number; d: number }> {
  const out: Array<{ x: number; y: number; z: number; w: number; h: number; d: number }> = STRUCTURE_BOXES.map(s => ({ x: s.x, y: s.y, z: s.z, w: s.w, h: s.h, d: s.d }));
  for (const t of WOOD_TREES) out.push({ x: t.x, y: groundAt(t.x, t.z) + 2, z: t.z, w: 0.6, h: 4, d: 0.6 });
  return out;
}

/**
 * Highest surface a glider can land on under (x, z) at or below maxY, or
 * -Infinity. The radio mast's collider is left out: nobody lands on a pole.
 */
export function structureTopAt(x: number, z: number, maxY = Infinity): number {
  let best = -Infinity;
  for (const s of STRUCTURE_BOXES) {
    if (s.h > 20) continue;
    if (Math.abs(x - s.x) > s.w / 2 || Math.abs(z - s.z) > s.d / 2) continue;
    const top = s.y + s.h / 2;
    if (top <= maxY && top > best) best = top;
  }
  return best;
}
