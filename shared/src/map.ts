import { CEILING_Y } from "./constants";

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

// Generate all 64 houses (16 blocks × 4 faces)
function generateBuildings(): Building[] {
  const blockCentres = [-60, -20, 20, 60];
  const buildings: Building[] = [];

  for (const bx of blockCentres) {
    for (const bz of blockCentres) {
      const tag = `${bx > 0 ? "+" : ""}${bx}_${bz > 0 ? "+" : ""}${bz}`;
      buildings.push(
        { name: `h${tag}_n`, x: bx,      z: bz - 10, w: 14, d: 6,  h: 2.5 },
        { name: `h${tag}_s`, x: bx,      z: bz + 10, w: 14, d: 6,  h: 2.5 },
        { name: `h${tag}_w`, x: bx - 10, z: bz,      w: 6,  d: 14, h: 2.5 },
        { name: `h${tag}_e`, x: bx + 10, z: bz,      w: 6,  d: 14, h: 2.5 },
      );
    }
  }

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
