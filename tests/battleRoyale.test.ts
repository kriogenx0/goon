/**
 * tests/battleRoyale.test.ts
 *
 * Battle royale rules: drop-in, zone, loot tables, carrying several guns,
 * attachments and gun ballistics. Uses the real server systems.
 */
import { describe, it, expect, beforeAll } from "vitest";
import {
  PlayerSchema, PickupSchema, RoomState, WEAPONS, hasWeapon,
  createRng, createFlightPath, flightPathLength, pickNextZoneCenter, isBattleRoyaleMode,
  getWeaponRarity, rollWeapon, GROUND_RARITY_WEIGHTS, SUPPLY_DROP_RARITY_WEIGHTS,
  generateLootSpots, isInsideBuilding, ATTACHMENTS, effectiveMagCapacity,
  getBallistics, damageAtRange, computeSpread, glideVelocity,
  DROP_STATE, DROP_ALTITUDE, BUILDINGS, InputSnapshot,
} from "../shared/src";
import { PickupSystem, makeWeaponPickup, makeAttachmentPickup } from "../server/src/systems/PickupSystem";
import { DropSystem } from "../server/src/systems/DropSystem";
import { WeaponSystem } from "../server/src/systems/WeaponSystem";
import { DamageSystem } from "../server/src/systems/DamageSystem";
import { PhysicsWorld } from "../server/src/world/PhysicsWorld";
import { MAX_GUNS, ownedGunIds, resetToStartingKit, equipWeapon } from "../server/src/systems/Loadout";

const byName = (n: string) => WEAPONS.find(w => w.name === n)!;

function input(over: Partial<InputSnapshot> = {}): InputSnapshot {
  return {
    seq: 0, tick: 0, dt: 0.05, moveX: 0, moveZ: 0, yaw: 0, pitch: 0,
    jump: false, sprint: false, crouch: false, fire: false, altFire: false,
    reload: false, loadBullet: false, useItem: false, interact: false,
    switchWeapon: -1, switchWeaponDelta: 0, ...over,
  };
}

function kitPlayer(x = 0, z = 0): PlayerSchema {
  const p = new PlayerSchema();
  resetToStartingKit(p);
  p.x = x; p.y = 0.9; p.z = z;
  return p;
}

describe("battle royale modes", () => {
  it("BR Solo ('br'), the 'game' room and squads all run the BR ruleset", () => {
    expect(isBattleRoyaleMode("br")).toBe(true);
    expect(isBattleRoyaleMode("game")).toBe(true);
    expect(isBattleRoyaleMode("br_squads")).toBe(true);
    expect(isBattleRoyaleMode("tdm")).toBe(false);
    expect(isBattleRoyaleMode("range")).toBe(false);
  });
});

describe("zone", () => {
  it("next circle always fits inside the current one", () => {
    const rng = createRng(42);
    for (let i = 0; i < 500; i++) {
      const r = 20 + rng() * 180, nr = r * (0.2 + rng() * 0.6);
      const cx = (rng() - 0.5) * 100, cz = (rng() - 0.5) * 100;
      const n = pickNextZoneCenter(cx, cz, r, nr, rng);
      expect(Math.hypot(n.x - cx, n.z - cz) + nr).toBeLessThanOrEqual(r + 1e-6);
    }
  });
});

describe("drop-in", () => {
  it("flight path crosses the map near the centre", () => {
    const p = createFlightPath(createRng(7));
    expect(flightPathLength(p)).toBeGreaterThan(250);
    // Midpoint within 40 m of the centre
    expect(Math.hypot((p.startX + p.endX) / 2, (p.startZ + p.endZ) / 2)).toBeLessThanOrEqual(40.01);
  });

  it("diving falls faster but steers slower than gliding level", () => {
    const level = glideVelocity(0), dive = glideVelocity(-Math.PI / 2);
    expect(dive.fall).toBeGreaterThan(level.fall);
    expect(dive.horizontal).toBeLessThan(level.horizontal);
  });

  it("players ride the ship, jump on SPACE, glide and land", () => {
    const state = new RoomState();
    const drop = new DropSystem(state);
    const human = kitPlayer();
    const bot = kitPlayer();
    const players = new Map([
      ["human", { schema: human, lastInput: null as InputSnapshot | null }],
      ["bot_0", { schema: bot, lastInput: null as InputSnapshot | null }],
    ]);
    drop.begin(players, createRng(1));
    expect(state.dropActive).toBe(true);
    expect(human.dropState).toBe(DROP_STATE.IN_SHIP);
    expect(human.y).toBe(DROP_ALTITUDE);

    const landed: string[] = [];
    // Ride for a second, then jump
    for (let i = 0; i < 20; i++) drop.update(0.05, players, id => landed.push(id));
    expect(human.dropState).toBe(DROP_STATE.IN_SHIP);
    players.get("human")!.lastInput = input({ jump: true, pitch: -1.2, moveZ: 1 });
    drop.update(0.05, players, id => landed.push(id));
    expect(human.dropState).toBe(DROP_STATE.GLIDING);

    // Glide until everyone is down (bot is pushed out at its planned point or the end of the line)
    for (let i = 0; i < 20 * 60 && (landed.length < 2 || state.dropActive); i++) drop.update(0.05, players, id => landed.push(id));
    expect(landed.sort()).toEqual(["bot_0", "human"]);
    expect(human.dropState).toBe(DROP_STATE.NONE);
    expect(human.y).toBeLessThan(5);
    expect(state.dropActive).toBe(false);
  });
});

