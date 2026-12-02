import { Schema, type, ArraySchema } from "@colyseus/schema";
import { MagazineSchema } from "./MagazineSchema";

export class PlayerSchema extends Schema {
  // Position
  @type("float32") x: number = 0;
  @type("float32") y: number = 1.8;
  @type("float32") z: number = 0;

  // Orientation
  @type("float32") rotY: number = 0;
  @type("float32") pitchX: number = 0;

  // State bitmask: bit0=grounded, bit1=crouched, bit2=dead, bit3=reloading, bit4=loadingBullet
  @type("uint8")   flags: number = 0;

  @type("uint8")   health: number = 100;
  @type("uint8")   armor: number = 0;
  @type("boolean") alive: boolean = true;
  @type("uint8")   placement: number = 0;
  @type("uint8")   kills: number = 0;
  @type("uint8")   deaths: number = 0;        // total deaths
  @type("uint16")  damageDealt: number = 0;   // total damage dealt this match
  @type("uint8")   teamId: number = 0;        // 0=none, 1=T (red), 2=CT (blue)
  @type("uint16")  money: number = 800;        // CS-style economy
  @type("uint8")   activeWeaponSlot: number = 0;
  // For kill cam: last killer's session-id hash (low 16 bits for compactness)
  @type("uint16")  killerIdHash: number = 0;

  // Powerup timers (seconds remaining; 0 = inactive)
  @type("float32") powerupSprintSecs: number = 0;
  @type("float32") powerupFireRateSecs: number = 0;
  @type("float32") powerupJumpSecs: number = 0;
  // bit N of weaponsOwnedLo = weapon id N (0-31)
  // bit N of weaponsOwnedHi = weapon id N+32 (32-63)
  @type("uint32") weaponsOwnedLo: number = 0;
  @type("uint32") weaponsOwnedHi: number = 0;

  // Battle royale drop-in: 0 = on foot, 1 = riding the drop ship, 2 = gliding down
  @type("uint8")  dropState: number = 0;
  // Attachment bitmask (see ATTACHMENTS in battleRoyale.ts) — applies to every gun carried
  @type("uint8")  attachments: number = 0;

  // The magazine currently loaded in the active weapon
  @type(MagazineSchema) equippedMag: MagazineSchema = new MagazineSchema();

  // Spare magazines in inventory
  @type([MagazineSchema]) magazines: ArraySchema<MagazineSchema> = new ArraySchema();

  // Loose bullets per ammo type (indexed by WeaponDef.ammoTypeIndex, 20 slots)
  @type(["uint8"]) looseBulletCounts: ArraySchema<number> = new ArraySchema(
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  );
}

/** Returns true if the player owns the weapon with the given id. */
export function hasWeapon(schema: PlayerSchema, id: number): boolean {
  if (id < 32) return (schema.weaponsOwnedLo & (1 << id)) !== 0;
  return (schema.weaponsOwnedHi & (1 << (id - 32))) !== 0;
}

/** Grants the weapon with the given id. */
export function grantWeapon(schema: PlayerSchema, id: number): void {
  if (id < 32) schema.weaponsOwnedLo |= (1 << id);
  else         schema.weaponsOwnedHi |= (1 << (id - 32));
}
