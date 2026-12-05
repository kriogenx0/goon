import { v4 as uuidv4 } from "uuid";
import {
  PlayerSchema, PickupSchema, WEAPONS, MagazineSchema, WeaponDef,
  PICKUP_RADIUS, WORLD_SIZE, PLAYER_HEIGHT, HIGH_TIER_RARITY_WEIGHTS,
  grantWeapon, hasWeapon, getTerrainHeight,
  Rng, createRng, generateLootSpots, rollWeapon, getWeaponRarity,
  GROUND_RARITY_WEIGHTS, SUPPLY_DROP_RARITY_WEIGHTS,
  ATTACHMENTS, ATTACHMENT_NAMES, AttachmentName, effectiveMagCapacity,
  pickupWeaponDef, lootableWeapons, DROP_STATE,
} from "goon-shared";
import { InputSnapshot } from "goon-shared";
import { MAX_GUNS, equipWeapon, ownedGunIds, removeWeapon, isMelee } from "./Loadout";

const MAX_MAGS_PER_AMMO = 6;

function basePickup(x: number, z: number, yOffset = 0.3): PickupSchema {
  const p = new PickupSchema();
  p.id = uuidv4();
  p.x = x;
  p.y = getTerrainHeight(x, z) + yOffset;
  p.z = z;
  p.collected = false;
  return p;
}

export function makeWeaponPickup(def: WeaponDef, x: number, z: number, fillFrac: number): PickupSchema {
  const p = basePickup(x, z, 0.35);
  p.kind = "weapon";
  p.weaponType = def.ammoType;
  p.weaponId = def.id;
  p.rarity = getWeaponRarity(def);
  p.quantity = 1;
  p.capacity = def.magCapacity;
  p.bulletCount = Math.max(1, Math.round(def.magCapacity * Math.max(0, Math.min(1, fillFrac))));
  return p;
}

export function makeMagazinePickup(def: WeaponDef, x: number, z: number, bullets: number): PickupSchema {
  const p = basePickup(x, z);
  p.kind = "magazine";
  p.weaponType = def.ammoType;
  p.capacity = def.magCapacity;
  p.bulletCount = Math.min(def.magCapacity, bullets);
  p.quantity = p.bulletCount;
  return p;
}

export function makeAttachmentPickup(name: AttachmentName, x: number, z: number): PickupSchema {
  const p = basePickup(x, z);
  p.kind = "attachment";
  p.attachment = name;
  p.quantity = 1;
  return p;
}

export class PickupSystem {
  process(
    players: Map<string, { schema: PlayerSchema; lastInput: InputSnapshot | null }>,
    pickups: PickupSchema[],
    onWeaponDrop?: (drop: PickupSchema) => void,
  ) {
    for (const pickup of pickups) {
      if (pickup.collected) continue;

      for (const [, { schema, lastInput }] of players) {
        if (!schema.alive || schema.dropState !== DROP_STATE.NONE) continue;

        const dx = schema.x - pickup.x;
        const dz = schema.z - pickup.z;
        const dist = Math.sqrt(dx * dx + dz * dz);
        // Same floor only: loot upstairs can't be grabbed through the ceiling.
        if (Math.abs(schema.y - PLAYER_HEIGHT / 2 - pickup.y) > 1.5) continue;

        // Weapons: ONLY collect via E key (interact) — no auto walk-over
        // Other pickups (ammo, healthkit, armor, magazine, attachments): auto-collect on proximity
        const interactCollect = pickup.kind === "weapon" && dist <= PICKUP_RADIUS * 2.0 && lastInput?.interact;
        const autoCollect = pickup.kind !== "weapon" && dist <= PICKUP_RADIUS && this.wouldUse(schema, pickup);

        if (interactCollect || autoCollect) {
          pickup.collected = true;
          const drop = this.applyPickup(schema, pickup);
          if (drop && onWeaponDrop) onWeaponDrop(drop);
          break;
        }
      }
    }
  }

  /** Don't vacuum up things that would be wasted (full health, attachment already owned). */
  private wouldUse(schema: PlayerSchema, pickup: PickupSchema): boolean {
    if (pickup.kind === "healthkit") return schema.health < 100;
    if (pickup.kind === "armor") return schema.armor < 100;
    if (pickup.kind === "attachment") {
      const att = ATTACHMENTS[pickup.attachment as AttachmentName];
      return !!att && (schema.attachments & att.bit) === 0;
    }
    if (pickup.kind === "magazine") {
      const count = Array.from(schema.magazines).filter(m => m?.weaponType === pickup.weaponType).length;
      return count < MAX_MAGS_PER_AMMO;
    }
    return true;
  }

