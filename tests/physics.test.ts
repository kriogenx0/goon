/**
 * tests/physics.test.ts
 *
 * Runs the real server PhysicsWorld (Rapier) against the real arena colliders
 * and checks that movement feels right: players stand on the terrain, move at
 * the configured speeds, don't go faster diagonally, and land after jumping.
 */

import { describe, it, expect, beforeAll } from "vitest";
import { PhysicsWorld } from "../server/src/world/PhysicsWorld";
import { buildArenaColliders } from "../server/src/world/ArenaMap";
import {
  getTerrainHeight, PLAYER_HEIGHT, WALK_SPEED, RUN_SPEED, TICK_RATE,
  wishDirection, ROAD_RECTS, SIDEWALK_RECTS,
} from "../shared/src";

const DT = 1 / TICK_RATE;
let physics: PhysicsWorld;
let tick = 0;

function step(id: string, moveX: number, moveZ: number, opts: { jump?: boolean; sprint?: boolean; yaw?: number } = {}) {
  const r = physics.movePlayer(id, moveX, moveZ, opts.yaw ?? 0, !!opts.jump, false, !!opts.sprint, DT, tick++);
  physics.step();
  return r!;
}

beforeAll(async () => {
  physics = await PhysicsWorld.create();
  buildArenaColliders(physics);
  physics.step();
});

describe("player physics", () => {
  it("stands on hilly terrain instead of a flat plane", () => {
    // (130, 37) is open countryside with ~0.3m of terrain height; (-100,-100) is a ~2.3m valley
    for (const [x, z] of [[130, 37], [-100, -100], [120, -60]] as const) {
      const id = `hill_${x}_${z}`;
      physics.addPlayerBody(id, x, z);
      let p = { x, y: 0, z };
      for (let i = 0; i < 40; i++) p = step(id, 0, 0);
      const feet = p.y - PLAYER_HEIGHT / 2;
      expect(Math.abs(feet - getTerrainHeight(x, z))).toBeLessThan(0.1);
      physics.removePlayerBody(id);
    }
  });

  it("walks at WALK_SPEED and sprints at RUN_SPEED on the server tick", () => {
    physics.addPlayerBody("runner", 0, -30); // N-S street, open asphalt
    for (let i = 0; i < 10; i++) step("runner", 0, 0);
    const start = step("runner", 0, 0);
    let p = start;
    for (let i = 0; i < TICK_RATE; i++) p = step("runner", 0, 1); // 1 second of walking
    const walked = p.z - start.z;
    expect(walked).toBeGreaterThan(WALK_SPEED * 0.85);
    expect(walked).toBeLessThan(WALK_SPEED * 1.05);

    const s2 = p;
    for (let i = 0; i < TICK_RATE; i++) p = step("runner", 0, 1, { sprint: true });
    expect(p.z - s2.z).toBeGreaterThan(RUN_SPEED * 0.8);
    physics.removePlayerBody("runner");
  });

  it("does not move faster diagonally", () => {
    const d = wishDirection(1, 1, 0);
    expect(Math.hypot(d.x, d.z)).toBeCloseTo(1, 5);
  });

  it("jumps and lands back on the ground", () => {
    physics.addPlayerBody("jumper", 0, 30);
    for (let i = 0; i < 10; i++) step("jumper", 0, 0);
    const ground = step("jumper", 0, 0).y;
    let peak = ground;
    let p = step("jumper", 0, 0, { jump: true });
    for (let i = 0; i < 40; i++) {
      p = step("jumper", 0, 0);
      peak = Math.max(peak, p.y);
    }
    expect(peak - ground).toBeGreaterThan(1.5);
    expect(Math.abs(p.y - ground)).toBeLessThan(0.05);
    physics.removePlayerBody("jumper");
  });

  it("is blocked by building walls", () => {
    // House h-60_-60_w spans x -73..-67; walk west into its solid W wall from the street side
    physics.addPlayerBody("wall", -64, -60);
    let p = step("wall", 0, 0);
    for (let i = 0; i < 60; i++) p = step("wall", 0, 1, { yaw: -Math.PI / 2 });
    expect(p.x).toBeGreaterThan(-67.5);
    physics.removePlayerBody("wall");
  });
});

describe("street layout", () => {
  it("sidewalks never overlap road surfaces", () => {
    const overlap = (a: any, b: any) =>
      Math.abs(a.x - b.x) < (a.w + b.w) / 2 - 1e-6 && Math.abs(a.z - b.z) < (a.d + b.d) / 2 - 1e-6;
    for (const s of SIDEWALK_RECTS) for (const r of ROAD_RECTS) expect(overlap(s, r)).toBe(false);
  });

  it("terrain is flat under streets", () => {
    for (const r of ROAD_RECTS) {
      expect(Math.abs(getTerrainHeight(r.x, r.z))).toBeLessThan(1e-6);
    }
  });
});
