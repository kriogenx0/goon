import { v4 as uuidv4 } from "uuid";
import {
  PlayerSchema, PickupSchema, WEAPONS, MagazineSchema,
  PICKUP_RADIUS, LOOT_SPAWN_COUNT, WORLD_SIZE,
  grantWeapon, getTerrainHeight,
} from "goon-shared";
import { InputSnapshot } from "goon-shared";

export class PickupSystem {
  process(
    players: Map<string, { schema: PlayerSchema; lastInput: InputSnapshot | null }>,
    pickups: PickupSchema[],
    onWeaponDrop?: (drop: PickupSchema) => void,
  ) {
    for (const pickup of pickups) {
      if (pickup.collected) continue;

      for (const [, { schema, lastInput }] of players) {
        if (!schema.alive) continue;

        const dx = schema.x - pickup.x;
        const dz = schema.z - pickup.z;
        const dist = Math.sqrt(dx * dx + dz * dz);

        // Weapons: ONLY collect via E key (interact) — no auto walk-over
        // Other pickups (ammo, healthkit, armor, magazine): auto-collect on proximity
        const interactCollect = pickup.kind === "weapon" && dist <= PICKUP_RADIUS * 2.0 && lastInput?.interact;
        const autoCollect = pickup.kind !== "weapon" && dist <= PICKUP_RADIUS;

        if (interactCollect || autoCollect) {
          pickup.collected = true;
          const drop = this.applyPickup(schema, pickup);
          if (drop && onWeaponDrop) onWeaponDrop(drop);
          break;
        }
      }
    }
  }

  private applyPickup(schema: PlayerSchema, pickup: PickupSchema): PickupSchema | null {
    if (pickup.kind === "weapon") {
      const def = WEAPONS.find(w => w.ammoType === pickup.weaponType);
      if (!def) return null;

      // Always swap: drop the currently equipped weapon before picking up the new one
      let droppedWeapon: PickupSchema | null = null;

      const droppedDef = WEAPONS.find(w => w.id === schema.activeWeaponSlot);
      if (droppedDef) {
        // Create a drop pickup at the player's position
        const drop = new PickupSchema();
        drop.id = uuidv4();
        drop.kind = "weapon";
        drop.weaponType = droppedDef.ammoType;
        drop.quantity = 1;
        drop.bulletCount = schema.equippedMag.currentBullets;
        drop.capacity    = schema.equippedMag.capacity;
        drop.x = schema.x + (Math.random() - 0.5) * 1.5;
        drop.y = 0.3;
        drop.z = schema.z + (Math.random() - 0.5) * 1.5;
        drop.collected = false;
        droppedWeapon = drop;

        // Remove the old weapon from bitmask
        if (schema.activeWeaponSlot < 32)
          schema.weaponsOwnedLo &= ~(1 << schema.activeWeaponSlot);
        else
          schema.weaponsOwnedHi &= ~(1 << (schema.activeWeaponSlot - 32));
      }

      // Grant and equip the new weapon
      grantWeapon(schema, def.id);
      schema.activeWeaponSlot    = def.id;
      schema.equippedMag.weaponType = def.ammoType;
      schema.equippedMag.capacity   = pickup.capacity > 0 ? pickup.capacity : def.magCapacity;
      schema.equippedMag.currentBullets = pickup.bulletCount > 0
        ? pickup.bulletCount
        : Math.ceil(def.magCapacity / 2);

      return droppedWeapon;
    } else if (pickup.kind === "magazine") {
      const def = WEAPONS.find(w => w.ammoType === pickup.weaponType);
      if (!def) return null;
      const existing = Array.from(schema.magazines).filter(m => m?.weaponType === pickup.weaponType).length;
      if (existing < 6) {
        const mag = new MagazineSchema();
        mag.weaponType = pickup.weaponType;
        // Prefer bulletCount/capacity from schema (player drop), else use quantity/def defaults
        mag.capacity = pickup.capacity > 0 ? pickup.capacity : def.magCapacity;
        mag.currentBullets = pickup.bulletCount > 0 ? pickup.bulletCount : pickup.quantity;
        schema.magazines.push(mag);
      }
    } else if (pickup.kind === "loose_bullets") {
      const def = WEAPONS.find(w => w.ammoType === pickup.weaponType);
      if (!def) return null;
      const idx = def.ammoTypeIndex;
      const current = schema.looseBulletCounts.at(idx) ?? 0;
      schema.looseBulletCounts[idx] = Math.min(255, current + pickup.quantity);
    } else if (pickup.kind === "healthkit") {
      schema.health = Math.min(100, schema.health + pickup.quantity);
    } else if (pickup.kind === "armor") {
      schema.armor = Math.min(100, schema.armor + pickup.quantity);
    } else if (pickup.kind === "powerup_sprint") {
      schema.powerupSprintSecs = 30;
    } else if (pickup.kind === "powerup_firerate") {
      schema.powerupFireRateSecs = 30;
    } else if (pickup.kind === "powerup_jump") {
      schema.powerupJumpSecs = 30;
    }
    return null; // no weapon drop for non-weapon pickups
  }

