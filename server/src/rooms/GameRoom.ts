import { Room, Client } from "colyseus";
import {
  RoomState, PlayerSchema, MagazineSchema,
  SPAWN_POINTS, TICK_RATE, ZONE_PHASES,
  WARMUP_DURATION_MS, MIN_PLAYERS_TO_START,
  WEAPONS, grantWeapon, WORLD_SIZE,
} from "goon-shared";
import { InputSnapshot } from "goon-shared";
import { PhysicsWorld } from "../world/PhysicsWorld";
import { buildArenaColliders } from "../world/ArenaMap";
import { MovementSystem } from "../systems/MovementSystem";
import { WeaponSystem } from "../systems/WeaponSystem";
import { PickupSystem } from "../systems/PickupSystem";
import { DamageSystem } from "../systems/DamageSystem";
import { ProjectileSystem } from "../systems/ProjectileSystem";
import { BotSystem } from "../systems/BotSystem";
import { RoundSystem, weaponPrice } from "../systems/RoundSystem";

const BOT_COUNT = 9; // fill up to 10 total players (9 bots + 1 human)

interface PlayerEntry {
  schema: PlayerSchema;
  lastInput: InputSnapshot | null;
  rtt: number;          // ms, updated via ping
  spawnIndex: number;
}

export class GameRoom extends Room<RoomState> {
  private physics!: PhysicsWorld;
  private movementSystem!: MovementSystem;
  private weaponSystem!: WeaponSystem;
  private pickupSystem!: PickupSystem;
  private damageSystem!: DamageSystem;
  private projectileSystem!: ProjectileSystem;
  private botSystem!: BotSystem;
  private roundSystem: RoundSystem | null = null;
  private isRange = false;
  private humanCount = 0;
  private botsSpawned = false;

  private playerEntries = new Map<string, PlayerEntry>();
  private inputQueues = new Map<string, InputSnapshot[]>();
  private respawnTimers = new Map<string, number>(); // sessionId → ms until respawn (TDM)

  // BR zone state
  private zonePhaseIndex = 0;
  private zonePhaseMs = 0;
  private warmupMs = 0;
  private ammoRespawnMs = 0; // counts up to 180_000 (3 minutes) then spawns ammo wave
  private matchStarted = false;
  private matchOver = false;
  private aliveCount = 0;
  private totalPlayers = 0;

  async onCreate(options?: { mode?: string }) {
    this.maxClients = 20;
    this.setState(new RoomState());
    const mode = options?.mode ?? "br";
    this.state.gameMode = mode;
    console.log(`[GameRoom] Created — mode=${mode} roomId=${this.roomId}`);
    // TDM and DM: instant live (no warmup/zone)
    if (mode === "tdm" || mode === "dm") {
      this.state.phase = 2;
      this.matchStarted = true;
      this.state.zoneRadius = 0;
      this.state.zoneTargetRadius = 0;
      this.state.zoneDamagePerSec = 0;
      this.state.matchTimeRemaining = 300; // 5 minutes for both DM and TDM
    }
    if (mode === "round") {
      this.roundSystem = new RoundSystem(this.state);
      this.state.phase = 1; // keep in warmup until first player joins
    }
    if (mode === "range") {
      this.isRange = true;
      this.state.phase = 2;
      this.matchStarted = true;
      this.state.zoneRadius = 0;
      this.state.zoneTargetRadius = 0;
      this.state.zoneDamagePerSec = 0;
    }

    this.physics = await PhysicsWorld.create();
    buildArenaColliders(this.physics);

    this.movementSystem = new MovementSystem(this.physics);
    this.weaponSystem   = new WeaponSystem();
    this.pickupSystem   = new PickupSystem();
    this.damageSystem   = new DamageSystem(this.physics);
    this.projectileSystem = new ProjectileSystem();
    this.botSystem = new BotSystem();

    // Spawn world loot
    const loots = this.pickupSystem.spawnLootPickups();
    for (const p of loots) {
      this.state.pickups.push(p);
    }

    // Message handlers
    this.onMessage("input", (client, data: InputSnapshot) => {
      const q = this.inputQueues.get(client.sessionId);
      if (q) q.push(data);
    });

    // Buy menu — client sends { weaponName: string }
    this.onMessage("buy", (client, data: { weaponName: string }) => {
      if (!this.roundSystem) return;
      const bought = this.roundSystem.buyWeapon(client.sessionId, data.weaponName, this.playerEntries);
      client.send("buy_result", { success: bought, weaponName: data.weaponName });
    });

    this.onMessage("fire_projectile", (client, data: { weaponId: number; yaw: number; pitch: number }) => {
      const entry = this.playerEntries.get(client.sessionId);
      if (!entry || !entry.schema.alive) return;
      this.projectileSystem.spawn(
        client.sessionId, data.weaponId,
        entry.schema.x, entry.schema.y + 1.5, entry.schema.z,
        data.yaw, data.pitch,
      );
    });

    this.onMessage("ping", (client, timestamp: number) => {
      client.send("pong", { timestamp, serverTime: Date.now() });
    });

    this.setSimulationInterval(this.tick.bind(this), 1000 / TICK_RATE);
  }

