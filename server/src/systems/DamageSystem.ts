import {
  PlayerSchema, WEAPONS, PickupSchema, hasWeapon,
  getBallistics, damageAtRange, DROP_STATE, ATTACHMENTS, ATTACHMENT_NAMES,
  PLAYER_HEIGHT, EYE_HEIGHT_RATIO,
} from "goon-shared";
import { makeWeaponPickup, makeMagazinePickup, makeAttachmentPickup } from "./PickupSystem";
import { PhysicsWorld } from "../world/PhysicsWorld";
import { v4 as uuidv4 } from "uuid";

/** Eye height above the capsule centre (schema.y) — matches the client camera. */
const EYE_OFFSET = PLAYER_HEIGHT * EYE_HEIGHT_RATIO - PLAYER_HEIGHT / 2;

export class DamageSystem {
  constructor(private physics: PhysicsWorld) {}

  /** Spawn pickup items for all of a dead player's inventory (a loot pile where they fell). */
  createDeathDrops(schema: PlayerSchema): PickupSchema[] {
    const drops: PickupSchema[] = [];
    let i = 0;
    const spot = () => {
      const r = 0.8 + (i % 3) * 0.45;
      const a = i * 1.3;
      i++;
      return { x: schema.x + Math.cos(a) * r, z: schema.z + Math.sin(a) * r };
    };

    // Every gun carried; the one in hand keeps its loaded magazine
    for (const w of WEAPONS) {
      if ((w.category as string) === "melee" || !hasWeapon(schema, w.id)) continue;
      const { x, z } = spot();
      const drop = makeWeaponPickup(w, x, z, 0);
      const inHand = w.id === schema.activeWeaponSlot && schema.equippedMag.weaponType === w.ammoType;
      drop.bulletCount = inHand ? schema.equippedMag.currentBullets : 0;
      drop.capacity = inHand ? schema.equippedMag.capacity : w.magCapacity;
      drops.push(drop);
    }

    // Spare magazines with their exact bullet counts
    for (let mi = 0; mi < schema.magazines.length; mi++) {
      const mag = schema.magazines.at(mi);
      if (!mag || mag.currentBullets <= 0) continue;
      const def = WEAPONS.find(w => w.ammoType === mag.weaponType);
      if (!def) continue;
      const { x, z } = spot();
      const magDrop = makeMagazinePickup(def, x, z, mag.currentBullets);
      magDrop.capacity = mag.capacity;
      magDrop.bulletCount = mag.currentBullets;
      drops.push(magDrop);
    }

    // Loose bullets as stacks per ammo type
    for (let li = 0; li < schema.looseBulletCounts.length; li++) {
      const count = schema.looseBulletCounts.at(li) ?? 0;
      if (count <= 0) continue;
      const def = WEAPONS.find(w => w.ammoTypeIndex === li);
      if (!def) continue;
      const { x, z } = spot();
      const loose = new PickupSchema();
      loose.id = uuidv4();
      loose.kind = "loose_bullets";
      loose.weaponType = def.ammoType;
      loose.quantity = count;
      loose.x = x; loose.y = 0.3; loose.z = z;
      drops.push(loose);
    }

    // Attachments and leftover armor
    for (const name of ATTACHMENT_NAMES) {
      if ((schema.attachments & ATTACHMENTS[name].bit) === 0) continue;
      const { x, z } = spot();
      drops.push(makeAttachmentPickup(name, x, z));
    }
    if (schema.armor > 0) {
      const { x, z } = spot();
      const arm = new PickupSchema();
      arm.id = uuidv4(); arm.kind = "armor"; arm.quantity = schema.armor;
      arm.x = x; arm.y = 0.3; arm.z = z;
      drops.push(arm);
    }

    return drops;
  }

