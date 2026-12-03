import { Scene } from "@babylonjs/core";
import { Client, Room } from "colyseus.js";
import { RoomState, INTERP_DELAY_MS } from "goon-shared";
import { LocalPlayer } from "../entities/LocalPlayer";
import { RemotePlayer } from "../entities/RemotePlayer";
import { audio } from "../scene/AudioEngine";
import { showDamageNumber } from "../hud/DamageNumbers";
import { KillCam } from "../scene/KillCam";
import { Lighting } from "../scene/Lighting";
import { Reconciler } from "./Reconciler";
import { HUD } from "../hud/HUD";
import { InputSnapshot, WEAPONS, DROP_STATE, ZONE_PHASES, isBattleRoyaleMode } from "goon-shared";
import { DropShip } from "../scene/DropShip";
import { ZoneVisual } from "../scene/ZoneVisual";
import { WeaponEffects } from "../scene/WeaponEffects";
import { PostProcessing } from "../scene/PostProcessing";
import { Pickup } from "../entities/Pickup";

export class NetworkManager {
  private client: Client;
  private room: Room<RoomState> | null = null;
  private remotePlayers = new Map<string, RemotePlayer>();
  private pickups = new Map<string, Pickup>();
  private reconciler!: Reconciler;
  private connected = false;
  private zoneVisual!: ZoneVisual;
  private dropShip!: DropShip;
  private placementShown = false;
  private effects!: WeaponEffects;
  private pingInterval: ReturnType<typeof setInterval> | null = null;
  private rtt = 100;
  private damageAdt: import("@babylonjs/gui").AdvancedDynamicTexture | null = null;
  killCam: KillCam | null = null;
  postProcessing: PostProcessing | null = null;

  constructor(
    private scene: Scene,
    private localPlayer: LocalPlayer,
    private hud: HUD,
    private lighting?: Lighting,
  ) {
    this.client = new Client(gameServerUrl());
    this.reconciler = new Reconciler(localPlayer);
    this.zoneVisual = new ZoneVisual(scene);
    this.dropShip = new DropShip(scene);
    this.effects = new WeaponEffects(scene);
    // Separate GUI layer for floating damage numbers (above world objects)
    import("@babylonjs/gui").then(({ AdvancedDynamicTexture }) => {
      this.damageAdt = AdvancedDynamicTexture.CreateFullscreenUI("damageNumbers", true, scene);
    });
  }

  async connect() {
    const connecting = document.getElementById("connecting")!;
    connecting.style.display = "block";
    try {
      // Try to rejoin an existing room from URL hash (e.g. #roomId/sessionId)
      const [hashRoomId, hashSessionId] = window.location.hash.replace("#", "").split("/");
      if (hashRoomId && hashSessionId) {
        try {
          this.room = await (this.client as any).reconnect(hashRoomId, hashSessionId);
        } catch {
          // Room gone — fall through to fresh join
        }
      }
      if (!this.room) {
        // Mode can be set via ?mode= query param or defaults to br
        const urlMode = new URLSearchParams(window.location.search).get("mode") ?? "tdm";
        const roomName = urlMode === "tdm"    ? "tdm"
                       : urlMode === "dm"     ? "dm"
                       : urlMode === "squads" ? "br_squads"
                       : urlMode === "br"     ? "game"
                       : urlMode === "range"  ? "range"
                       : "tdm";
        this.room = await this.client.joinOrCreate<RoomState>(roomName);
      }
      // Wire buy menu → server
      this.hud.buyMenu.onBuy = (weaponName) => {
        this.room?.send("buy", { weaponName });
      };
      const hash = `${this.room.id}/${this.room.sessionId}`;
      window.history.replaceState(null, "", `#${hash}`);
      connecting.style.display = "none";
      this.connected = true;
      this.setupHandlers();
      this.startPing();
      // Set gameMode from URL param immediately (before first state sync)
      const urlMode = new URLSearchParams(window.location.search).get('mode') ?? 'br';
      this.hud.gameMode = urlMode;
    } catch {
      connecting.style.display = "none";
      throw new Error("Could not connect");
    }
  }

  private startPing() {
    this.pingInterval = setInterval(() => {
      this.room?.send("ping", Date.now());
    }, 2000);

    this.room?.onMessage("pong", (data: { timestamp: number }) => {
      this.rtt = Date.now() - data.timestamp;
    });
  }

