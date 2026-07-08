import { Schema, type } from "@colyseus/schema";

export class PickupSchema extends Schema {
  @type("string")  id: string = "";
  /** "weapon" | "magazine" | "loose_bullets" | "healthkit" | "armor" */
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
}
