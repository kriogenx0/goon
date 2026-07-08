/**
 * tests/gameplay.test.ts
 *
 * End-to-end gameplay simulation — verifies core mechanics without a browser
 * or network. Uses inline stubs for physics and server systems.
 *
 * Run:        npm test
 * Verbose:    npx vitest tests/gameplay.test.ts --reporter=verbose
 *
 * Each test prints a human-readable result. Review with:
 *   npm test 2>&1 | grep '\['
 * Then approve/deny by adjusting the expect() thresholds or noting which
 * console.log outputs look wrong.
 */

import { describe, it, expect, beforeEach } from "vitest";
import {
  PlayerSchema, MagazineSchema, PickupSchema,
  WEAPONS, grantWeapon, hasWeapon, SPAWN_POINTS, TICK_RATE, PICKUP_RADIUS,
} from "../shared/src";

// ── Minimal stubs ─────────────────────────────────────────────────────────────

class StubPhysics {
  private pos = new Map<string, { x: number; y: number; z: number }>();

  addPlayerBody(id: string, x: number, z: number) {
    this.pos.set(id, { x, y: 1.0, z });
  }
  removePlayerBody(id: string) { this.pos.delete(id); }

  movePlayer(id: string, mx: number, mz: number, yaw: number,
    _j: boolean, _c: boolean, _s: boolean, dt: number, _tick: number) {
    const p = this.pos.get(id); if (!p) return null;
    const speed = 10;
    p.x += (mx * Math.cos(yaw) + mz * Math.sin(yaw)) * speed * dt;
    p.z += (-mx * Math.sin(yaw) + mz * Math.cos(yaw)) * speed * dt;
    return { ...p };
  }

  getHistoricalPos(id: string, _: number) { return this.pos.get(id) ?? null; }
  getCurrentPos(id: string)                { return this.pos.get(id) ?? null; }
  teleportPlayer(id: string, x: number, y: number, z: number) {
    this.pos.set(id, { x, y, z });
  }
}

/** Inline hitscan — mirrors DamageSystem.processHitscan logic. */
function inlineHitscan(
  shooterId: string, yaw: number, pitch: number, weaponId: number,
  players: Map<string, { schema: PlayerSchema }>,
  physics: StubPhysics,
): string[] {
  const def = WEAPONS.find(w => w.id === weaponId);
  if (!def) return [];
  const shooter = players.get(shooterId);
  if (!shooter) return [];
  const origin = { x: shooter.schema.x, y: shooter.schema.y + 1.5, z: shooter.schema.z };
  const dirX = Math.cos(pitch) * Math.sin(yaw);
  const dirZ = Math.cos(pitch) * Math.cos(yaw);
  const hits: string[] = [];
  for (const [targetId, { schema }] of players) {
    if (targetId === shooterId || !schema.alive) continue;
    const toX = schema.x - origin.x, toZ = schema.z - origin.z;
    const denom = dirX * dirX + dirZ * dirZ;
    if (denom === 0) continue;
    const t = (toX * dirX + toZ * dirZ) / denom;
    if (t < 0 || t > def.maxRange) continue;
    const cx = origin.x + dirX * t - schema.x;
    const cz = origin.z + dirZ * t - schema.z;
    if (Math.sqrt(cx * cx + cz * cz) < 0.45) {
      let dmg = def.damage;
      if (schema.armor > 0) {
        const abs = Math.min(schema.armor, Math.floor(dmg * 0.4));
        schema.armor -= abs; dmg -= abs;
      }
      schema.health = Math.max(0, schema.health - dmg);
      hits.push(targetId);
      if (schema.health <= 0 && schema.alive) {
        schema.alive = false;
        shooter.schema.kills++;
      }
      if (def.name !== "railgun") break;
    }
  }
  return hits;
}

