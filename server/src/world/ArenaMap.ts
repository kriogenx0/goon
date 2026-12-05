import { PhysicsWorld } from "./PhysicsWorld";
import {
  WALL_THICKNESS, WORLD_SIZE, BUILDINGS, getTerrainHeight, TREE_POSITIONS, TREE_TRUNK_RADIUS, COVER_PROPS,
  SIDEWALK_RECTS, SIDEWALK_TOP, buildTerrainHeightfield, poiColliderBoxes,
} from "goon-shared";

const CLIFF_H = 12;
export { CLIFF_H };

/** Heightfield resolution: 200 cells over 400m = 2m per cell. */
export const TERRAIN_SUBDIVISIONS = 200;

/** Calls addBox for every sidewalk kerb. Mirrors the client's street meshes. */
export function addSidewalkColliders(
  addBox: (x: number, y: number, z: number, w: number, h: number, d: number) => void,
) {
  for (const r of SIDEWALK_RECTS) addBox(r.x, SIDEWALK_TOP / 2, r.z, r.w, SIDEWALK_TOP, r.d);
}

export function buildArenaColliders(physics: PhysicsWorld) {
  const t = WALL_THICKNESS;

  // Rolling terrain — the same height function the client renders, so players
  // actually walk on the hills instead of a flat plane underneath them.
  const hf = buildTerrainHeightfield(WORLD_SIZE, TERRAIN_SUBDIVISIONS);
  physics.addHeightfield(hf.heights, hf.nrows, hf.ncols, hf.scale.x, hf.scale.y, hf.scale.z);
  // Safety floor well below the lowest valley in case anything tunnels through.
  physics.addStaticBox(0, -6, 0, WORLD_SIZE, 1, WORLD_SIZE);

  // Raised sidewalks (0.17m kerbs) — players step up onto them via autostep.
  addSidewalkColliders((x, y, z, w, h, d) => physics.addStaticBox(x, y, z, w, h, d));

  // Cliff walls — 12-unit (~40 ft) tall solid barriers at map edge
  const half = WORLD_SIZE / 2;
  const cw = 4;
  physics.addStaticBox( 0,           CLIFF_H / 2 - 3,  half + cw/2,  WORLD_SIZE, CLIFF_H, cw);
  physics.addStaticBox( 0,           CLIFF_H / 2 - 3, -half - cw/2,  WORLD_SIZE, CLIFF_H, cw);
  physics.addStaticBox( half + cw/2, CLIFF_H / 2 - 3,  0,            cw, CLIFF_H, WORLD_SIZE);
  physics.addStaticBox(-half - cw/2, CLIFF_H / 2 - 3,  0,            cw, CLIFF_H, WORLD_SIZE);

  // Building colliders — match visual door placement exactly
  for (const b of BUILDINGS) {
    const { x, z, w, d, h } = b;
    const groundY = getTerrainHeight(x, z);
    const cy = groundY + h / 2;
    const doorH = 2.2, doorW = 1.0;

    // Floor slab
    physics.addStaticBox(x, groundY + t / 2, z, w, t, d);
    // Roof slab
    physics.addStaticBox(x, groundY + h + t / 2, z, w + 0.4, t, d + 0.4);

    const addDoorX = (wx: number, wy: number, wz: number, wallW: number, wallH: number, wallD: number) => {
      const dh = Math.min(doorH, wallH - 0.05);
      const side = (wallW - doorW) / 2;
      physics.addStaticBox(wx, wy + dh / 2 + (wallH - dh) / 2 - wallH / 2, wz, wallW, wallH - dh, wallD);
      physics.addStaticBox(wx - doorW / 2 - side / 2, wy, wz, side, wallH, wallD);
      physics.addStaticBox(wx + doorW / 2 + side / 2, wy, wz, side, wallH, wallD);
    };
    const addDoorZ = (wx: number, wy: number, wz: number, wallW: number, wallH: number, wallD: number) => {
      const dh = Math.min(doorH, wallH - 0.05);
      const side = (wallD - doorW) / 2;
      physics.addStaticBox(wx, wy + dh / 2 + (wallH - dh) / 2 - wallH / 2, wz, wallW, wallH - dh, wallD);
      physics.addStaticBox(wx, wy, wz - doorW / 2 - side / 2, wallW, wallH, side);
      physics.addStaticBox(wx, wy, wz + doorW / 2 + side / 2, wallW, wallH, side);
    };

    const idx = BUILDINGS.indexOf(b);
    const twoDoors = idx % 3 === 0;
    const secondFace = idx % 2 === 0 ? "N" : "S";

    if (twoDoors && secondFace === "N") addDoorX(x, cy, z + d/2, w, h, t);
    else physics.addStaticBox(x, cy, z + d/2, w, h, t);

    if (twoDoors && secondFace === "S") addDoorX(x, cy, z - d/2, w, h, t);
    else physics.addStaticBox(x, cy, z - d/2, w, h, t);

    physics.addStaticBox(x - w/2, cy, z, t, h, d);    // W wall — solid

    addDoorZ(x + w/2, cy, z, t, h, d);                 // E wall — always door
  }

  // Tree trunk colliders
  for (const tp of TREE_POSITIONS) {
    const groundY = getTerrainHeight(tp.x, tp.z);
    physics.addStaticBox(tp.x, groundY + 2, tp.z, TREE_TRUNK_RADIUS * 2, 4, TREE_TRUNK_RADIUS * 2);
  }

  // Points of interest: walls, floors, stairs, towers, containers, props, woods
  for (const c of poiColliderBoxes(getTerrainHeight)) physics.addStaticBox(c.x, c.y, c.z, c.w, c.h, c.d);

  // Street cover: abandoned cars, barrels, crates, utility boxes, trash cans
  for (const c of COVER_PROPS) {
    const groundY = getTerrainHeight(c.x, c.z) + c.base;
    physics.addStaticBox(c.x, groundY + c.h / 2, c.z, c.w, c.h, c.d);
  }
}