  /**
   * Resolve one trigger pull. Each pellet is cast along a spread-perturbed
   * ray; the nearest target on that ray takes the hit unless a wall is in
   * the way. Damage falls off with distance, headshots use the weapon's
   * multiplier, and armor soaks 40%.
   */
  processHitscan(
    shooterId: string,
    yaw: number,
    pitch: number,
    weaponId: number,
    players: Map<string, { schema: PlayerSchema }>,
    _serverTick: number,
    shooterRtt: number,
    spread = 0,
    rng: () => number = Math.random,
  ): Array<{ targetId: string; damage: number; isHeadshot: boolean }> {
    const def = WEAPONS.find(w => w.id === weaponId);
    if (!def) return [];

    const shooter = players.get(shooterId);
    if (!shooter) return [];

    const ballistics = getBallistics(def);
    const attachments = shooter.schema.attachments ?? 0;
    // schema.y is the capsule centre; the eye sits ~0.68 m above it
    // (matches the client camera), so rays can pass through doorways.
    const origin = {
      x: shooter.schema.x,
      y: shooter.schema.y + EYE_OFFSET,
      z: shooter.schema.z,
    };
    const rewindTicks = Math.round((shooterRtt / 2) / (1000 / 20));
    const pierce = def.name === "railgun";

    // Accumulate per target so one shotgun blast = one hit event
    const totals = new Map<string, { damage: number; isHeadshot: boolean }>();

    for (let pellet = 0; pellet < ballistics.pellets; pellet++) {
      // Random direction inside the spread cone
      let py = yaw, pp = pitch;
      if (spread > 0) {
        const r = Math.sqrt(rng()) * spread;
        const a = rng() * Math.PI * 2;
        py += Math.cos(a) * r;
        pp += Math.sin(a) * r;
      }
      const dirX = Math.cos(pp) * Math.sin(py);
      const dirY = Math.sin(pp);
      const dirZ = Math.cos(pp) * Math.cos(py);
      const denom = dirX * dirX + dirZ * dirZ;
      if (denom === 0) continue;

      // Collect candidates along this ray, nearest first
      const candidates: Array<{ targetId: string; t: number; isHeadshot: boolean; schema: PlayerSchema }> = [];
      for (const [targetId, { schema }] of players) {
        if (targetId === shooterId || !schema.alive) continue;
        if (schema.dropState === DROP_STATE.IN_SHIP) continue; // can't shoot people inside the plane

        const histPos = this.physics.getHistoricalPos(targetId, rewindTicks) ?? {
          x: schema.x, y: schema.y, z: schema.z,
        };
        // Gliders aren't in the physics world's history; use their live position
        const pos = schema.dropState === DROP_STATE.GLIDING ? { x: schema.x, y: schema.y, z: schema.z } : histPos;

        const t = ((pos.x - origin.x) * dirX + (pos.z - origin.z) * dirZ) / denom;
        if (t < 0 || t > ballistics.range) continue;

        const closestX = origin.x + dirX * t - pos.x;
        const closestZ = origin.z + dirZ * t - pos.z;
        const lateralDist = Math.sqrt(closestX * closestX + closestZ * closestZ);
        if (lateralDist >= 0.45) continue;

        // Vertical check — the ray must pass through the body, not over or under it
        const rayY = origin.y + dirY * t;
        if (rayY < pos.y - PLAYER_HEIGHT / 2 - 0.05 || rayY > pos.y + PLAYER_HEIGHT / 2 + 0.05) continue;

        const headY = pos.y + EYE_OFFSET;
        const isHeadshot = Math.abs(rayY - headY) < 0.3 && lateralDist < 0.25;
        candidates.push({ targetId, t, isHeadshot, schema });
      }
      candidates.sort((a, b) => a.t - b.t);

      for (const c of candidates) {
        const dist = c.t * Math.sqrt(denom + dirY * dirY);
        if (this.isBlocked(origin, dirX, dirY, dirZ, dist)) break; // wall between shooter and target
        let dmg = damageAtRange(def, c.t, attachments);
        if (c.isHeadshot) dmg *= ballistics.headshotMult;
        const prev = totals.get(c.targetId);
        totals.set(c.targetId, {
          damage: (prev?.damage ?? 0) + dmg,
          isHeadshot: (prev?.isHeadshot ?? false) || c.isHeadshot,
        });
        if (!pierce) break;
      }
    }

    const hit: Array<{ targetId: string; damage: number; isHeadshot: boolean }> = [];
    const killerEntry = players.get(shooterId);
    for (const [targetId, total] of totals) {
      const schema = players.get(targetId)!.schema;
      if (!schema.alive) continue;
      let dmg = Math.max(1, Math.round(total.damage));

      // Armor absorbs 40% of damage
      if (schema.armor > 0) {
        const absorbed = Math.min(schema.armor, Math.floor(dmg * 0.4));
        schema.armor = Math.max(0, schema.armor - absorbed);
        dmg -= absorbed;
      }
      schema.health = Math.max(0, schema.health - dmg);
      if (killerEntry) {
        killerEntry.schema.damageDealt = Math.min(65535, (killerEntry.schema.damageDealt ?? 0) + dmg);
      }
      hit.push({ targetId, damage: dmg, isHeadshot: total.isHeadshot });
      if (schema.health <= 0 && schema.alive) {
        schema.alive = false;
        schema.flags |= 0x04;
        schema.deaths = Math.min(255, (schema.deaths ?? 0) + 1);
        if (killerEntry) {
          killerEntry.schema.kills = Math.min(255, killerEntry.schema.kills + 1);
          // Store low 16-bits of a hash of shooterId for kill cam
          let h = 0;
          for (let ci = 0; ci < shooterId.length; ci++) h = (h * 31 + shooterId.charCodeAt(ci)) & 0xffff;
          schema.killerIdHash = h;
        }
      }
    }

    return hit;
  }