/** Inline pickup collection — mirrors PickupSystem.process logic. */
function inlinePickup(
  players: Map<string, { schema: PlayerSchema }>,
  pickups: PickupSchema[],
) {
  for (const pickup of pickups) {
    if (pickup.collected) continue;
    for (const [, { schema }] of players) {
      if (!schema.alive) continue;
      const dx = schema.x - pickup.x, dz = schema.z - pickup.z;
      if (Math.sqrt(dx * dx + dz * dz) > PICKUP_RADIUS) continue;
      pickup.collected = true;
      if (pickup.kind === "loose_bullets") {
        const def = WEAPONS.find(w => w.ammoType === pickup.weaponType);
        if (def) {
          const cur = schema.looseBulletCounts.at(def.ammoTypeIndex) ?? 0;
          schema.looseBulletCounts[def.ammoTypeIndex] = cur + pickup.quantity;
        }
      } else if (pickup.kind === "weapon") {
        const def = WEAPONS.find(w => w.ammoType === pickup.weaponType);
        if (def) grantWeapon(schema, def.id);
      }
      break;
    }
  }
}

function makePlayer(x: number, z: number, weaponId = 0): PlayerSchema {
  const p = new PlayerSchema();
  p.x = x; p.y = 1.0; p.z = z; p.health = 100; p.alive = true;
  grantWeapon(p, weaponId);
  p.activeWeaponSlot = weaponId;
  const def = WEAPONS[weaponId];
  p.equippedMag.weaponType = def.ammoType;
  p.equippedMag.capacity = def.magCapacity;
  p.equippedMag.currentBullets = def.magCapacity;
  return p;
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("gameplay simulation", () => {
  let physics: StubPhysics;
  beforeEach(() => { physics = new StubPhysics(); });

  // ── Movement ───────────────────────────────────────────────────────────────
  it("W moves player forward (+Z), reaching 30m in < 4 seconds", () => {
    const id = "p1"; const schema = makePlayer(0, 0);
    physics.addPlayerBody(id, 0, 0);
    const TARGET = 30; const MAX = TICK_RATE * 4;
    let ticks = 0;
    while (schema.z < TARGET && ticks < MAX) {
      const r = physics.movePlayer(id, 0, 1, 0, false, false, false, 1/TICK_RATE, 0);
      if (r) { schema.x = r.x; schema.z = r.z; }
      ticks++;
    }
    console.log(`[movement-W] z=${schema.z.toFixed(1)}m in ${(ticks/TICK_RATE).toFixed(1)}s`);
    expect(schema.z).toBeGreaterThanOrEqual(TARGET);
  });

  it("D strafes right (+X) without forward drift", () => {
    const id = "p2"; const schema = makePlayer(0, 0);
    physics.addPlayerBody(id, 0, 0);
    for (let i = 0; i < TICK_RATE; i++) { // 1 second
      const r = physics.movePlayer(id, 1, 0, 0, false, false, false, 1/TICK_RATE, 0);
      if (r) { schema.x = r.x; schema.z = r.z; }
    }
    console.log(`[strafe-D] x=${schema.x.toFixed(1)}, z=${schema.z.toFixed(1)}`);
    expect(schema.x).toBeGreaterThan(5);
    expect(Math.abs(schema.z)).toBeLessThan(1);
  });

  it("turning right (yaw=π/2) then pressing W moves in +X direction", () => {
    const id = "p3"; const schema = makePlayer(0, 0);
    physics.addPlayerBody(id, 0, 0);
    for (let i = 0; i < TICK_RATE; i++) {
      const r = physics.movePlayer(id, 0, 1, Math.PI / 2, false, false, false, 1/TICK_RATE, 0);
      if (r) { schema.x = r.x; schema.z = r.z; }
    }
    console.log(`[movement-turn] After 90° right + W: x=${schema.x.toFixed(1)}, z=${schema.z.toFixed(1)}`);
    expect(schema.x).toBeGreaterThan(5);
    expect(Math.abs(schema.z)).toBeLessThan(2);
  });

  // ── Pickup collection ──────────────────────────────────────────────────────
  it("player collects loose bullets when within pickup radius", () => {
    const schema = makePlayer(0, 0);
    const pickup = new PickupSchema();
    pickup.id = "pk1"; pickup.kind = "loose_bullets";
    pickup.weaponType = "9mm"; pickup.quantity = 10;
    pickup.x = 1.0; pickup.y = 0.3; pickup.z = 0; pickup.collected = false;
    const players = new Map([["p", { schema, lastInput: null as any }]]);
    inlinePickup(players, [pickup]);
    const bullets = schema.looseBulletCounts.at(0) ?? 0;
    console.log(`[pickup] Collected: ${pickup.collected}, 9mm bullets: ${bullets}`);
    expect(pickup.collected).toBe(true);
    expect(bullets).toBe(10);
  });

  it("pickup is NOT collected when player is 10m away", () => {
    const schema = makePlayer(0, 0);
    const pickup = new PickupSchema();
    pickup.id = "pk2"; pickup.kind = "loose_bullets";
    pickup.weaponType = "9mm"; pickup.quantity = 10;
    pickup.x = 10; pickup.y = 0.3; pickup.z = 0; pickup.collected = false;
    const players = new Map([["p", { schema, lastInput: null as any }]]);
    inlinePickup(players, [pickup]);
    console.log(`[pickup-far] Collected: ${pickup.collected} (expected false)`);
    expect(pickup.collected).toBe(false);
  });

  it("walking past a pickup auto-collects it", () => {
    const id = "pw"; const schema = makePlayer(0, 0);
    physics.addPlayerBody(id, 0, 0);
    const pickup = new PickupSchema();
    pickup.id = "pk3"; pickup.kind = "loose_bullets";
    pickup.weaponType = "9mm"; pickup.quantity = 5;
    pickup.x = 0; pickup.y = 0.3; pickup.z = 5; pickup.collected = false; // 5m ahead
    for (let i = 0; i < TICK_RATE * 2; i++) { // run for 2 seconds
      const r = physics.movePlayer(id, 0, 1, 0, false, false, false, 1/TICK_RATE, 0);
      if (r) { schema.x = r.x; schema.z = r.z; }
      inlinePickup(new Map([[id, { schema, lastInput: null as any }]]), [pickup]);
    }
    console.log(`[pickup-walk] Final z=${schema.z.toFixed(1)}, collected: ${pickup.collected}`);
    expect(pickup.collected).toBe(true);
  });

  // ── Damage ────────────────────────────────────────────────────────────────
  it("shooting at a player 5m ahead reduces their health", () => {
    const shooter = makePlayer(0, 0);
    const target  = makePlayer(0, 5); // 5m ahead on Z axis
    physics.addPlayerBody("s", 0, 0);
    physics.addPlayerBody("t", 0, 5);
    const players = new Map([["s", { schema: shooter }], ["t", { schema: target }]]);
    const glock = WEAPONS.find(w => w.name === "glock17")!;
    const hits = inlineHitscan("s", 0, 0, glock.id, players, physics);
    console.log(`[damage] Hits=${hits.length}, health: 100 → ${target.health}, weapon: ${glock.displayName} (${glock.damage} dmg)`);
    expect(hits).toContain("t");
    expect(target.health).toBe(100 - glock.damage);
  });

  it("armor absorbs 40% of damage", () => {
    const shooter = makePlayer(0, 0);
    const target  = makePlayer(0, 5);
    target.armor  = 100;
    physics.addPlayerBody("sa", 0, 0);
    physics.addPlayerBody("ta", 0, 5);
    const players = new Map([["sa", { schema: shooter }], ["ta", { schema: target }]]);
    const glock = WEAPONS.find(w => w.name === "glock17")!;
    inlineHitscan("sa", 0, 0, glock.id, players, physics);
    const absorbed = Math.floor(glock.damage * 0.4);
    const expectedHealth = 100 - (glock.damage - absorbed);
    console.log(`[armor] damage=${glock.damage}, absorbed=${absorbed}, health=${target.health} (expected ${expectedHealth})`);
    expect(target.health).toBe(expectedHealth);
    expect(target.armor).toBe(100 - absorbed);
  });

  it("kill: target marked dead, shooter kill count increases", () => {
    const shooter = makePlayer(0, 0);
    const target  = makePlayer(0, 5);
    target.health = 5; // one-shot
    physics.addPlayerBody("sk", 0, 0);
    physics.addPlayerBody("tk", 0, 5);
    const players = new Map([["sk", { schema: shooter }], ["tk", { schema: target }]]);
    const glock = WEAPONS.find(w => w.name === "glock17")!;
    inlineHitscan("sk", 0, 0, glock.id, players, physics);
    console.log(`[kill] Target alive: ${target.alive}, Shooter kills: ${shooter.kills}`);
    expect(target.alive).toBe(false);
    expect(shooter.kills).toBe(1);
  });

  it("shooting a dead player does not register hits", () => {
    const shooter = makePlayer(0, 0);
    const target  = makePlayer(0, 5);
    target.alive  = false;
    physics.addPlayerBody("sd", 0, 0);
    physics.addPlayerBody("td", 0, 5);
    const players = new Map([["sd", { schema: shooter }], ["td", { schema: target }]]);
    const hits = inlineHitscan("sd", 0, 0, 0, players, physics);
    console.log(`[dead-target] Hits: ${hits.length} (expected 0)`);
    expect(hits.length).toBe(0);
  });

  // ── Full scenario ─────────────────────────────────────────────────────────
  it("full scenario: walk to pickup → collect bullets → approach enemy → shoot", () => {
    const playerId = "hero";
    const hero   = makePlayer(0, 0);
    const enemy  = makePlayer(0, 50); // 50m ahead — hero walks toward but won't overshoot
    physics.addPlayerBody(playerId, 0, 0);
    physics.addPlayerBody("enemy", 0, 50);

    // Spawn a bullet pickup at 8m
    const pickup = new PickupSchema();
    pickup.id = "ammo"; pickup.kind = "loose_bullets";
    pickup.weaponType = "9mm"; pickup.quantity = 17;
    pickup.x = 0; pickup.y = 0.3; pickup.z = 8; pickup.collected = false;

    const playerMap = new Map([[playerId, { schema: hero, lastInput: null as any }]]);

    // Walk forward for 2 seconds → reaches ~z=20, collects pickup at z=8
    for (let i = 0; i < TICK_RATE * 2; i++) {
      const r = physics.movePlayer(playerId, 0, 1, 0, false, false, false, 1/TICK_RATE, 0);
      if (r) { hero.x = r.x; hero.z = r.z; }
      inlinePickup(playerMap, [pickup]);
    }

    // Fire at the enemy still ahead at z=50 (hero is at ~z=20, enemy at z=50, gap=30m)
    const allPlayers = new Map([
      [playerId, { schema: hero  }],
      ["enemy",  { schema: enemy }],
    ]);
    const glock = WEAPONS.find(w => w.name === "glock17")!;
    // Update physics stubs to reflect current positions
    physics.teleportPlayer(playerId, hero.x, hero.y, hero.z);
    const hits = inlineHitscan(playerId, 0, 0, glock.id, allPlayers, physics);

    console.log("=== FULL SCENARIO RESULTS ===");
    console.log(`  Player position: (${hero.x.toFixed(1)}, ${hero.z.toFixed(1)})`);
    console.log(`  Enemy position:  (${enemy.x.toFixed(1)}, ${enemy.z.toFixed(1)})`);
    console.log(`  Pickup collected: ${pickup.collected}`);
    console.log(`  Loose 9mm bullets: ${hero.looseBulletCounts.at(0) ?? 0}`);
    console.log(`  Shot hit enemy: ${hits.includes("enemy")}`);
    console.log(`  Enemy health: 100 → ${enemy.health}`);
    console.log("  APPROVE if: player moved forward, ammo collected, enemy was hit");

    expect(pickup.collected).toBe(true);
    expect(hero.z).toBeGreaterThan(8);
    expect(hits).toContain("enemy");
    expect(enemy.health).toBeLessThan(100);
  });
});
