import { Schema, type } from "@colyseus/schema";

export class PickupSchema extends Schema {
  @type("string")  id: string = "";
  /** "weapon" | "magazine" | "loose_bullets" | "healthkit" | "armor" | "attachment" | powerup_* */
  @type("string")  kind: string = "";
  @type("string")  weaponType: string = "";  // ammoType for weapon/ammo pickups
  @type("uint8")   quantity: number = 0;
  @type("float32") x: number = 0;
  @type("float32") y: number = 0;
  @type("float32") z: number = 0;
  @type("boolean") collected: boolean = false;
  // Magazine state (for weapon/magazine kinds)
  @type("uint8")   bulletCount: number = 0;
  @type("uint8")   capacity: number = 0;
  // Exact weapon for kind="weapon" (255 = unknown; fall back to first weapon using weaponType ammo)
  @type("uint8")   weaponId: number = 255;
  // Loot tier: "common" | "uncommon" | "rare" | "epic" | "legendary" ("" for non-weapons)
  @type("string")  rarity: string = "";
  // For kind="attachment": attachment name (grip | barrel | scope | extmag)
  @type("string")  attachment: string = "";
}
