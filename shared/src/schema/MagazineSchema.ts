import { Schema, type } from "@colyseus/schema";

export class MagazineSchema extends Schema {
  @type("string")  weaponType: string = "";
  @type("uint8")   currentBullets: number = 0;
  @type("uint8")   capacity: number = 0;
}
