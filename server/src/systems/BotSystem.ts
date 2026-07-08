import {
  PlayerSchema, MagazineSchema, WEAPONS, SPAWN_POINTS, grantWeapon, WALK_SPEED, RUN_SPEED,
  hasWeapon,
} from "goon-shared";
import type { InputSnapshot, PickupSchema } from "goon-shared";

const BOT_NAMES = [
  "Viper","Ghost","Reaper","Phantom","Hawk","Cobra","Shadow","Wraith","Specter","Talon",
  "Jackal","Wolf","Raven","Serpent","Lynx","Falcon","Vulture","Panther","Jaguar","Eagle",
  "Bison","Rhino","Gecko","Mamba","Puma","Dingo","Krait","Moray","Strix","Fenix",
];

interface BotPersonality {
  aggression:  number; // 0–1: how close they get before engaging
  accuracy:    number; // 0–1: inaccuracy multiplier (1 = perfect, 0 = terrible)
  reactionMs:  number; // ms before they notice a nearby enemy
  speed:       number; // movement speed multiplier
}

interface BotAI {
  id: string;
  name: string;
  personality: BotPersonality;
  targetX: number;
  targetZ: number;
  wanderTimer: number;
  movePhase: number;
  reactionTimer: number;
  yaw: number;
  shootCooldown: number;
}

function makeBotPersonality(seed: number): BotPersonality {
  const tier = seed % 3; // 0=aggressive, 1=balanced, 2=passive/sniper
  return {
    aggression:  tier === 0 ? 6 + (seed % 4) : tier === 1 ? 10 + (seed % 5) : 18 + (seed % 8),
    // accuracy = spread cone in radians; larger = worse aim
    accuracy:    tier === 0 ? 1.2 : tier === 1 ? 0.9 : 0.6,
    reactionMs:  tier === 0 ? 600 + (seed % 400) : tier === 1 ? 900 + (seed % 500) : 1400 + (seed % 600),
    speed:       tier === 0 ? 1.1 : tier === 1 ? 1.0 : 0.85,
  };
}

export class BotSystem {
  private bots = new Map<string, BotAI>();
  private nextBotId = 0;

  createBot(addToState: (id: string, schema: PlayerSchema) => void): string {
    const idx = this.bots.size;
    const spawnIdx = (idx * 3 + 7) % SPAWN_POINTS.length;
    const spawn = SPAWN_POINTS[spawnIdx];

    const schema = new PlayerSchema();
    schema.x = spawn.x + ((idx % 5) - 2) * 4; // spread within spawn point
    schema.z = spawn.z + (Math.floor(idx / 5) % 5 - 2) * 4;
    schema.y = 2.0;
    schema.health = 100;
    schema.alive = true;
    schema.weaponsOwnedLo = 0;
    schema.weaponsOwnedHi = 0;

    // Give each bot a random weapon from a pool of common ones
    const weaponPool = ["ak47", "m4a1", "glock17", "mp5", "rem870", "awp"];
    const botWeaponName = weaponPool[idx % weaponPool.length];
    const wDef = WEAPONS.find(w => w.name === botWeaponName) ?? WEAPONS.find(w => w.name === "glock17")!;
    grantWeapon(schema, wDef.id);
    schema.activeWeaponSlot = wDef.id;
    schema.equippedMag.weaponType     = wDef.ammoType;
    schema.equippedMag.capacity       = wDef.magCapacity;
    schema.equippedMag.currentBullets = wDef.magCapacity;

    // Also give knife
    const knife = WEAPONS.find(w => w.name === "knife");
    if (knife) grantWeapon(schema, knife.id);

    const id = `bot_${this.nextBotId++}`;
    const personality = makeBotPersonality(idx);

    this.bots.set(id, {
      id, name: BOT_NAMES[idx % BOT_NAMES.length],
      personality,
      targetX: schema.x, targetZ: schema.z,
      wanderTimer: (idx % 3) * 0.8, // stagger initial wander timers
      movePhase: idx * 7,
      reactionTimer: personality.reactionMs / 1000,
      yaw: (idx / BOT_NAMES.length) * Math.PI * 2,
      shootCooldown: 0,
    });

    addToState(id, schema);
    return id;
  }

  removeAll(removeFromState: (id: string) => void) {
    for (const [id] of this.bots) removeFromState(id);
    this.bots.clear();
  }