  onJoin(client: Client) {
    const spawnIndex = this.playerEntries.size % SPAWN_POINTS.length;
    // Range mode: always spawn at the shooting line (x=0, z=2)
    const spawn = this.isRange
      ? { x: 0, z: 2 }
      : SPAWN_POINTS[spawnIndex];

    const schema = new PlayerSchema();
    schema.x = spawn.x;
    schema.y = 1.8;
    schema.z = spawn.z;
    schema.alive = true;
    schema.health = 100;
    schema.weaponsOwnedLo = 0;
    schema.weaponsOwnedHi = 0;
    const knife = WEAPONS.find(w => w.name === "knife")!;
    grantWeapon(schema, knife.id);
    schema.activeWeaponSlot = knife.id;
    schema.equippedMag.weaponType = knife.ammoType;
    schema.equippedMag.capacity = 1;
    schema.equippedMag.currentBullets = 1;

    if (this.state.gameMode === "range") {
      const rangeWeapons = ["ak47", "m4a1", "glock17", "rem870", "awp"];
      for (const wn of rangeWeapons) {
        const wd = WEAPONS.find(w => w.name === wn);
        if (!wd) continue;
        grantWeapon(schema, wd.id);
        // Give 6 spare mags
        for (let m = 0; m < 6; m++) {
          const mag = new MagazineSchema();
          mag.weaponType = wd.ammoType;
          mag.capacity = wd.magCapacity;
          mag.currentBullets = wd.magCapacity;
          schema.magazines.push(mag);
        }
      }
      // Loose bullets for all ammo types
      for (let i = 0; i < 10; i++) schema.looseBulletCounts[i] = 255;
      // Equip ak47
      const ak = WEAPONS.find(w => w.name === "ak47")!;
      schema.activeWeaponSlot = ak.id;
      schema.equippedMag.weaponType = ak.ammoType;
      schema.equippedMag.capacity = ak.magCapacity;
      schema.equippedMag.currentBullets = ak.magCapacity;
    }

    this.state.players.set(client.sessionId, schema);
    console.log(`[GameRoom] Player joined — id=${client.sessionId.slice(0,8)} total=${this.totalPlayers+1} mode=${this.state.gameMode}`);
    this.playerEntries.set(client.sessionId, {
      schema, lastInput: null, rtt: 100, spawnIndex,
    });
    this.inputQueues.set(client.sessionId, []);
    this.physics.addPlayerBody(client.sessionId, spawn.x, spawn.z);

    this.totalPlayers++;
    this.aliveCount++;
    this.state.aliveCount = this.aliveCount;
    this.humanCount++;

    // Spawn bots if this is the first human joining and none exist yet
    if (!this.botsSpawned && !this.isRange) {
      this.botsSpawned = true;
      for (let i = 0; i < BOT_COUNT; i++) {
        const botId = this.botSystem.createBot(
          (id, botSchema) => {
            this.state.players.set(id, botSchema);
            this.playerEntries.set(id, { schema: botSchema, lastInput: null, rtt: 0, spawnIndex: i });
            // Give bots real Rapier bodies — same as human players
            const botSpawn = SPAWN_POINTS[(i + 3) % SPAWN_POINTS.length];
            this.physics.addPlayerBody(id, botSpawn.x, botSpawn.z);
            this.aliveCount++;
            this.state.aliveCount = this.aliveCount;
          },
        );
      }
    }

    // Start warmup/round once MIN_PLAYERS_TO_START are connected
    if (!this.matchStarted && this.totalPlayers >= MIN_PLAYERS_TO_START) {
      if (this.roundSystem) {
        this.matchStarted = true;
        this.roundSystem.startMatch(this.playerEntries);
      } else {
        this.state.phase = 1; // warmup
      }
    }
  }