describe("loot", () => {
  it("weapons have grounded rarity tiers", () => {
    expect(getWeaponRarity(byName("glock17"))).toBe("common");
    expect(getWeaponRarity(byName("ak47"))).toBe("rare");
    expect(getWeaponRarity(byName("m24"))).toBe("epic");
    expect(getWeaponRarity(byName("barrettm82"))).toBe("legendary");
  });

  it("loot is real-world guns only; supply drops only roll epic+", () => {
    const rng = createRng(3);
    for (let i = 0; i < 400; i++) {
      const ground = rollWeapon(GROUND_RARITY_WEIGHTS, rng);
      expect(ground.category).not.toBe("scifi");
      expect(["railgun", "plasmagun", "quantumsniper", "havocar"]).not.toContain(ground.name);
      expect(["epic", "legendary"]).toContain(getWeaponRarity(rollWeapon(SUPPLY_DROP_RARITY_WEIGHTS, rng)));
    }
  });

  it("most loot spots are inside buildings and every building gets some", () => {
    const spots = generateLootSpots(createRng(11));
    const indoor = spots.filter(s => s.indoor);
    expect(indoor.length).toBeGreaterThanOrEqual(BUILDINGS.length * 2);
    for (const s of indoor.filter(s => s.tier === undefined)) expect(isInsideBuilding(s.x, s.z)).toBe(true);
    // Every point of interest gets hand-placed loot too.
    expect(indoor.filter(s => s.tier !== undefined).length).toBeGreaterThan(50);
    for (const s of spots.filter(s => !s.indoor)) expect(isInsideBuilding(s.x, s.z, 1.5)).toBe(false);
  });

  it("match loot has a mix of guns (exact weapon ids), ammo, meds, armor and attachments", () => {
    const loot = new PickupSystem().spawnLootPickups(createRng(5));
    const kinds = new Set(loot.map(p => p.kind));
    for (const k of ["weapon", "magazine", "healthkit", "armor", "attachment"]) expect(kinds.has(k)).toBe(true);
    const gunIds = new Set(loot.filter(p => p.kind === "weapon").map(p => p.weaponId));
    expect(gunIds.size).toBeGreaterThan(12); // real variety, not one gun per ammo type
  });
});

describe("loadout", () => {
  it("picking up guns keeps up to 3, then swaps the one in hand", () => {
    const ps = new PickupSystem();
    const p = kitPlayer();
    const names = ["glock17", "mp5", "ak47", "awp"];
    const drops: PickupSchema[] = [];
    for (const n of names) {
      const d = ps.applyPickup(p, makeWeaponPickup(byName(n), 0, 0, 1));
      if (d) drops.push(d);
    }
    expect(ownedGunIds(p).length).toBe(MAX_GUNS);
    expect(drops.length).toBe(1);
    expect(drops[0].weaponId).toBe(byName("ak47").id); // the gun in hand was swapped for the AWP
    expect(p.activeWeaponSlot).toBe(byName("awp").id);
    expect(hasWeapon(p, byName("knife").id)).toBe(true);
  });

  it("switching guns loads the right ammo instead of firing another gun's mag", () => {
    const ps = new PickupSystem();
    const p = kitPlayer();
    ps.applyPickup(p, makeWeaponPickup(byName("glock17"), 0, 0, 1));
    ps.applyPickup(p, makeWeaponPickup(byName("ak47"), 0, 0, 1));
    expect(p.equippedMag.weaponType).toBe(byName("ak47").ammoType);
    equipWeapon(p, byName("glock17"));
    expect(p.equippedMag.weaponType).toBe(byName("glock17").ammoType);
    expect(p.equippedMag.currentBullets).toBe(byName("glock17").magCapacity);
    equipWeapon(p, byName("ak47"));
    expect(p.equippedMag.currentBullets).toBe(byName("ak47").magCapacity);
  });

  it("extended mag attachment grows magazines", () => {
    const ps = new PickupSystem();
    const p = kitPlayer();
    ps.applyPickup(p, makeWeaponPickup(byName("m4a1"), 0, 0, 1));
    const before = p.equippedMag.capacity;
    ps.applyPickup(p, makeAttachmentPickup("extmag", 0, 0));
    expect(p.attachments & ATTACHMENTS.extmag.bit).toBeTruthy();
    expect(p.equippedMag.capacity).toBe(Math.round(before * 1.5));
    expect(effectiveMagCapacity(byName("m4a1"), p.attachments)).toBe(Math.round(byName("m4a1").magCapacity * 1.5));
  });
});