  spawnLootPickups(): PickupSchema[] {
    const pickups: PickupSchema[] = [];
    const halfW = WORLD_SIZE / 2 - 10;
    const GOLDEN = 2.399963;

    // Ground loot: weapons, mags, loose bullets — randomly varied amounts
    for (let i = 0; i < LOOT_SPAWN_COUNT; i++) {
      const r = Math.sqrt((i + 1) / LOOT_SPAWN_COUNT) * halfW;
      const x = r * Math.cos(i * GOLDEN);
      const z = r * Math.sin(i * GOLDEN);
      const groundY = getTerrainHeight(x, z);
      // Skip lake floor (submerged loot)
      if (groundY < -0.5) continue;

      const p = new PickupSchema();
      p.id = uuidv4();
      p.x = x; p.y = groundY + 0.3; p.z = z;
      p.collected = false;

      // Rotate through weapon families deterministically but varied
      const wIdx = (i * 3 + Math.floor(i / 7)) % WEAPONS.length;
      const wDef = WEAPONS[wIdx];
      const roll = i % 4;

      if (roll === 0) {
        // Weapon + partial magazine (30-90% full)
        p.kind = "weapon";
        p.weaponType = wDef.ammoType;
        p.quantity = 1;
        p.bulletCount = Math.max(1, Math.floor(wDef.magCapacity * (0.3 + (i % 7) * 0.1)));
        p.capacity = wDef.magCapacity;
      } else if (roll === 1) {
        // Spare magazine — random fill 10-100%
        p.kind = "magazine";
        p.weaponType = wDef.ammoType;
        const fillPct = 0.1 + ((i * 17) % 10) * 0.09;
        p.bulletCount = Math.max(1, Math.floor(wDef.magCapacity * fillPct));
        p.capacity = wDef.magCapacity;
        p.quantity = p.bulletCount;
      } else if (roll === 2) {
        // Empty magazine — must load bullets into it
        p.kind = "magazine";
        p.weaponType = wDef.ammoType;
        p.bulletCount = 0;
        p.capacity = wDef.magCapacity;
        p.quantity = 0;
      } else {
        // Loose bullet stack
        p.kind = "loose_bullets";
        p.weaponType = wDef.ammoType;
        p.quantity = 3 + (i * 11) % 25;
      }

      pickups.push(p);
    }

    // Chests — fixed building-interior positions with full weapon + mags
    const CHEST_SPOTS: Array<{ x: number; z: number }> = [
      { x:  0,   z:  0   }, // center lodge
      { x:  20,  z:  60  }, // north house A
      { x: -35,  z:  55  }, // north factory
      { x:  25,  z: -55  }, // south barn
      { x: -35,  z: -50  }, // south warehouse
      { x:  70,  z:  15  }, // east house
      { x:  60,  z:  35  }, // east tower
      { x: -75,  z: -25  }, // west compound
    ];

    for (let i = 0; i < CHEST_SPOTS.length; i++) {
      const spot = CHEST_SPOTS[i];
      const groundY = getTerrainHeight(spot.x, spot.z);
      // Drop weapon + full mag + loose bullets as a chest bundle
      const wDef = WEAPONS[(i * 5 + 2) % WEAPONS.length];

      const chestWeapon = new PickupSchema();
      chestWeapon.id = uuidv4();
      chestWeapon.x = spot.x + 0.5; chestWeapon.y = groundY + 0.35; chestWeapon.z = spot.z;
      chestWeapon.kind = "weapon"; chestWeapon.weaponType = wDef.ammoType;
      chestWeapon.quantity = 1;
      chestWeapon.bulletCount = wDef.magCapacity; // full mag
      chestWeapon.capacity = wDef.magCapacity;
      chestWeapon.collected = false;
      pickups.push(chestWeapon);

      // Extra full spare mag
      const spareMag = new PickupSchema();
      spareMag.id = uuidv4();
      spareMag.x = spot.x - 0.5; spareMag.y = groundY + 0.35; spareMag.z = spot.z + 0.3;
      spareMag.kind = "magazine"; spareMag.weaponType = wDef.ammoType;
      spareMag.bulletCount = wDef.magCapacity;
      spareMag.capacity = wDef.magCapacity;
      spareMag.quantity = wDef.magCapacity;
      spareMag.collected = false;
      pickups.push(spareMag);

      // Loose bullet stack
      const loose = new PickupSchema();
      loose.id = uuidv4();
      loose.x = spot.x; loose.y = groundY + 0.3; loose.z = spot.z - 0.5;
      loose.kind = "loose_bullets"; loose.weaponType = wDef.ammoType;
      loose.quantity = wDef.magCapacity;
      loose.collected = false;
      pickups.push(loose);

      // Health kit in every chest
      const hk = new PickupSchema();
      hk.id = uuidv4(); hk.kind = "healthkit"; hk.quantity = 50;
      hk.x = spot.x + 1; hk.y = groundY + 0.3; hk.z = spot.z + 0.5; hk.collected = false;
      pickups.push(hk);

      // Armor in alternate chests
      if (i % 2 === 0) {
        const arm = new PickupSchema();
        arm.id = uuidv4(); arm.kind = "armor"; arm.quantity = 50;
        arm.x = spot.x - 1; arm.y = groundY + 0.3; arm.z = spot.z - 0.5; arm.collected = false;
        pickups.push(arm);
      }
    }

    // Scatter additional health kits and armor across the open map
    for (let i = 0; i < 30; i++) {
      const r2 = Math.sqrt((i + 1) / 30) * halfW;
      const hx = r2 * Math.cos(i * 1.618);
      const hz = r2 * Math.sin(i * 1.618);
      const gy = getTerrainHeight(hx, hz);
      if (gy < -0.5) continue;

      const item = new PickupSchema();
      item.id = uuidv4();
      item.x = hx; item.y = gy + 0.3; item.z = hz;
      item.kind = i % 3 === 0 ? "armor" : "healthkit";
      item.quantity = 25;
      item.collected = false;
      pickups.push(item);
    }

    // Scatter 10 powerups across the map
    const POWERUP_KINDS = ["powerup_sprint", "powerup_firerate", "powerup_jump"];
    for (let i = 0; i < 10; i++) {
      const r3 = Math.sqrt((i + 1) / 10) * halfW * 0.8;
      const px = r3 * Math.cos(i * 2.618);
      const pz = r3 * Math.sin(i * 2.618);
      const gy2 = getTerrainHeight(px, pz);
      if (gy2 < -0.5) continue;
      const p = new PickupSchema();
      p.id = uuidv4();
      p.x = px; p.y = gy2 + 0.4; p.z = pz;
      p.kind = POWERUP_KINDS[i % POWERUP_KINDS.length];
      p.quantity = 30; // seconds, informational
      p.collected = false;
      pickups.push(p);
    }

    return pickups;
  }

  /** Spawn a fresh wave of loose ammo scattered across the map. Called every 3 minutes. */
  spawnAmmoWave(): PickupSchema[] {
    const pickups: PickupSchema[] = [];
    const GOLDEN = 2.399963;
    const COUNT  = 60; // 60 ammo piles per wave

    for (let i = 0; i < COUNT; i++) {
      const r = Math.sqrt((i + 1) / COUNT) * (WORLD_SIZE / 2 - 15);
      const x = r * Math.cos(i * GOLDEN);
      const z = r * Math.sin(i * GOLDEN);
      const groundY = getTerrainHeight(x, z);

      const wDef = WEAPONS[i % WEAPONS.length];
      const p = new PickupSchema();
      p.id = uuidv4();
      p.x = x; p.y = groundY + 0.3; p.z = z;
      p.kind = "loose_bullets";
      p.weaponType = wDef.ammoType;
      p.quantity = wDef.magCapacity;
      p.collected = false;
      pickups.push(p);
    }

    return pickups;
  }
}
