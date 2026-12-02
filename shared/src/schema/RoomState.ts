import { Schema, MapSchema, ArraySchema, type } from "@colyseus/schema";
import { PlayerSchema } from "./PlayerSchema";
import { PickupSchema } from "./PickupSchema";

export class RoomState extends Schema {
  @type({ map: PlayerSchema }) players = new MapSchema<PlayerSchema>();
  @type([PickupSchema])        pickups = new ArraySchema<PickupSchema>();
  @type("uint32")              tick: number = 0;

  // 0=waiting, 1=warmup, 2=live, 3=zone_shrinking, 4=match_over
  @type("uint8")               phase: number = 0;

  // Battle Royale safe zone
  @type("float32") zoneCenterX: number = 0;
  @type("float32") zoneCenterZ: number = 0;
  @type("float32") zoneRadius: number = 200;
  @type("float32") zoneTargetRadius: number = 200;
  @type("float32") zoneShrinkSpeed: number = 0;
  @type("float32") zoneDamagePerSec: number = 0;
  // Where the zone is heading next (shown on the minimap as a white ring)
  @type("float32") zoneNextX: number = 0;
  @type("float32") zoneNextZ: number = 0;
  @type("float32") zoneNextRadius: number = 200;
  @type("uint8")   zonePhaseIndex: number = 0;

  // Drop ship flight path (battle royale drop-in)
  @type("boolean") dropActive: boolean = false;
  @type("float32") flightStartX: number = 0;
  @type("float32") flightStartZ: number = 0;
  @type("float32") flightEndX: number = 0;
  @type("float32") flightEndZ: number = 0;
  @type("float32") flightProgress: number = 0; // 0..1 along the path

  @type("uint8")   aliveCount: number = 0;
  @type("uint8")   totalPlayers: number = 0;
  @type("uint32")  matchTimeRemaining: number = 0;
  @type("string")  gameMode: string = "br";
  @type("uint8")   teamRedScore: number = 0;
  @type("uint8")   teamBlueScore: number = 0;
  @type("uint8")   tdmKillTarget: number = 30;

  // ── Round system (gameMode = "round") ─────────────────────────────────────
  // roundPhase: 0=off, 1=buy_time, 2=round_live, 3=round_over, 4=match_over
  @type("uint8")  roundPhase: number = 0;
  @type("uint8")  roundNumber: number = 0;
  @type("uint8")  maxRounds: number = 15;         // MR15 — first to 8 wins
  @type("uint32") roundTimeRemaining: number = 0;  // seconds
  @type("uint32") buyTimeRemaining: number = 0;
  @type("uint8")  tScoreRounds: number = 0;        // T team wins
  @type("uint8")  ctScoreRounds: number = 0;       // CT team wins
  @type("string") roundWinner: string = "";        // "T" | "CT" | ""
  @type("string") roundEndReason: string = "";     // "All CTs eliminated" etc.
  @type("uint16") playerMoney: number = 800;       // starting $ (shown in buy menu)
}