  generateInputs(
    dt: number,
    players: Map<string, { schema: PlayerSchema }>,
    pickups?: PickupSchema[],
  ): Map<string, InputSnapshot> {
    const inputs = new Map<string, InputSnapshot>();

    for (const [id, ai] of this.bots) {
      const entry = players.get(id);
      if (!entry || !entry.schema.alive) continue;
      const schema = entry.schema;

      // Each bot independently finds its nearest enemy
      let nearestDist = Infinity;
      let nearestSchema: PlayerSchema | null = null;
      for (const [pid, { schema: ps }] of players) {
        if (pid === id || !ps.alive) continue;
        // Bots fight everyone including other bots
        const dx = ps.x - schema.x, dz = ps.z - schema.z;
        const d = Math.sqrt(dx * dx + dz * dz);
        if (d < nearestDist) { nearestDist = d; nearestSchema = ps; }
      }

      ai.reactionTimer = Math.max(0, ai.reactionTimer - dt);
      ai.shootCooldown = Math.max(0, ai.shootCooldown - dt);

      // ── Pickup logic: seek weapon pickups when unarmed or very low ammo ──
      let interactNow = false;
      const wantPickup = !nearestSchema                             // idle — look for loot
                      || schema.equippedMag.currentBullets === 0;  // out of ammo
      if (wantPickup && pickups) {
        let nearestPickupDist = Infinity;
        let nearestPickup: PickupSchema | null = null;
        for (const p of pickups) {
          if (p.collected || p.kind !== "weapon") continue;
          const pdx = p.x - schema.x, pdz = p.z - schema.z;
          const pd = Math.sqrt(pdx * pdx + pdz * pdz);
          if (pd < nearestPickupDist) { nearestPickupDist = pd; nearestPickup = p; }
        }
        if (nearestPickup) {
          if (nearestPickupDist < 2.5) {
            interactNow = true; // in range — press E
          } else if (nearestPickupDist < 40) {
            // Move toward pickup
            ai.targetX = nearestPickup.x;
            ai.targetZ = nearestPickup.z;
          }
        }
      }

      // ── Movement decision ────────────────────────────────────────────────
      const engageRange = ai.personality.aggression;
      if (nearestSchema && nearestDist < 55) {
        const chaseAngle = Math.atan2(
          nearestSchema.z - schema.z, nearestSchema.x - schema.x,
        );
        if (nearestDist > engageRange + 3) {
          // Chase toward engagement range
          ai.targetX = nearestSchema.x - Math.cos(chaseAngle) * engageRange;
          ai.targetZ = nearestSchema.z - Math.sin(chaseAngle) * engageRange;
        } else if (nearestDist < engageRange - 2) {
          // Too close — back away
          ai.targetX = schema.x - Math.cos(chaseAngle) * 5;
          ai.targetZ = schema.z - Math.sin(chaseAngle) * 5;
        } else {
          // Strafe sideways
          const strafeAngle = chaseAngle + Math.PI / 2 + (ai.movePhase % 2 === 0 ? 0 : Math.PI);
          ai.targetX += Math.cos(strafeAngle) * 3 * dt;
          ai.targetZ += Math.sin(strafeAngle) * 3 * dt;
        }
      } else {
        // Wander independently
        ai.wanderTimer -= dt;
        if (ai.wanderTimer <= 0) {
          ai.wanderTimer = 2.0 + ((ai.movePhase * 137) % 30) / 10;
          const angle = ai.movePhase * 2.399963; // golden angle
          const r = 15 + ((ai.movePhase * 7) % 40);
          ai.targetX = spawn_centre(id) + Math.cos(angle) * r;
          ai.targetZ = spawn_centre_z(id) + Math.sin(angle) * r;
          ai.targetX = Math.max(-170, Math.min(170, ai.targetX));
          ai.targetZ = Math.max(-170, Math.min(170, ai.targetZ));
          ai.movePhase++;
        }
      }

      // ── Compute movement direction as yaw + forward ──────────────────────
      const tdx = ai.targetX - schema.x;
      const tdz = ai.targetZ - schema.z;
      const tDist = Math.sqrt(tdx * tdx + tdz * tdz);
      // Use fractional moveZ to cap bot speed at ~60% of walk speed
      let moveZ = 0;
      if (tDist > 0.8) {
        ai.yaw = Math.atan2(tdx, tdz);
        moveZ = ai.personality.speed * 0.35; // walk pace ~3.5m/s; never sprints
      }

      // ── Fire decision ─────────────────────────────────────────────────────
      let fire = false;
      const def = WEAPONS.find(w => w.id === schema.activeWeaponSlot);
      if (nearestSchema && nearestDist < 40 && ai.reactionTimer <= 0
          && ai.shootCooldown <= 0 && schema.equippedMag.currentBullets > 0) {
        const aimDx = nearestSchema.x - schema.x;
        const aimDz = nearestSchema.z - schema.z;
        ai.yaw = Math.atan2(aimDx, aimDz)
               + (((ai.movePhase * 31 + Date.now()) % 100) / 100 - 0.5)
               * ai.personality.accuracy;
        fire = true;
        if (def) ai.shootCooldown = 1 / def.fireRateHz * 0.5;
      }

      // Reload if empty
      const needsReload = schema.equippedMag.currentBullets === 0;

      inputs.set(id, {
        seq: 0, tick: 0, dt,
        moveX: 0, moveZ,
        yaw: ai.yaw, pitch: fire ? -0.02 : 0,
        jump: false, sprint: false, crouch: false,
        fire, altFire: false,
        reload: needsReload, loadBullet: false,
        useItem: false, interact: interactNow,
        switchWeapon: -1, switchWeaponDelta: 0,
      });
    }

    return inputs;
  }

  get count() { return this.bots.size; }
}

// Helpers — bots wander around their spawn zone
function spawn_centre(id: string): number {
  const n = parseInt(id.replace("bot_", ""), 10) || 0;
  return SPAWN_POINTS[(n * 3 + 7) % SPAWN_POINTS.length].x;
}
function spawn_centre_z(id: string): number {
  const n = parseInt(id.replace("bot_", ""), 10) || 0;
  return SPAWN_POINTS[(n * 3 + 7) % SPAWN_POINTS.length].z;
}