  onLeave(client: Client) {
    const entry = this.playerEntries.get(client.sessionId);
    if (entry?.schema.alive) {
      entry.schema.alive = false;
      this.aliveCount = Math.max(0, this.aliveCount - 1);
    }
    this.state.players.delete(client.sessionId);
    this.playerEntries.delete(client.sessionId);
    this.inputQueues.delete(client.sessionId);
    this.weaponSystem.removePlayer(client.sessionId);
    this.physics.removePlayerBody(client.sessionId);
    this.totalPlayers--;
    this.state.aliveCount = this.aliveCount;
  }

  private tick(dt: number) {
    if (dt > 0.2) dt = 0.2; // clamp runaway delta
    const now = Date.now();
    this.state.tick++;

    // ── Periodic server log (every 5s) ─────────────────────────────────────
    if (this.state.tick % (TICK_RATE * 5) === 0) {
      const humans = Array.from(this.playerEntries.keys()).filter(id => !id.startsWith("bot_")).length;
      const bots   = Array.from(this.playerEntries.keys()).filter(id =>  id.startsWith("bot_")).length;
      console.log(`[GameRoom] tick=${this.state.tick} mode=${this.state.gameMode} humans=${humans} bots=${bots} alive=${this.aliveCount} phase=${this.state.phase}`);
    }
    // BR phase/zone management — only for BR modes
    if (this.state.gameMode === "game" || this.state.gameMode === "br_squads") {
      this.updateBRPhase(dt); // dt is already in ms
    }

    // ── Fall-off-edge detection — teleport to random spawn ──────────────────
    const EDGE = WORLD_SIZE / 2 - 2; // within 2m of cliff = fell off
    for (const [, entry] of this.playerEntries) {
      if (!entry.schema.alive) continue;
      if (Math.abs(entry.schema.x) > EDGE || Math.abs(entry.schema.z) > EDGE ||
          entry.schema.y < -5) { // also catch falling below ground
        const spawn = SPAWN_POINTS[Math.floor(Math.random() * SPAWN_POINTS.length)];
        entry.schema.x = spawn.x;
        entry.schema.z = spawn.z;
        entry.schema.y = 2;
        this.physics.getCurrentPos(this.getSessionId(entry))
          && this.physics.teleportPlayer(this.getSessionId(entry), spawn.x, 2, spawn.z);
      }
    }

    // ── Round system tick ───────────────────────────────────────────────────
    if (this.roundSystem) {
      this.roundSystem.tick(dt, this.playerEntries, (event, data) => {
        this.broadcast(event, data);
      });
    }

    // ── DM/TDM: respawn timers ───────────────────────────────────────────────
    if (this.state.gameMode === "tdm" || this.state.gameMode === "dm") {
      for (const [sessionId, msLeft] of this.respawnTimers) {
        const newMs = msLeft - dt; // dt is already in ms
        if (newMs <= 0) {
          this.respawnTimers.delete(sessionId);
          const entry = this.playerEntries.get(sessionId);
          if (entry) {
            entry.schema.alive  = true;
            entry.schema.health = 100;
            entry.schema.flags &= ~0x04;
            const spawn = SPAWN_POINTS[Math.floor(Math.random() * SPAWN_POINTS.length)];
            entry.schema.x = spawn.x; entry.schema.y = 2; entry.schema.z = spawn.z;
            this.physics.teleportPlayer(sessionId, spawn.x, 2, spawn.z);
            // Only send "respawned" message to real clients (not bots)
            const client = this.clients.find(c => c.sessionId === sessionId);
            if (client) this.send(client, "respawned", {});
          }
        } else {
          this.respawnTimers.set(sessionId, newMs);
        }
      }
      // Count down the 5-minute match timer for both TDM and DM
      if (!this.matchOver && this.state.matchTimeRemaining > 0) {
        this.state.matchTimeRemaining = Math.max(0,
          this.state.matchTimeRemaining - dt / 1000); // dt is in ms, timer is in seconds
      }

      // TDM: end on kill target OR timer expiry
      if (this.state.gameMode === "tdm" && !this.matchOver) {
        const timeUp = this.state.matchTimeRemaining <= 0;
        if (this.state.teamRedScore >= this.state.tdmKillTarget ||
            this.state.teamBlueScore >= this.state.tdmKillTarget || timeUp) {
          this.matchOver = true;
          this.state.phase = 4;
          this.broadcast("match_over", {});
        }
      }

      // DM: end on timer expiry
      if (this.state.gameMode === "dm" && !this.matchOver) {
        if (this.state.matchTimeRemaining <= 0) {
          this.matchOver = true;
          this.state.phase = 4;
          this.broadcast("match_over", {});
        }
      }
    }

    // ── Drain input queues ──────────────────────────────────────────────────
    // ── Bot AI inputs — run every other tick (10 Hz) to save CPU ──────────────
    // Bots reuse their last input on off-ticks; movement is still 20 Hz so
    // physics stays smooth — only the AI decision rate drops.
    if (this.state.tick % 2 === 0) {
      const botInputs = this.botSystem.generateInputs(dt, this.playerEntries, Array.from(this.state.pickups).filter((p): p is import("goon-shared").PickupSchema => !!p));
      for (const [botId, snap] of botInputs) {
        const entry = this.playerEntries.get(botId);
        if (entry) entry.lastInput = snap;
      }
    }

    // ── Drain human input queues ──────────────────────────────────────────────
    for (const [sessionId, queue] of this.inputQueues) {
      const entry = this.playerEntries.get(sessionId);
      if (!entry || !entry.schema.alive) { queue.length = 0; continue; }
      const snap = queue.shift() ?? entry.lastInput;
      if (snap) entry.lastInput = snap;
      if (queue.length > 3) queue.splice(0, queue.length - 3);
    }

    // ── Movement ────────────────────────────────────────────────────────────
    this.movementSystem.update(this.playerEntries, this.state.tick);
    this.physics.step();

    // ── Weapons ─────────────────────────────────────────────────────────────
    this.weaponSystem.update(
      this.playerEntries, now, dt,
      (shooterId, yaw, pitch, weaponId) => {
        const entry = this.playerEntries.get(shooterId);
        const hits = this.damageSystem.processHitscan(
          shooterId, yaw, pitch, weaponId,
          this.playerEntries, this.state.tick,
          entry?.rtt ?? 100,
        );
        if (hits.length) {
          for (const { targetId, damage, isHeadshot } of hits) {
            const hitEntry    = this.playerEntries.get(targetId);
            const killerEntry = this.playerEntries.get(shooterId);
            if (hitEntry) {
              this.broadcast("hit", {
                targetId, shooterId,
                health: hitEntry.schema.health,
                damage, isHeadshot,
                killerX: killerEntry?.schema.x ?? 0,
                killerY: killerEntry?.schema.y ?? 0,
                killerZ: killerEntry?.schema.z ?? 0,
                killerYaw: killerEntry?.schema.rotY ?? 0,
                killerName: this.displayName(shooterId),
                victimName: this.displayName(targetId),
              });
              if (!hitEntry.schema.alive) {
                const drops = this.damageSystem.createDeathDrops(hitEntry.schema);
                for (const drop of drops) this.state.pickups.push(drop);
              }
            }
          }
          this.updateAliveCount();
        }
      },
    );

    // ── Projectiles ─────────────────────────────────────────────────────────
    this.projectileSystem.update(dt, (proj) => {
      const def = WEAPONS.find(w => w.id === proj.weaponId);
      if (!def) return;
      if (def.splashRadius > 0) {
        this.damageSystem.processSplash(
          { x: proj.x, y: proj.y, z: proj.z },
          def.splashRadius, def.damage,
          proj.ownerId, this.playerEntries,
        );
        this.updateAliveCount();
      }
      this.broadcast("explosion", { x: proj.x, y: proj.y, z: proj.z, weaponId: proj.weaponId });
    });

    // ── Ammo respawn — every 3 minutes, scatter fresh loose ammo across the map ─
    if (this.matchStarted && !this.matchOver) {
      this.ammoRespawnMs += dt; // dt is already in ms
      if (this.ammoRespawnMs >= 180_000) {
        this.ammoRespawnMs = 0;
        const wave = this.pickupSystem.spawnAmmoWave();
        for (const p of wave) this.state.pickups.push(p);
        console.log(`[GameRoom] Ammo wave spawned — ${wave.length} pickups`);
      }
    }

    // ── Powerup timers — count down each tick ───────────────────────────────
    for (const [, { schema }] of this.playerEntries) {
      if (schema.powerupSprintSecs > 0)
        schema.powerupSprintSecs = Math.max(0, schema.powerupSprintSecs - dt / 1000);
      if (schema.powerupFireRateSecs > 0)
        schema.powerupFireRateSecs = Math.max(0, schema.powerupFireRateSecs - dt / 1000);
      if (schema.powerupJumpSecs > 0)
        schema.powerupJumpSecs = Math.max(0, schema.powerupJumpSecs - dt / 1000);
    }

    // ── Pickup collection ────────────────────────────────────────────────────
    this.pickupSystem.process(
      this.playerEntries,
      Array.from(this.state.pickups).filter((p): p is typeof p & object => p != null),
      (drop) => this.state.pickups.push(drop), // spawn dropped weapon as new pickup
    );
    // Remove collected pickups
    for (let i = this.state.pickups.length - 1; i >= 0; i--) {
      const pu = this.state.pickups[i];
      if (pu?.collected) {
        this.state.pickups.splice(i, 1);
      }
    }

    // ── Zone damage — BR modes only ─────────────────────────────────────────
    const isBR = this.state.gameMode === "game" || this.state.gameMode === "br_squads";
    if (isBR) {
      const phase = ZONE_PHASES[this.zonePhaseIndex];
      if (phase && phase.damagePerSec > 0) {
        this.damageSystem.processZoneDamage(
          this.playerEntries,
          this.state.zoneCenterX,
          this.state.zoneCenterZ,
          this.state.zoneRadius,
          this.state.zoneDamagePerSec,
          dt,
        );
        this.updateAliveCount();
      }
    }

    // ── Win condition (BR only — TDM/DM use score targets or run indefinitely) ──
    const isBRMode = this.state.gameMode === "game" || this.state.gameMode === "br_squads";
    if (isBRMode && this.matchStarted && !this.matchOver && this.aliveCount <= 1) {
      this.matchOver = true;
      this.state.phase = 4; // match_over
      for (const [, entry] of this.playerEntries) {
        if (entry.schema.alive && entry.schema.placement === 0) {
          entry.schema.placement = 1; // winner
        }
      }
      this.broadcast("match_over", {});
    }
  }