  private isBlocked(origin: { x: number; y: number; z: number }, dx: number, dy: number, dz: number, dist: number): boolean {
    const phys = this.physics as PhysicsWorld & { isRayBlocked?: PhysicsWorld["isRayBlocked"] };
    if (typeof phys.isRayBlocked !== "function") return false;
    return phys.isRayBlocked(origin, { x: dx, y: dy, z: dz }, dist);
  }

  processSplash(
    center: { x: number; y: number; z: number },
    radius: number,
    maxDamage: number,
    sourceId: string,
    players: Map<string, { schema: PlayerSchema }>,
  ) {
    for (const [, { schema }] of players) {
      if (!schema.alive) continue;
      const dx = schema.x - center.x;
      const dy = schema.y - center.y;
      const dz = schema.z - center.z;
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (dist >= radius) continue;

      const falloff = 1 - dist / radius;
      const dmg = Math.floor(maxDamage * falloff);
      schema.health = Math.max(0, schema.health - dmg);
      if (schema.health <= 0 && schema.alive) {
        schema.alive = false;
        schema.flags |= 0x04;
        const killerSchema = players.get(sourceId)?.schema;
        if (killerSchema) killerSchema.kills++;
      }
    }
  }

  processZoneDamage(
    players: Map<string, { schema: PlayerSchema }>,
    zoneCenterX: number,
    zoneCenterZ: number,
    zoneRadius: number,
    damagePerSec: number,
    dt: number,
  ) {
    if (damagePerSec <= 0) return;
    for (const [, { schema }] of players) {
      if (!schema.alive || schema.dropState !== DROP_STATE.NONE) continue;
      const dx = schema.x - zoneCenterX;
      const dz = schema.z - zoneCenterZ;
      const dist = Math.sqrt(dx * dx + dz * dz);
      if (dist > zoneRadius) {
        schema.health = Math.max(0, schema.health - damagePerSec * dt);
        if (schema.health <= 0 && schema.alive) {
          schema.alive = false;
          schema.flags |= 0x04;
        }
      }
    }
  }
}
