import {
  PlayerSchema, WEAPONS, MagazineSchema, hasWeapon,
  getBallistics, computeSpread, DROP_STATE, effectiveMagCapacity,
} from "goon-shared";
import { InputSnapshot } from "goon-shared";
import { equipWeapon, isMelee } from "./Loadout";

interface WeaponTimer {
  reloadProgress: number;     // ms elapsed
  loadBulletProgress: number; // ms elapsed toward pressing one bullet
  lastFireTime: number;       // ms timestamp
  triggerHeld: boolean;       // semi-autos need the trigger released between shots
  bloom: number;              // extra spread (radians) from sustained fire
  lastSwitch: number;         // edge-detect switch input
}

export class WeaponSystem {
  private timers = new Map<string, WeaponTimer>();

  getOrCreateTimer(sessionId: string): WeaponTimer {
    if (!this.timers.has(sessionId)) {
      this.timers.set(sessionId, {
        reloadProgress: 0, loadBulletProgress: 0, lastFireTime: 0,
        triggerHeld: false, bloom: 0, lastSwitch: -1,
      });
    }
    return this.timers.get(sessionId)!;
  }

  removePlayer(sessionId: string) {
    this.timers.delete(sessionId);
  }

  /**
   * @param dt seconds since last tick
   * @param onHitscan called once per trigger pull for hitscan weapons, with the
   *        spread cone (radians) the shot should be fired with
   */
  update(
    players: Map<string, { schema: PlayerSchema; lastInput: InputSnapshot | null }>,
    now: number,
    dt: number,
    onHitscan: (shooterId: string, yaw: number, pitch: number, weaponId: number, spread: number) => void,
  ) {
    for (const [sessionId, { schema, lastInput }] of players) {
      if (!schema.alive || !lastInput) continue;
      if (schema.dropState !== DROP_STATE.NONE) continue; // no shooting from the drop ship or mid-glide

      const timer = this.getOrCreateTimer(sessionId);

      // Weapon switching — direct slot
      if (lastInput.switchWeapon >= 0 && lastInput.switchWeapon < WEAPONS.length) {
        const newDef = WEAPONS.find(w => w.id === lastInput.switchWeapon);
        if (newDef && hasWeapon(schema, newDef.id) && newDef.id !== schema.activeWeaponSlot) {
          equipWeapon(schema, newDef);
          timer.reloadProgress = 0;
          timer.loadBulletProgress = 0;
        }
      }

      // Weapon switching — relative (Q = prev, Tab/scroll = next)
      if (lastInput.switchWeaponDelta !== 0) {
        const ownedIds = WEAPONS.map(w => w.id).filter(id => hasWeapon(schema, id));
        if (ownedIds.length > 1) {
          const curIdx = ownedIds.indexOf(schema.activeWeaponSlot);
          const nextIdx = (curIdx + lastInput.switchWeaponDelta + ownedIds.length) % ownedIds.length;
          const nextDef = WEAPONS.find(w => w.id === ownedIds[nextIdx]);
          if (nextDef) equipWeapon(schema, nextDef);
          timer.reloadProgress = 0;
          timer.loadBulletProgress = 0;
        }
      }

      const def = WEAPONS.find(w => w.id === schema.activeWeaponSlot);
      if (!def) continue;
      const melee = isMelee(def);
      const ballistics = getBallistics(def);

      const dtMs = dt * 1000;
      const isReloading = !!(schema.flags & 0x08);
      const isLoadingBullet = !!(schema.flags & 0x10);

      // Bloom recovers while not firing
      timer.bloom = Math.max(0, timer.bloom - ballistics.bloomRecovery * dt);

      // ── Reload (swap equipped mag for best spare) ────────────────────────
      if (!melee && lastInput.reload && !isReloading && !isLoadingBullet) {
        const spareMag = this.findSpare(schema, def.ammoType);
        if (spareMag && spareMag.currentBullets > 0) {
          schema.flags |= 0x08;
          timer.reloadProgress = 0;
        }
      }

      if (isReloading) {
        timer.reloadProgress += dtMs;
        if (timer.reloadProgress >= def.reloadTimeMs) {
          const spareMag = this.findSpare(schema, def.ammoType);
          if (spareMag) {
            // Swap values (not instances) so the schema tree stays consistent
            const old = { weaponType: schema.equippedMag.weaponType, currentBullets: schema.equippedMag.currentBullets, capacity: schema.equippedMag.capacity };
            schema.equippedMag.weaponType = spareMag.weaponType;
            schema.equippedMag.currentBullets = spareMag.currentBullets;
            schema.equippedMag.capacity = spareMag.capacity;
            spareMag.weaponType = old.weaponType;
            spareMag.currentBullets = old.currentBullets;
            spareMag.capacity = old.capacity;
          }
          schema.flags &= ~0x08;
          timer.reloadProgress = 0;
        }
      }

      // ── Bullet loading (press loose bullets into a spare mag) ────────────
      if (!melee && lastInput.loadBullet && !isReloading) {
        schema.flags |= 0x10;
        timer.loadBulletProgress += dtMs;
        if (timer.loadBulletProgress >= def.loadBulletTimeMs) {
          const spareMag = this.findOrCreateSpareMag(schema, def);
          const looseIdx = def.ammoTypeIndex;
          const looseCount = schema.looseBulletCounts.at(looseIdx) ?? 0;
          if (spareMag && spareMag.currentBullets < spareMag.capacity && looseCount > 0) {
            spareMag.currentBullets++;
            schema.looseBulletCounts[looseIdx] = looseCount - 1;
          }
          timer.loadBulletProgress = 0;
        }
      } else {
        schema.flags &= ~0x10;
        timer.loadBulletProgress = 0;
      }

      // ── Firing ───────────────────────────────────────────────────────────
      const triggerPulled = lastInput.fire && !(schema.flags & 0x08);
      const canFireThisPull = def.isFullAuto || !timer.triggerHeld;
      if (triggerPulled && canFireThisPull) {
        const rateMult = schema.powerupFireRateSecs > 0 ? 2 : 1;
        const fireIntervalMs = 1000 / (def.fireRateHz * rateMult);
        const elapsed = now - timer.lastFireTime;
        const hasRound = melee || schema.equippedMag.currentBullets > 0;
        if (elapsed >= fireIntervalMs && hasRound) {
          if (!melee) schema.equippedMag.currentBullets--;
          timer.lastFireTime = now;
          timer.triggerHeld = true;
          if (def.isHitscan) {
            const moving = Math.abs(lastInput.moveX) + Math.abs(lastInput.moveZ) > 0.1;
            const spread = computeSpread(def, {
              moving,
              crouched: lastInput.crouch,
              ads: lastInput.altFire && !lastInput.sprint,
              airborne: !(schema.flags & 0x01) && lastInput.jump,
              bloom: timer.bloom,
              attachments: schema.attachments,
            });
            onHitscan(sessionId, lastInput.yaw, lastInput.pitch, def.id, spread);
          }
          timer.bloom = Math.min(ballistics.maxBloom, timer.bloom + ballistics.bloomPerShot);
          // Projectile weapons are spawned by ProjectileSystem via a separate message
        }
      }
      if (!lastInput.fire) timer.triggerHeld = false;
    }
  }

  private findSpare(schema: PlayerSchema, ammoType: string): MagazineSchema | null {
    let best: MagazineSchema | null = null;
    for (let i = 0; i < schema.magazines.length; i++) {
      const m = schema.magazines.at(i);
      if (m && m.weaponType === ammoType && m.currentBullets > 0 && (!best || m.currentBullets > best.currentBullets)) best = m;
    }
    return best;
  }

  private findOrCreateSpareMag(schema: PlayerSchema, def: typeof WEAPONS[number]): MagazineSchema | null {
    for (let i = 0; i < schema.magazines.length; i++) {
      const m = schema.magazines.at(i);
      if (m && m.weaponType === def.ammoType && m.currentBullets < m.capacity) return m;
    }
    const sameType = Array.from(schema.magazines).filter(m => m && m.weaponType === def.ammoType).length;
    if (sameType < 6) {
      const mag = new MagazineSchema();
      mag.weaponType = def.ammoType;
      mag.currentBullets = 0;
      mag.capacity = effectiveMagCapacity(def, schema.attachments);
      schema.magazines.push(mag);
      return mag;
    }
    return null;
  }
}
