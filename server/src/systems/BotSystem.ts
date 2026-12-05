import {
  PlayerSchema, MagazineSchema, WEAPONS, SPAWN_POINTS, grantWeapon, WALK_SPEED, RUN_SPEED,
  hasWeapon, BUILDINGS, COVER_PROPS, STRUCTURE_BOXES, getTerrainHeight,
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
  // Stuck detection: if a bot barely moves while trying to, it sidesteps randomly
  stuckCheckX: number;
  stuckCheckZ: number;
  stuckTimer: number;
  unstickTimer: number;
  unstickYaw: number;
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
      stuckCheckX: schema.x, stuckCheckZ: schema.z, stuckTimer: 0, unstickTimer: 0, unstickYaw: 0,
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
    zone?: { x: number; z: number; radius: number },
  ): Map<string, InputSnapshot> {
    const inputs = new Map<string, InputSnapshot>();

    for (const [id, ai] of this.bots) {
      const entry = players.get(id);
      if (!entry || !entry.schema.alive) continue;
      const schema = entry.schema;
      if (schema.dropState !== 0) continue; // DropSystem flies bots in the ship / glide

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
      let seekingLoot = false;
      const activeDef = WEAPONS.find(w => w.id === schema.activeWeaponSlot);
      const unarmed = !activeDef || (activeDef.category as string) === "melee";
      const wantPickup = !nearestSchema                             // idle — look for loot
                      || unarmed                                    // only a knife — find a gun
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
            seekingLoot = unarmed;
          } else if (nearestPickupDist < (unarmed ? 90 : 40)) {
            ai.targetX = nearestPickup.x;
            ai.targetZ = nearestPickup.z;
            seekingLoot = unarmed;
          }
        }
      }

      // ── Movement decision ────────────────────────────────────────────────
      const engageRange = ai.personality.aggression;
      // Unarmed bots go for a gun first and only knife-fight at point-blank range
      if (unarmed && nearestSchema && nearestDist <= 4) {
        ai.targetX = nearestSchema.x;
        ai.targetZ = nearestSchema.z;
      } else if (nearestSchema && nearestDist < 55 && !seekingLoot) {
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

      // ── Battle royale: get inside the next safe zone ──────────────────────
      let zoneRun = false;
      if (zone && zone.radius > 0) {
        const zdx = schema.x - zone.x, zdz = schema.z - zone.z;
        const zd = Math.sqrt(zdx * zdx + zdz * zdz);
        const tdx0 = ai.targetX - zone.x, tdz0 = ai.targetZ - zone.z;
        const targetOutside = Math.sqrt(tdx0 * tdx0 + tdz0 * tdz0) > zone.radius * 0.85;
        if (zd > zone.radius * 0.85 || targetOutside) {
          // Head toward a point inside the circle unless an enemy is right on top of us
          if (!nearestSchema || nearestDist > 12) {
            const k = zd > 0 ? (zone.radius * 0.5) / zd : 0;
            ai.targetX = zone.x + zdx * k;
            ai.targetZ = zone.z + zdz * k;
            zoneRun = zd > zone.radius;
          }
        }
      }

      // ── Compute movement direction as yaw + forward ──────────────────────
      // Route through doorways and around houses instead of walking into walls
      const wp = navWaypoint(schema.x, schema.z, ai.targetX, ai.targetZ);
      const tdx = wp.x - schema.x;
      const tdz = wp.z - schema.z;
      const tDist = Math.sqrt(tdx * tdx + tdz * tdz);
      const finalDist = Math.hypot(ai.targetX - schema.x, ai.targetZ - schema.z);
      // Use fractional moveZ to cap bot speed at ~60% of walk speed
      let moveZ = 0;
      if (tDist > 0.3 && finalDist > 0.8) {
        ai.yaw = Math.atan2(tdx, tdz);
        moveZ = zoneRun ? 1 : seekingLoot ? 0.8 : ai.personality.speed * 0.35; // walk pace; hurry to loot / the zone
      }

      // Stuck? sidestep in a random direction for a moment
      ai.stuckTimer += dt;
      if (ai.stuckTimer >= 1.5) {
        const moved = Math.hypot(schema.x - ai.stuckCheckX, schema.z - ai.stuckCheckZ);
        if (moveZ > 0 && moved < 0.4 && ai.unstickTimer <= 0) {
          ai.unstickTimer = 1.0;
          ai.unstickYaw = ai.yaw + Math.PI / 2 + Math.random() * Math.PI;
        }
        ai.stuckTimer = 0;
        ai.stuckCheckX = schema.x;
        ai.stuckCheckZ = schema.z;
      }
      if (ai.unstickTimer > 0) {
        ai.unstickTimer -= dt;
        ai.yaw = ai.unstickYaw;
        moveZ = 1;
      }

      // ── Fire decision ─────────────────────────────────────────────────────
      let fire = false;
      const def = WEAPONS.find(w => w.id === schema.activeWeaponSlot);
      const maxEngage = unarmed ? 2 : 40;
      if (nearestSchema && nearestDist < maxEngage && ai.reactionTimer <= 0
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
        jump: false, sprint: zoneRun, crouch: false,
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

type Box = { x: number; z: number; w: number; d: number };

/**
 * Houses, street cover (cars, roadblocks) and the walls and big cover of the
 * points of interest: anything standing on the ground and taller than a step.
 */
const OBSTACLES: Box[] = [
  ...BUILDINGS, ...COVER_PROPS,
  ...STRUCTURE_BOXES.filter(s => s.h > 0.8 && s.y - s.h / 2 < getTerrainHeight(s.x, s.z) + 0.5),
];

function buildingAt(x: number, z: number): typeof BUILDINGS[number] | null {
  for (const b of BUILDINGS) {
    if (Math.abs(x - b.x) < b.w / 2 && Math.abs(z - b.z) < b.d / 2) return b;
  }
  return null;
}

/** Does segment a→b cross box b (expanded by pad)? 2D slab test. */
function segmentHitsBox(ax: number, az: number, bx: number, bz: number, box: Box, pad: number): boolean {
  const minX = box.x - box.w / 2 - pad, maxX = box.x + box.w / 2 + pad;
  const minZ = box.z - box.d / 2 - pad, maxZ = box.z + box.d / 2 + pad;
  let t0 = 0, t1 = 1;
  const dx = bx - ax, dz = bz - az;
  for (const [p, d, lo, hi] of [[ax, dx, minX, maxX], [az, dz, minZ, maxZ]] as const) {
    if (Math.abs(d) < 1e-9) {
      if (p < lo || p > hi) return false;
    } else {
      let ta = (lo - p) / d, tb = (hi - p) / d;
      if (ta > tb) [ta, tb] = [tb, ta];
      t0 = Math.max(t0, ta);
      t1 = Math.min(t1, tb);
      if (t0 > t1) return false;
    }
  }
  return true;
}

/**
 * Next point to walk to on the way to (tx, tz). Houses only open on their
 * east wall (see ArenaMap), so bots leave and enter through that doorway and
 * walk around a house's corner rather than into its wall.
 */
function navWaypoint(fx: number, fz: number, tx: number, tz: number): { x: number; z: number } {
  const from = buildingAt(fx, fz);
  const to = buildingAt(tx, tz);

  if (from && from !== to) {
    const innerX = from.x + from.w / 2 - 0.9;
    if (Math.hypot(fx - innerX, fz - from.z) > 0.5) return { x: innerX, z: from.z };
    return { x: from.x + from.w / 2 + 1.5, z: from.z };
  }
  if (to && from !== to) {
    const outerX = to.x + to.w / 2 + 1.5;
    if (Math.hypot(fx - outerX, fz - to.z) <= 0.8) return { x: to.x + to.w / 2 - 0.9, z: to.z };
    tx = outerX; tz = to.z;
  }
  if (from) return { x: tx, z: tz };

  // Walk around the first house or piece of cover in the way
  for (const b of OBSTACLES) {
    if (!segmentHitsBox(fx, fz, tx, tz, b, 0.6)) continue;
    let best: { x: number; z: number } | null = null;
    let bestCost = Infinity;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const cx = b.x + sx * (b.w / 2 + 1.4), cz = b.z + sz * (b.d / 2 + 1.4);
      if (segmentHitsBox(fx, fz, cx, cz, b, 0.5)) continue;
      const cost = Math.hypot(cx - fx, cz - fz) + Math.hypot(tx - cx, tz - cz);
      if (cost < bestCost) { bestCost = cost; best = { x: cx, z: cz }; }
    }
    if (best) return best;
  }
  return { x: tx, z: tz };
}