  private displayName(sessionId: string): string {
    if (sessionId.startsWith("bot_")) {
      const n = parseInt(sessionId.replace("bot_", ""), 10);
      return `Bot ${n + 1}`;
    }
    return "Player";
  }

  private getSessionId(entry: { schema: PlayerSchema }): string {
    for (const [id, e] of this.playerEntries) {
      if (e === entry) return id;
    }
    return "";
  }

  private updateBRPhase(dtMs: number) {
    switch (this.state.phase) {
      case 1: { // warmup
        this.warmupMs += dtMs;
        this.state.matchTimeRemaining = Math.ceil((WARMUP_DURATION_MS - this.warmupMs) / 1000);
        if (this.warmupMs >= WARMUP_DURATION_MS) {
          this.state.phase = 2;
          this.matchStarted = true;
          this.zonePhaseIndex = 0;
          this.zonePhaseMs = 0;
          const p = ZONE_PHASES[0];
          this.state.zoneRadius = p.radius;
          this.state.zoneTargetRadius = p.targetRadius;
          this.state.zoneShrinkSpeed = p.shrinkSpeed;
          this.state.zoneDamagePerSec = p.damagePerSec;
        }
        break;
      }
      case 2: // live — waiting phase before zone starts shrinking
      case 3: { // zone_shrinking
        if (this.zonePhaseIndex >= ZONE_PHASES.length) break;
        const phase = ZONE_PHASES[this.zonePhaseIndex];
        this.zonePhaseMs += dtMs;

        if (this.state.phase === 2) {
          // Waiting at current radius
          this.state.matchTimeRemaining = Math.ceil((phase.waitMs - this.zonePhaseMs) / 1000);
          if (this.zonePhaseMs >= phase.waitMs) {
            this.state.phase = 3;
            this.state.zoneDamagePerSec = phase.damagePerSec;
          }
        } else {
          // Shrinking
          const shrinkAmount = phase.shrinkSpeed * (dtMs / 1000);
          this.state.zoneRadius = Math.max(phase.targetRadius, this.state.zoneRadius - shrinkAmount);
          if (this.state.zoneRadius <= phase.targetRadius) {
            // Move to next phase
            this.zonePhaseIndex++;
            this.zonePhaseMs = 0;
            if (this.zonePhaseIndex < ZONE_PHASES.length) {
              const next = ZONE_PHASES[this.zonePhaseIndex];
              this.state.zoneTargetRadius = next.targetRadius;
              this.state.zoneShrinkSpeed = next.shrinkSpeed;
              this.state.phase = 2;
            }
          }
        }
        break;
      }
    }
  }

