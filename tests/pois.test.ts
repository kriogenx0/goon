/**
 * tests/pois.test.ts
 *
 * Checks the points of interest: the layout is sane (inside the map, loot on
 * floors not inside walls, slopes walkable, stairs climbable) and, with the
 * real server physics, that players can actually climb to the upper floors.
 */

import { describe, it, expect, beforeAll } from "vitest";
import { PhysicsWorld } from "../server/src/world/PhysicsWorld";
import { buildArenaColliders } from "../server/src/world/ArenaMap";
import {
  STRUCTURE_BOXES, POI_LOOT_SPOTS, POIS, WOOD_TREES, LANDFORMS, BUILDINGS, WORLD_SIZE, PLAYER_HEIGHT, TICK_RATE,
  getTerrainHeight, structureTopAt, generateLootSpots, createRng,
} from "../shared/src";

const half = WORLD_SIZE / 2;

describe("points of interest layout", () => {
  it("has at least eight named places, all inside the map", () => {
    expect(POIS.length).toBeGreaterThanOrEqual(8);
    for (const p of POIS) expect(Math.max(Math.abs(p.x), Math.abs(p.z)) + p.radius).toBeLessThan(half);
    for (const s of STRUCTURE_BOXES) {
      expect(Math.abs(s.x) + s.w / 2).toBeLessThan(half);
      expect(Math.abs(s.z) + s.d / 2).toBeLessThan(half);
    }
  });

  it("puts every loot spot on a floor, roof or the ground, never inside a solid", () => {
    for (const l of POI_LOOT_SPOTS) {
      const inside = STRUCTURE_BOXES.some(s =>
        Math.abs(l.x - s.x) < s.w / 2 && Math.abs(l.z - s.z) < s.d / 2 &&
        l.y + 0.3 > s.y - s.h / 2 && l.y < s.y + s.h / 2 - 0.01);
      expect(inside).toBe(false);
      const onGround = Math.abs(l.y - getTerrainHeight(l.x, l.z)) < 0.4;
      const onFloor = Math.abs(structureTopAt(l.x, l.z, l.y + 0.1) - l.y) < 0.2;
      expect(onGround || onFloor).toBe(true);
    }
  });

  it("feeds its loot spots, with military-grade tiers, into match loot", () => {
    const spots = generateLootSpots(createRng(7));
    const poi = spots.filter(s => s.tier !== undefined);
    expect(poi.length).toBe(POI_LOOT_SPOTS.length);
    expect(poi.some(s => s.tier === "high")).toBe(true);
    expect(poi.some(s => (s.y ?? 0) > 5)).toBe(true); // rooftops and towers
  });

  it("keeps houses and woodland trees out of the structures", () => {
    for (const h of BUILDINGS) {
      for (const s of STRUCTURE_BOXES) {
        const overlap = Math.abs(h.x - s.x) < (h.w + s.w) / 2 && Math.abs(h.z - s.z) < (h.d + s.d) / 2;
        expect(overlap, `${h.name} overlaps a structure`).toBe(false);
      }
    }
    for (const t of WOOD_TREES) {
      const hit = STRUCTURE_BOXES.some(s => Math.abs(t.x - s.x) < s.w / 2 + 0.5 && Math.abs(t.z - s.z) < s.d / 2 + 0.5);
      expect(hit).toBe(false);
    }
  });

  it("has walkable hill and pit slopes (under the 50° climb limit)", () => {
    for (const f of LANDFORMS) {
      let steepest = 0;
      for (let r = f.inner; r < f.outer; r += 1) {
        for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) {
          const x = f.x + Math.cos(a) * r, z = f.z + Math.sin(a) * r;
          const x2 = f.x + Math.cos(a) * (r + 1), z2 = f.z + Math.sin(a) * (r + 1);
          steepest = Math.max(steepest, Math.abs(getTerrainHeight(x2, z2) - getTerrainHeight(x, z)));
        }
      }
      expect(Math.atan(steepest) * 180 / Math.PI).toBeLessThan(45);
    }
  });
});

describe("climbing with the real physics", () => {
  let physics: PhysicsWorld;
  let tick = 0;
  const DT = 1 / TICK_RATE;

  beforeAll(async () => {
    physics = await PhysicsWorld.create();
    buildArenaColliders(physics);
    physics.step();
  });

  /** Walk in a straight line for `seconds`, returning the final feet height. */
  function walk(id: string, x: number, z: number, moveX: number, moveZ: number, seconds: number): number {
    physics.addPlayerBody(id, x, z);
    let p = physics.movePlayer(id, 0, 0, 0, false, false, false, DT, tick++)!;
    for (let i = 0; i < 20; i++) { p = physics.movePlayer(id, 0, 0, 0, false, false, false, DT, tick++)!; physics.step(); }
    for (let i = 0; i < seconds * TICK_RATE; i++) {
      p = physics.movePlayer(id, moveX, moveZ, 0, false, false, false, DT, tick++)!;
      physics.step();
    }
    physics.removePlayerBody(id);
    return p.y - PLAYER_HEIGHT / 2;
  }

  it("walks up the Grand Hotel stairwell to the first floor", () => {
    // Bottom of the first flight: west end of the north-wall stairwell, climbing east.
    const feet = walk("hotel", 9.9, 25.4, 1, 0, 2.5);
    expect(feet).toBeGreaterThan(3.2);
  });

  it("climbs a Fort Kessler watchtower", () => {
    const feet = walk("tower", 116, -124.6, 0, 1, 3);
    expect(feet).toBeGreaterThan(4.5);
  });
});