  private setupHandlers() {
    if (!this.room) return;
    const myId = this.room.sessionId;

    // ── Players ──────────────────────────────────────────────────────────────
    this.room.state.players.onAdd((player, sessionId) => {
      if (sessionId === myId) {
        this.localPlayer.teleport(player.x, player.y, player.z);
        this.localPlayer.health = player.health;
        this.localPlayer.activeWeaponSlot = player.activeWeaponSlot;
        this.localPlayer.weaponsOwnedLo = player.weaponsOwnedLo;
        this.localPlayer.weaponsOwnedHi = player.weaponsOwnedHi;
        this.effects.spawnBurst(player.x, player.y, player.z);

        player.onChange(() => {
          this.reconciler.onServerState(player.x, player.y, player.z, this.room!.state.tick);
          this.localPlayer.health = player.health;
          this.localPlayer.activeWeaponSlot = player.activeWeaponSlot;
          this.localPlayer.weaponsOwnedLo = player.weaponsOwnedLo;
          this.localPlayer.weaponsOwnedHi = player.weaponsOwnedHi;
          this.localPlayer.powerupSprintSecs   = player.powerupSprintSecs ?? 0;
          this.localPlayer.powerupFireRateSecs = player.powerupFireRateSecs ?? 0;
          this.localPlayer.powerupJumpSecs     = player.powerupJumpSecs ?? 0;
          this.localPlayer.attachments         = player.attachments ?? 0;

          // Battle royale drop-in: the server flies us until we touch down
          const dropState = player.dropState ?? 0;
          this.hud.brHud.dropState = dropState;
          this.hud.brHud.attachments = player.attachments ?? 0;
          if (dropState !== DROP_STATE.NONE && player.alive) {
            this.localPlayer.setAirborneTarget(player.x, player.y, player.z);
          } else if (this.localPlayer.airborne) {
            this.localPlayer.land(player.x, player.z);
          }

          // Eliminated in battle royale: show where we placed
          if (!player.alive && player.placement > 0 && !this.placementShown
              && isBattleRoyaleMode(this.room!.state.gameMode) && this.room!.state.phase !== 4) {
            this.placementShown = true;
            const total = this.room!.state.totalPlayers || this.room!.state.players.size;
            setTimeout(() => this.hud.showGameOver(
              "ELIMINATED", `You placed #${player.placement} of ${total} · ${player.kills} kill${player.kills === 1 ? "" : "s"}`,
            ), 3500);
          }

          if (!player.alive && !this.localPlayer.dead) {
            this.localPlayer.dead = true;
            this.postProcessing?.setGreyscale(true);
          }

          // Respawn: server teleported us — move physics body to new spawn position
          if (player.alive && this.localPlayer.dead) {
            this.localPlayer.dead = false;
            this.localPlayer.teleport(player.x, player.y, player.z);
            this.postProcessing?.setGreyscale(false);
            this.effects.spawnBurst(player.x, player.y, player.z);
          }

          this.hud.equippedBullets = player.equippedMag.currentBullets;
          this.hud.equippedCapacity = player.equippedMag.capacity || 1;
          const ammoIdx = WEAPONS.find(w => w.id === player.activeWeaponSlot)?.ammoTypeIndex ?? 0;
          this.hud.looseBullets = player.looseBulletCounts.at(ammoIdx) ?? 0;
          this.hud.kills = player.kills;
          this.hud.placement = player.placement;
          this.hud.armor = player.armor;
          this.hud.money = (player as any).money ?? 800;
          this.hud.buyMenu.money = this.hud.money;

          // Sync spare magazine inventory to HUD
          this.hud.magazines = Array.from(player.magazines ?? []).filter(Boolean).map(m => ({
            weaponType:     m!.weaponType,
            currentBullets: m!.currentBullets,
            capacity:       m!.capacity,
            isEquipped:     m!.weaponType === player.equippedMag.weaponType,
          }));

          // Zone check — only relevant in BR modes (zoneRadius=0 means no zone)
          const zr = this.room!.state.zoneRadius;
          if (zr > 0) {
            const dx = player.x - this.room!.state.zoneCenterX;
            const dz = player.z - this.room!.state.zoneCenterZ;
            this.hud.isInsideZone = Math.sqrt(dx * dx + dz * dz) < zr;
            if (!this.hud.isInsideZone && player.health < this.localPlayer.health) {
              this.zoneVisual.showZoneDamageFlash(this.scene);
            }
          } else {
            this.hud.isInsideZone = true; // treat as always safe in non-BR
          }
        });
      } else {
        const remote = new RemotePlayer(this.scene, sessionId);
        this.remotePlayers.set(sessionId, remote);
        // Set initial position immediately (before any onChange fires)
        remote.receiveState(player.x, player.y, player.z, player.rotY, Date.now() - INTERP_DELAY_MS);
        remote.setWeaponSlot(player.activeWeaponSlot, this.scene);
        this.lighting?.addDynamicShadowCaster(remote.body);

        player.onChange(() => {
          const rp = this.remotePlayers.get(sessionId);
          if (!rp) return;
          rp.receiveState(player.x, player.y, player.z, player.rotY, Date.now() - INTERP_DELAY_MS);
          rp.setWeaponSlot(player.activeWeaponSlot, this.scene);
          if (!player.alive) rp.setDead(this.scene);
        });
      }
    });

    this.room.state.players.onRemove((_player, sessionId) => {
      this.remotePlayers.get(sessionId)?.dispose();
      this.remotePlayers.delete(sessionId);
    });

    // ── Pickups ──────────────────────────────────────────────────────────────
    let pickupIdx = 0;
    this.room.state.pickups.onAdd((pickup) => {
      const p = new Pickup(this.scene, pickup, pickupIdx++);
      this.pickups.set(pickup.id, p);
      pickup.onChange(() => {
        if (pickup.collected) {
          // Play pickup sound for the local player's own pickups
          const myEntry = this.room?.state.players.get(this.room.sessionId);
          if (myEntry) {
            const kind = pickup.kind as "weapon" | "ammo" | "health" | "armor" | "loose_bullets" | "magazine";
            const soundKind = kind === "weapon" ? "weapon"
                           : (kind.includes("health")) ? "health"
                           : (kind === "armor") ? "armor"
                           : "ammo";
            audio.pickup(soundKind as any);
          }
          this.pickups.get(pickup.id)?.dispose();
          this.pickups.delete(pickup.id);
        }
      });
    });

    this.room.state.pickups.onRemove((pickup) => {
      this.pickups.get(pickup.id)?.dispose();
      this.pickups.delete(pickup.id);
    });

    // ── BR zone state ─────────────────────────────────────────────────────────
    this.room.state.onChange(() => {
      const s = this.room!.state;
      this.zoneVisual.update(s.zoneCenterX, s.zoneCenterZ, s.zoneRadius);
      this.hud.aliveCount = s.aliveCount;
      this.hud.matchTimeRemaining = s.matchTimeRemaining;
      this.hud.phase = s.phase;
      this.hud.gameMode = s.gameMode;
      this.hud.minimap.zoneX      = s.zoneCenterX;
      this.hud.minimap.zoneZ      = s.zoneCenterZ;
      this.hud.minimap.zoneRadius = s.zoneRadius;
      this.hud.minimap.nextZoneX = s.zoneNextX ?? 0;
      this.hud.minimap.nextZoneZ = s.zoneNextZ ?? 0;
      this.hud.minimap.nextZoneRadius = s.zoneNextRadius ?? 0;
      this.hud.minimap.flightPath = s.dropActive
        ? { x1: s.flightStartX, z1: s.flightStartZ, x2: s.flightEndX, z2: s.flightEndZ }
        : null;
      // Round system state
      this.hud.roundPhase    = s.roundPhase ?? 0;
      this.hud.roundNumber   = s.roundNumber ?? 0;
      this.hud.tScore        = s.tScoreRounds ?? 0;
      this.hud.ctScore       = s.ctScoreRounds ?? 0;
      this.hud.maxRounds     = s.maxRounds ?? 15;
      this.hud.roundTimer    = s.roundTimeRemaining ?? 0;
      this.hud.buyTimer      = s.buyTimeRemaining ?? 0;
      this.hud.roundWinner   = s.roundWinner ?? "";
      this.hud.roundEndReason= s.roundEndReason ?? "";
      // Hide buy menu when buy time ends
      if (s.roundPhase !== 1) this.hud.buyMenu.hide();
    });

    // Respawn position comes through player.onChange above (alive: false→true)
    this.room.onMessage("respawned", () => {
      this.localPlayer.health = 100; // immediate health restore before schema arrives
    });

    this.room.onMessage("round_start", (data: { round: number }) => {
      audio.pickup("weapon"); // start-of-round ding
      this.hud.buyMenu.hide();
    });

    this.room.onMessage("round_over", (data: { winner: string; reason: string; tScore: number; ctScore: number }) => {
      audio.killConfirmed();
    });

    this.room.onMessage("buy_result", (data: { success: boolean; weaponName: string }) => {
      if (data.success) audio.pickup("weapon");
    });

    // Scoreboard refresh whenever any player state changes
    const refreshScoreboard = () => {
      if (!this.room) return;
      const rows = Array.from(this.room.state.players.entries()).map(([id, p]) => ({
        name:     `P_${id.slice(0,6)}`,
        kills:    p.kills,
        deaths:   p.deaths ?? 0,
        damage:   p.damageDealt ?? 0,
        ping:     id === this.room!.sessionId ? this.rtt : 50,
        teamId:   p.teamId ?? 0,
        isLocal:  id === this.room!.sessionId,
      }));
      this.hud.scoreboard.refresh(rows);
    };
    this.room.state.players.onAdd((p, _id) => { p.onChange(refreshScoreboard); });
    this.room.state.onChange(refreshScoreboard);

    // ── Server messages ───────────────────────────────────────────────────────
    this.room.onMessage("hit", (data: { targetId: string; shooterId: string; health: number; damage: number; isHeadshot: boolean; killerX: number; killerY: number; killerZ: number; killerYaw: number; killerName: string; victimName?: string }) => {
      const rp = this.remotePlayers.get(data.targetId);
      if (rp) {
        const pos = rp.root.position;
        this.effects.bloodSplatter(pos.x, pos.y, pos.z);
        if (data.shooterId === this.room?.sessionId && this.damageAdt) {
          showDamageNumber(this.scene, this.damageAdt, pos.clone(), data.damage ?? 0, data.isHeadshot ?? false);
        }
      }
      audio.playerHit();
      if (data.isHeadshot) audio.headshot();
      this.hud.showHitMarker?.();
      // If the LOCAL player was hit, show directional damage flash
      if (data.targetId === this.room?.sessionId && data.health > 0) {
        const myYaw = this.localPlayer.camera.rotation.y;
        const dx = (data.killerX ?? 0) - this.localPlayer.camera.position.x;
        const dz = (data.killerZ ?? 0) - this.localPlayer.camera.position.z;
        const angleToKiller = Math.atan2(dx, dz);
        const relAngle = ((angleToKiller - myYaw) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
        this.hud.showDirectionalHit(relAngle);
      }
      if (data.health <= 0) {
        audio.killConfirmed();
        // Kill feed entry — "Bot 3 killed by Player" etc.
        const victim = data.victimName ?? (data.targetId.startsWith("bot_")
          ? `Bot ${parseInt(data.targetId.replace("bot_",""),10)+1}` : "Player");
        const weapon = WEAPONS.find(w => w.id === (this.room?.state.players.get(data.shooterId)?.activeWeaponSlot ?? -1))?.displayName ?? "";
        this.hud.addKillFeedEntry(data.killerName ?? "Unknown", victim, weapon);
        // If the LOCAL player was killed, activate kill cam
        if (data.targetId === this.room?.sessionId && this.killCam) {
          this.killCam.activate(
            data.killerName ?? "Unknown",
            data.killerX ?? 0, data.killerY ?? 2, data.killerZ ?? 0,
            data.killerYaw ?? 0,
          );
        }
      }
    });

    this.room.onMessage("explosion", (data: { x: number; y: number; z: number; weaponId: number }) => {
      const def = WEAPONS.find(w => w.id === data.weaponId);
      this.effects.explosion(data.x, data.y, data.z, def?.splashRadius ?? 2);
    });

    this.room.onMessage("match_over", (data: { winnerId?: string; winnerName?: string }) => {
      this.localPlayer.dead = true; // freeze local player movement
      this.hud.scoreboard.show();
      if (this.room && isBattleRoyaleMode(this.room.state.gameMode)) {
        const me = this.room.state.players.get(this.room.sessionId);
        if (data?.winnerId && data.winnerId === this.room.sessionId) {
          this.hud.showGameOver("LAST ONE STANDING", `#1 of ${this.room.state.totalPlayers} · ${me?.kills ?? 0} kills`, "#ffd36b");
        } else if (!this.placementShown) {
          this.hud.showGameOver("MATCH OVER", `${data?.winnerName || "Someone"} was the last one standing · you placed #${me?.placement ?? "?"}`);
        }
        return;
      }
      this.hud.showGameOver();
    });

    // ── Battle royale announcements ──────────────────────────────────────────
    this.room.onMessage("match_start", () => {
      this.hud.minimap.supplyDrops = [];
      this.hud.brHud.announce("DROP IN", "Press SPACE to jump out of the ship — land, loot, survive");
      audio.pickup("weapon");
    });
    this.room.onMessage("landed", () => {
      this.hud.brHud.announce("LANDED", "Search buildings for guns, ammo, armor and attachments", 3000);
    });
    this.room.onMessage("zone_shrinking", (data: { phase: number }) => {
      const dps = ZONE_PHASES[data.phase]?.damagePerSec ?? 0;
      this.hud.brHud.announce("THE ZONE IS CLOSING", `Get inside the white circle · ${dps} damage/sec outside`);
    });
    this.room.onMessage("supply_drop", (data: { x: number; z: number }) => {
      this.hud.minimap.supplyDrops.push({ x: data.x, z: data.z });
      this.hud.brHud.announce("SUPPLY DROP", "High-tier loot inbound — check the orange marker on the map", 3500);
    });
  }

  isConnected(): boolean { return !!this.room && this.connected; }

  sendInput(snap: InputSnapshot) {
    if (!this.room || !this.connected) return;
    this.reconciler.recordInput(snap);
    this.room.send("input", snap);
  }

  /** Call when player fires a non-hitscan weapon (projectile) */
  sendFireProjectile(weaponId: number, yaw: number, pitch: number) {
    this.room?.send("fire_projectile", { weaponId, yaw, pitch });
  }

  getMuzzleFlashFn() {
    return (x: number, y: number, z: number) => this.effects.muzzleFlash(x, y, z);
  }

  interpolateRemotePlayers(_delta: number) {
    const now = Date.now();
    const pickupTime = performance.now() / 1000;
    for (const rp of this.remotePlayers.values()) rp.update(now);
    for (const p of this.pickups.values()) p.update(pickupTime);

    const st = this.room?.state;
    if (st) {
      this.dropShip.update(!!st.dropActive, st.flightStartX, st.flightStartZ, st.flightEndX, st.flightEndZ, st.flightProgress, _delta);
      // Remove supply markers once their crate has been looted
      if (this.hud.minimap.supplyDrops.length) {
        this.hud.minimap.supplyDrops = this.hud.minimap.supplyDrops.filter(d =>
          Array.from(st.pickups).some(p => p && p.kind === "armor" && p.quantity === 100 && Math.hypot(p.x - d.x, p.z - d.z) < 3));
      }
    }

    // Update minimap remote player dots (include teamId for team colour)
    const myTeamId = this.room?.state.players.get(this.room.sessionId)?.teamId ?? 0;
    const dots: Array<{ x: number; z: number; dead?: boolean; ally?: boolean }> = [];
    for (const [sid, rp] of this.remotePlayers.entries()) {
      const schema = this.room?.state.players.get(sid);
      const ally = myTeamId > 0 && schema?.teamId === myTeamId;
      // Battle royale: no radar — you only see enemies with your eyes
      if (this.room && isBattleRoyaleMode(this.room.state.gameMode) && !ally && !rp.isDead) continue;
      dots.push({ x: rp.root.position.x, z: rp.root.position.z, dead: rp.isDead, ally });
    }
    this.hud.minimap.remotePlayers = dots;

    // Detect nearby pickups for HUD prompt
    const playerPos = this.localPlayer.getPosition();
    let nearest = "";
    let nearestDist = 2.5;
    for (const [, pickupEntity] of this.pickups) {
      const pp = pickupEntity.root.position;
      const dx = pp.x - playerPos.x, dz = pp.z - playerPos.z;
      const dist = Math.sqrt(dx * dx + dz * dz);
      if (dist < nearestDist) { nearestDist = dist; nearest = pickupEntity.label; }
    }
    this.hud.nearbyPickupLabel = nearest;
  }
}

/**
 * Where the Colyseus server lives. In local dev the client runs on its own
 * port (Vite on 3000) and the server on 2567. In production the server also
 * serves the client, so connect to the same origin (wss:// behind HTTPS).
 */
function gameServerUrl(): string {
  const { protocol, hostname, host, port } = window.location;
  if (port && port !== "2567") return `ws://${hostname}:2567`;
  return `${protocol === "https:" ? "wss" : "ws"}://${host}`;
}