  applyPickup(schema: PlayerSchema, pickup: PickupSchema): PickupSchema | null {
    if (pickup.kind === "weapon") {
      const def = pickupWeaponDef(pickup);
      if (!def) return null;

      const loaded = pickup.bulletCount > 0 ? pickup.bulletCount : Math.ceil(def.magCapacity / 2);
      const capacity = Math.max(pickup.capacity || def.magCapacity, effectiveMagCapacity(def, schema.attachments));

      // Already carrying this gun: take its magazine as spare ammo
      if (hasWeapon(schema, def.id)) {
        this.addMagazine(schema, def.ammoType, loaded, capacity);
        return null;
      }

      // Inventory full: swap out the gun in hand (or the first gun if holding the knife)
      let droppedWeapon: PickupSchema | null = null;
      const guns = ownedGunIds(schema);
      if (guns.length >= MAX_GUNS) {
        const active = WEAPONS.find(w => w.id === schema.activeWeaponSlot);
        const dropId = active && !isMelee(active) ? active.id : guns[0];
        const dropDef = WEAPONS.find(w => w.id === dropId)!;
        const isActive = dropId === schema.activeWeaponSlot;
        const drop = makeWeaponPickup(dropDef, schema.x + (Math.random() - 0.5) * 1.5, schema.z + (Math.random() - 0.5) * 1.5, 0);
        drop.bulletCount = isActive ? schema.equippedMag.currentBullets : 0;
        drop.capacity = isActive ? schema.equippedMag.capacity : dropDef.magCapacity;
        if (isActive) {
          // The dropped gun keeps its loaded magazine
          schema.equippedMag.weaponType = "";
          schema.equippedMag.currentBullets = 0;
          schema.equippedMag.capacity = 0;
        }
        removeWeapon(schema, dropId);
        droppedWeapon = drop;
      }

      // The new gun's magazine goes in the pouch, then equip loads the fullest one
      this.addMagazine(schema, def.ammoType, loaded, capacity, true);
      grantWeapon(schema, def.id);
      equipWeapon(schema, def);
      return droppedWeapon;
    } else if (pickup.kind === "magazine") {
      const def = WEAPONS.find(w => w.ammoType === pickup.weaponType);
      if (!def) return null;
      const base = pickup.capacity > 0 ? pickup.capacity : def.magCapacity;
      const capacity = (schema.attachments & ATTACHMENTS.extmag.bit) ? Math.min(255, Math.round(base * 1.5)) : base;
      const bullets = pickup.bulletCount > 0 ? pickup.bulletCount : pickup.quantity;
      this.addMagazine(schema, pickup.weaponType, bullets, capacity);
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
    } else if (pickup.kind === "attachment") {
      const att = ATTACHMENTS[pickup.attachment as AttachmentName];
      if (att) {
        schema.attachments |= att.bit;
        if (pickup.attachment === "extmag") this.applyExtendedMags(schema);
      }
    } else if (pickup.kind === "powerup_sprint") {
      schema.powerupSprintSecs = 30;
    } else if (pickup.kind === "powerup_firerate") {
      schema.powerupFireRateSecs = 30;
    } else if (pickup.kind === "powerup_jump") {
      schema.powerupJumpSecs = 30;
    }
    return null; // no weapon drop for non-weapon pickups
  }

  private addMagazine(schema: PlayerSchema, ammoType: string, bullets: number, capacity: number, force = false) {
    const count = Array.from(schema.magazines).filter(m => m?.weaponType === ammoType).length;
    if (!force && count >= MAX_MAGS_PER_AMMO) return;
    const mag = new MagazineSchema();
    mag.weaponType = ammoType;
    mag.capacity = Math.min(255, capacity);
    mag.currentBullets = Math.min(mag.capacity, bullets);
    schema.magazines.push(mag);
  }

  /** Extended mags upgrade every magazine you already carry. */
  private applyExtendedMags(schema: PlayerSchema) {
    const grow = (m: MagazineSchema) => {
      if (!m || m.capacity <= 1) return;
      m.capacity = Math.min(255, Math.round(m.capacity * 1.5));
    };
    const active = WEAPONS.find(w => w.id === schema.activeWeaponSlot);
    if (!isMelee(active)) grow(schema.equippedMag);
    for (let i = 0; i < schema.magazines.length; i++) {
      const m = schema.magazines.at(i);
      if (m) grow(m);
    }
  }