describe("gun feel", () => {
  it("damage falls off with range, more for SMGs than snipers", () => {
    const smg = byName("mp5"), sniper = byName("awp");
    expect(damageAtRange(smg, 5)).toBe(smg.damage);
    expect(damageAtRange(smg, getBallistics(smg).range)).toBeLessThan(smg.damage * 0.6);
    expect(damageAtRange(sniper, 150) / sniper.damage).toBeGreaterThan(0.85);
  });

  it("long barrel pushes falloff out", () => {
    const ak = byName("ak47");
    const d = getBallistics(ak).falloffStart + 10;
    expect(damageAtRange(ak, d, ATTACHMENTS.barrel.bit)).toBeGreaterThan(damageAtRange(ak, d));
  });

  it("shotguns fire pellets; aiming and grips tighten spread; moving widens it", () => {
    expect(getBallistics(byName("rem870")).pellets).toBeGreaterThan(1);
    const ak = byName("ak47");
    const ctx = { moving: false, crouched: false, ads: false, airborne: false, bloom: 0, attachments: 0 };
    const hip = computeSpread(ak, ctx);
    expect(computeSpread(ak, { ...ctx, ads: true })).toBeLessThan(hip);
    expect(computeSpread(ak, { ...ctx, moving: true })).toBeGreaterThan(hip);
    expect(computeSpread(ak, { ...ctx, attachments: ATTACHMENTS.grip.bit })).toBeLessThan(hip);
    // Snipers are wild from the hip but pinpoint when scoped
    const awp = byName("awp");
    expect(computeSpread(awp, { ...ctx, ads: true })).toBeLessThan(computeSpread(awp, ctx) * 0.1);
  });

  it("semi-autos need a trigger release between shots; full-autos don't", () => {
    const ws = new WeaponSystem();
    const semi = kitPlayer(); const auto = kitPlayer();
    new PickupSystem().applyPickup(semi, makeWeaponPickup(byName("glock17"), 0, 0, 1));
    new PickupSystem().applyPickup(auto, makeWeaponPickup(byName("mp5"), 0, 0, 1));
    const shots: string[] = [];
    const players = new Map([
      ["semi", { schema: semi, lastInput: input({ fire: true }) }],
      ["auto", { schema: auto, lastInput: input({ fire: true }) }],
    ]);
    let now = 1000;
    for (let i = 0; i < 20; i++) { ws.update(players, now, 0.05, id => shots.push(id)); now += 50; }
    expect(shots.filter(s => s === "semi").length).toBe(1);
    expect(shots.filter(s => s === "auto").length).toBeGreaterThan(5);
  });
});

describe("hitscan with real physics", () => {
  let physics: PhysicsWorld;
  beforeAll(async () => {
    physics = await PhysicsWorld.create();
    // A wall 10 m in front of the origin
    physics.addStaticBox(0, 1.5, 10, 6, 3, 0.3);
    physics.step(); // colliders become visible to ray queries after a step
  });

  function duel(targetZ: number, weapon: string, targetX = 0) {
    const shooter = kitPlayer(0, 0);
    const target = kitPlayer(targetX, targetZ);
    new PickupSystem().applyPickup(shooter, makeWeaponPickup(byName(weapon), 0, 0, 1));
    const players = new Map([["s", { schema: shooter }], ["t", { schema: target }]]);
    const ds = new DamageSystem(physics);
    const hits = ds.processHitscan("s", 0, 0, byName(weapon).id, players, 0, 0, 0, () => 0.5);
    return { hits, target };
  }

  it("walls stop bullets", () => {
    expect(duel(15, "ak47").hits.length).toBe(0);
    // Same distance, off to the side of the wall — clear shot
    const { hits } = duel(5, "ak47");
    expect(hits.length).toBe(1);
  });

  it("a point-blank shotgun blast lands all pellets as one hit", () => {
    const { hits } = duel(3, "rem870");
    expect(hits.length).toBe(1);
    const b = getBallistics(byName("rem870"));
    expect(hits[0].damage).toBeGreaterThan(byName("rem870").damage);
    expect(b.pellets).toBe(8);
  });

  it("nobody can be shot while still inside the drop ship", () => {
    const shooter = kitPlayer(0, 0);
    const target = kitPlayer(0, 5);
    target.dropState = DROP_STATE.IN_SHIP;
    new PickupSystem().applyPickup(shooter, makeWeaponPickup(byName("ak47"), 0, 0, 1));
    const players = new Map([["s", { schema: shooter }], ["t", { schema: target }]]);
    expect(new DamageSystem(physics).processHitscan("s", 0, 0, byName("ak47").id, players, 0, 0).length).toBe(0);
  });
});
