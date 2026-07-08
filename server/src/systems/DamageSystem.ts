import { PlayerSchema, WEAPONS, PickupSchema } from "goon-shared";
import { PhysicsWorld } from "../world/PhysicsWorld";
import { v4 as uuidv4 } from "uuid";

export class DamageSystem {
  constructor(private physics: PhysicsWorld) {}

  /** Spawn pickup items for all of a dead player's inventory. */
  createDeathDrops(schema: PlayerSchema): PickupSchema[] {
    const drops: PickupSchema[] = [];
    const spread = 1.2; // scatter radius around corpse

    const makeBase = (i: number): PickupSchema => {
      const p = new PickupSchema();
      p.id = uuidv4();
      p.x = schema.x + Math.cos(i * 1.3) * spread;
      p.y = 0.3;
      p.z = schema.z + Math.sin(i * 1.3) * spread;
      p.collected = false;
      return p;
    };

    let i = 0;

    // Drop equipped weapon + its magazine
    const equippedDef = WEAPONS.find(w => w.id === schema.activeWeaponSlot);
    if (equippedDef && schema.equippedMag.weaponType !== "") {
      const weaponDrop = makeBase(i++);
      weaponDrop.kind = "weapon";
      weaponDrop.weaponType = equippedDef.ammoType;
      weaponDrop.quantity = 1;
      drops.push(weaponDrop);

      // Equipped mag (with current bullet count preserved)
      const magDrop = makeBase(i++);
      magDrop.kind = "magazine";
      magDrop.weaponType = equippedDef.ammoType;
      magDrop.bulletCount = schema.equippedMag.currentBullets;
      magDrop.capacity = schema.equippedMag.capacity;
      magDrop.quantity = schema.equippedMag.currentBullets;
      drops.push(magDrop);
    }

    // Drop all spare magazines with their exact bullet counts
    for (let mi = 0; mi < schema.magazines.length; mi++) {
      const mag = schema.magazines.at(mi);
      if (!mag) continue;
      const magDrop = makeBase(i++);
      magDrop.kind = "magazine";
      magDrop.weaponType = mag.weaponType;
      magDrop.bulletCount = mag.currentBullets;
      magDrop.capacity = mag.capacity;
      magDrop.quantity = mag.currentBullets;
      drops.push(magDrop);
    }

    // Drop loose bullets as stacks per ammo type
    for (let li = 0; li < schema.looseBulletCounts.length; li++) {
      const count = schema.looseBulletCounts.at(li) ?? 0;
      if (count <= 0) continue;
      const def = WEAPONS.find(w => w.ammoTypeIndex === li);
      if (!def) continue;
      const loose = makeBase(i++);
      loose.kind = "loose_bullets";
      loose.weaponType = def.ammoType;
      loose.quantity = count;
      drops.push(loose);
    }

    return drops;
  }
  processHitscan(
    shooterId: string,
    yaw: number,
    pitch: number,
    weaponId: number,
    players: Map<string, { schema: PlayerSchema }>,
    _serverTick: number,
    shooterRtt: number,
  ): Array<{ targetId: string; damage: number; isHeadshot: boolean }> {
    const def = WEAPONS.find(w => w.id === weaponId);
    if (!def) return [];

    const shooter = players.get(shooterId);
    if (!shooter) return [];

    const origin = {
      x: shooter.schema.x,
      y: shooter.schema.y + 1.5,
      z: shooter.schema.z,
    };

    const dirX = Math.cos(pitch) * Math.sin(yaw);
    const dirY = Math.sin(pitch);
    const dirZ = Math.cos(pitch) * Math.cos(yaw);

    const rewindTicks = Math.round((shooterRtt / 2) / (1000 / 20));
    const hit: Array<{ targetId: string; damage: number; isHeadshot: boolean }> = [];

    for (const [targetId, { schema }] of players) {
      if (targetId === shooterId || !schema.alive) continue;

      const histPos = this.physics.getHistoricalPos(targetId, rewindTicks) ?? {
        x: schema.x, y: schema.y, z: schema.z,
      };

      const toTarget = {
        x: histPos.x - origin.x,
        z: histPos.z - origin.z,
      };

      const denom = dirX * dirX + dirZ * dirZ;
      if (denom === 0) continue;
      const t = (toTarget.x * dirX + toTarget.z * dirZ) / denom;
      if (t < 0 || t > def.maxRange) continue;

      const closestX = origin.x + dirX * t - histPos.x;
      const closestZ = origin.z + dirZ * t - histPos.z;
      const lateralDist = Math.sqrt(closestX * closestX + closestZ * closestZ);

      if (lateralDist < 0.45) {
        let dmg = def.damage;

        // Headshot: ray passes close to the HEAD position (0.3m-radius sphere at top of capsule)
        const headY = histPos.y + 1.5; // head is ~1.5m above capsule centre
        const headDist = Math.abs(origin.y + dirY * t - headY);
        const isHeadshot = headDist < 0.3 && lateralDist < 0.25;
        if (isHeadshot) dmg = Math.round(dmg * 1.5); // +50% headshot bonus

        // Armor absorbs 40% of damage
        if (schema.armor > 0) {
          const absorbed = Math.min(schema.armor, Math.floor(dmg * 0.4));
          schema.armor = Math.max(0, schema.armor - absorbed);
          dmg -= absorbed;
        }
        schema.health = Math.max(0, schema.health - dmg);
        // Track damage dealt on the shooter's schema
        const killerEntry = players.get(shooterId);
        if (killerEntry) {
          killerEntry.schema.damageDealt = Math.min(65535, (killerEntry.schema.damageDealt ?? 0) + dmg);
        }
        hit.push({ targetId, damage: dmg, isHeadshot });
        if (schema.health <= 0 && schema.alive) {
          schema.alive = false;
          schema.flags |= 0x04;
          schema.deaths = Math.min(255, (schema.deaths ?? 0) + 1);
          if (killerEntry) {
            killerEntry.schema.kills++;
            // Store low 16-bits of a hash of shooterId for kill cam
            let h = 0;
            for (let ci = 0; ci < shooterId.length; ci++) h = (h * 31 + shooterId.charCodeAt(ci)) & 0xffff;
            schema.killerIdHash = h;
          }
        }
        if (def.name !== "railgun") break;
      }
    }

    return hit;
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
      if (!schema.alive) continue;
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