  /**
   * Ground loot for a fresh match. Most of it is inside buildings; guns come
   * with a spare magazine beside them so a find is always usable.
   */
  spawnLootPickups(rng: Rng = createRng(Date.now())): PickupSchema[] {
    const pickups: PickupSchema[] = [];
    const spots = generateLootSpots(rng);
    const lootGuns = lootableWeapons();

    for (const spot of spots) {
      const roll = rng();
      const high = spot.tier === "high";
      const weaponChance = high ? 0.55 : spot.indoor ? 0.42 : 0.25;
      const { x, z } = spot;
      const first = pickups.length;

      if (roll < weaponChance) {
        const def = rollWeapon(high ? HIGH_TIER_RARITY_WEIGHTS : GROUND_RARITY_WEIGHTS, rng);
        pickups.push(makeWeaponPickup(def, x, z, 0.4 + rng() * 0.6));
        if (def.category !== "explosive" || def.name === "rocketlauncher") {
          pickups.push(makeMagazinePickup(def, x + 0.6, z + 0.3, Math.ceil(def.magCapacity * (0.5 + rng() * 0.5))));
        }
      } else if (roll < weaponChance + 0.22) {
        // Ammo: a loose stack or a spare mag for a random gun
        const def = lootGuns[Math.floor(rng() * lootGuns.length)];
        if (rng() < 0.5) {
          const p = basePickup(x, z);
          p.kind = "loose_bullets";
          p.weaponType = def.ammoType;
          p.quantity = Math.max(3, Math.round(def.magCapacity * (0.6 + rng())));
          pickups.push(p);
        } else {
          pickups.push(makeMagazinePickup(def, x, z, Math.ceil(def.magCapacity * (0.3 + rng() * 0.7))));
        }
      } else if (roll < weaponChance + 0.34) {
        const p = basePickup(x, z);
        p.kind = "healthkit";
        p.quantity = rng() < 0.25 ? 75 : 25;
        pickups.push(p);
      } else if (roll < weaponChance + 0.44) {
        const p = basePickup(x, z);
        p.kind = "armor";
        p.quantity = rng() < 0.3 ? 50 : 25;
        pickups.push(p);
      } else if (roll < weaponChance + 0.52) {
        const name = ATTACHMENT_NAMES[Math.floor(rng() * ATTACHMENT_NAMES.length)];
        pickups.push(makeAttachmentPickup(name, x, z));
      }
      // else: empty spot — not every room has something in it

      // Spots on upper floors, roofs and towers sit on that floor, not the terrain.
      if (spot.y !== undefined) {
        for (let k = first; k < pickups.length; k++) {
          const p = pickups[k];
          p.y = spot.y + (p.y - getTerrainHeight(p.x, p.z));
        }
      }
    }

    return pickups;
  }

  /** High-tier crate dropped inside the next zone during the match. */
  spawnSupplyDrop(x: number, z: number, rng: Rng = Math.random): PickupSchema[] {
    const def = rollWeapon(SUPPLY_DROP_RARITY_WEIGHTS, rng);
    const items: PickupSchema[] = [makeWeaponPickup(def, x, z, 1)];
    items.push(makeMagazinePickup(def, x + 0.7, z, def.magCapacity));
    items.push(makeMagazinePickup(def, x + 0.7, z + 0.5, def.magCapacity));
    const armor = basePickup(x - 0.7, z);
    armor.kind = "armor"; armor.quantity = 100;
    items.push(armor);
    const hk = basePickup(x - 0.7, z + 0.6);
    hk.kind = "healthkit"; hk.quantity = 75;
    items.push(hk);
    const name = ATTACHMENT_NAMES[Math.floor(rng() * ATTACHMENT_NAMES.length)];
    items.push(makeAttachmentPickup(name, x, z - 0.7));
    return items;
  }

  /** Spawn a fresh wave of loose ammo scattered across the map. */
  spawnAmmoWave(rng: Rng = Math.random): PickupSchema[] {
    const pickups: PickupSchema[] = [];
    const guns = lootableWeapons();
    const half = WORLD_SIZE / 2 - 15;
    for (let i = 0; i < 40; i++) {
      const x = (rng() * 2 - 1) * half;
      const z = (rng() * 2 - 1) * half;
      const def = guns[Math.floor(rng() * guns.length)];
      const p = basePickup(x, z);
      p.kind = "loose_bullets";
      p.weaponType = def.ammoType;
      p.quantity = def.magCapacity;
      pickups.push(p);
    }
    return pickups;
  }
}