  private updateAliveCount() {
    let count = 0;
    let placement = this.totalPlayers;
    for (const [sessionId, entry] of this.playerEntries) {
      if (entry.schema.alive) {
        count++;
      } else {
        if (entry.schema.placement === 0 && this.state.gameMode === "br") {
          entry.schema.placement = placement--;
        }
        // TDM/DM: queue respawn for ALL players (humans and bots)
        if ((this.state.gameMode === "tdm" || this.state.gameMode === "dm") && !this.respawnTimers.has(sessionId)) {
          this.respawnTimers.set(sessionId, 3000); // 3s respawn
          if (this.state.gameMode === "tdm") {
            const killerTeam = this.findKillerTeam(sessionId);
            if (killerTeam === 1) this.state.teamRedScore  = Math.min(255, this.state.teamRedScore + 1);
            if (killerTeam === 2) this.state.teamBlueScore = Math.min(255, this.state.teamBlueScore + 1);
          }
        }
      }
    }
    this.aliveCount = count;
    this.state.aliveCount = count;
  }

  private findKillerTeam(victimId: string): number {
    // Find who killed the victim by checking killerIdHash against all players
    const victim = this.playerEntries.get(victimId)?.schema;
    if (!victim) return 0;
    for (const [, entry] of this.playerEntries) {
      let h = 0;
      for (const id of [victimId]) {
        for (let ci = 0; ci < id.length; ci++) h = (h * 31 + id.charCodeAt(ci)) & 0xffff;
      }
      if (entry.schema.kills > 0) return entry.schema.teamId;
    }
    return 0;
  }
}
