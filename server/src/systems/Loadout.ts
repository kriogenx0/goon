/**
 * Loadout helpers — carrying several guns, swapping between them, and
 * keeping each gun's ammo in the right magazine.
 */
import {
  PlayerSchema, MagazineSchema, WEAPONS, WeaponDef,
  hasWeapon, grantWeapon, effectiveMagCapacity,
} from "goon-shared";

/** Guns you can carry at once, not counting the knife. */
export const MAX_GUNS = 3;

export function isMelee(def: WeaponDef | undefined): boolean {
  return !!def && (def.category as string) === "melee";
}

export function ownedGunIds(schema: PlayerSchema): number[] {
  return WEAPONS.filter(w => !isMelee(w) && hasWeapon(schema, w.id)).map(w => w.id);
}

export function removeWeapon(schema: PlayerSchema, id: number) {
  if (id < 32) schema.weaponsOwnedLo &= ~(1 << id);
  else schema.weaponsOwnedHi &= ~(1 << (id - 32));
}

function copyMag(src: { weaponType: string; currentBullets: number; capacity: number }): MagazineSchema {
  const m = new MagazineSchema();
  m.weaponType = src.weaponType;
  m.currentBullets = src.currentBullets;
  m.capacity = src.capacity;
  return m;
}

/**
 * Make `def` the active weapon. The current gun's loaded magazine goes back
 * into the pouch and the fullest matching magazine is loaded into the new gun,
 * so switching never fires one gun's rounds from another.
 */
export function equipWeapon(schema: PlayerSchema, def: WeaponDef) {
  const current = WEAPONS.find(w => w.id === schema.activeWeaponSlot);
  if (current && current.id === def.id && schema.equippedMag.weaponType === def.ammoType) return;

  // Stash the current magazine
  if (current && !isMelee(current) && schema.equippedMag.weaponType !== "" && schema.equippedMag.capacity > 0) {
    schema.magazines.push(copyMag(schema.equippedMag));
  }

  schema.activeWeaponSlot = def.id;
  schema.flags &= ~0x18; // clear reloading + loading-bullet bits

  if (isMelee(def)) {
    schema.equippedMag.weaponType = def.ammoType;
    schema.equippedMag.capacity = 1;
    schema.equippedMag.currentBullets = 1;
    return;
  }

  // Load the fullest magazine for this ammo type
  let bestIdx = -1;
  let bestCount = -1;
  for (let i = 0; i < schema.magazines.length; i++) {
    const m = schema.magazines.at(i);
    if (m && m.weaponType === def.ammoType && m.currentBullets > bestCount) {
      bestIdx = i;
      bestCount = m.currentBullets;
    }
  }
  if (bestIdx >= 0) {
    const m = schema.magazines.at(bestIdx)!;
    schema.equippedMag.weaponType = m.weaponType;
    schema.equippedMag.capacity = m.capacity;
    schema.equippedMag.currentBullets = m.currentBullets;
    schema.magazines.splice(bestIdx, 1);
  } else {
    schema.equippedMag.weaponType = def.ammoType;
    schema.equippedMag.capacity = effectiveMagCapacity(def, schema.attachments);
    schema.equippedMag.currentBullets = 0;
  }
}

/** Reset to the battle royale starting kit: knife only, full health, no gear. */
export function resetToStartingKit(schema: PlayerSchema) {
  const knife = WEAPONS.find(w => w.name === "knife")!;
  schema.weaponsOwnedLo = 0;
  schema.weaponsOwnedHi = 0;
  grantWeapon(schema, knife.id);
  schema.activeWeaponSlot = knife.id;
  schema.equippedMag.weaponType = knife.ammoType;
  schema.equippedMag.capacity = 1;
  schema.equippedMag.currentBullets = 1;
  schema.magazines.splice(0, schema.magazines.length);
  for (let i = 0; i < schema.looseBulletCounts.length; i++) schema.looseBulletCounts[i] = 0;
  schema.health = 100;
  schema.armor = 0;
  schema.attachments = 0;
  schema.kills = 0;
  schema.damageDealt = 0;
  schema.placement = 0;
  schema.alive = true;
  schema.flags = 0;
  schema.powerupSprintSecs = 0;
  schema.powerupFireRateSecs = 0;
  schema.powerupJumpSecs = 0;
}
