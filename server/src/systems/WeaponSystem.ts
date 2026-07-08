import { PhysicsWorld } from "../world/PhysicsWorld";
import { PlayerSchema, PickupSchema, WEAPONS, AMMO_TYPES, MagazineSchema, hasWeapon } from "goon-shared";
import { InputSnapshot } from "goon-shared";
import { v4 as uuidv4 } from "uuid";

interface WeaponTimer {
  reloadProgress: number;  // ms elapsed
  loadBulletProgress: number; // ms elapsed toward pressing one bullet
  lastFireTime: number;    // performance.now() equivalent (ms)
}

export class WeaponSystem {
  private timers = new Map<string, WeaponTimer>();

  getOrCreateTimer(sessionId: string): WeaponTimer {
    if (!this.timers.has(sessionId)) {
      this.timers.set(sessionId, { reloadProgress: 0, loadBulletProgress: 0, lastFireTime: 0 });
    }
    return this.timers.get(sessionId)!;
  }

  removePlayer(sessionId: string) {
    this.timers.delete(sessionId);
  }

  update(
    players: Map<string, { schema: PlayerSchema; lastInput: InputSnapshot | null }>,
    now: number,
    dt: number,
    onHitscan: (shooterId: string, yaw: number, pitch: number, weaponId: number) => void,
  ) {
    for (const [sessionId, { schema, lastInput }] of players) {
      if (!schema.alive || !lastInput) continue;

      const timer = this.getOrCreateTimer(sessionId);
      const weaponId = schema.activeWeaponSlot;
      const def = WEAPONS.find(w => w.id === weaponId);
      if (!def) continue;

      // Weapon switching — direct slot (1-9 keys)
      if (lastInput.switchWeapon >= 0 && lastInput.switchWeapon < WEAPONS.length) {
        const newDef = WEAPONS[lastInput.switchWeapon];
        if (newDef && hasWeapon(schema, lastInput.switchWeapon)) {
          schema.activeWeaponSlot = lastInput.switchWeapon;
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
          schema.activeWeaponSlot = ownedIds[nextIdx];
          timer.reloadProgress = 0;
          timer.loadBulletProgress = 0;
        }
      }

      const dtMs = dt * 1000;
      const isReloading = !!(schema.flags & 0x08);
      const isLoadingBullet = !!(schema.flags & 0x10);

      // ── Reload (swap equipped mag for best spare) ────────────────────────
      if (lastInput.reload && !isReloading && !isLoadingBullet) {
        // Find a spare mag for this weapon type
        const spareMag = this.findSpare(schema, def.ammoType);
        if (spareMag && spareMag.currentBullets > 0) {
          schema.flags |= 0x08; // set reloading bit
          timer.reloadProgress = 0;
        }
      }

      if (isReloading) {
        timer.reloadProgress += dtMs;
        if (timer.reloadProgress >= def.reloadTimeMs) {
          // Commit the swap
          const spareMag = this.findSpare(schema, def.ammoType);
          if (spareMag) {
            // Swap: put equipped (maybe empty) into inventory, take spare out
            const oldEquipped = schema.equippedMag;
            schema.equippedMag = spareMag;
            // Replace the spare slot with the old mag
            const idx = schema.magazines.indexOf(spareMag);
            if (idx >= 0) (schema.magazines as unknown as MagazineSchema[])[idx] = oldEquipped;
          }
          schema.flags &= ~0x08; // clear reloading bit
          timer.reloadProgress = 0;
        }
      }

      // ── Bullet loading (press loose bullets into a spare mag) ────────────
      if (lastInput.loadBullet && !isReloading) {
        schema.flags |= 0x10;
        timer.loadBulletProgress += dtMs;
        if (timer.loadBulletProgress >= def.loadBulletTimeMs) {
          const spareMag = this.findOrCreateSpareMag(schema, def);
          const looseIdx = def.ammoTypeIndex;
          const looseCount = schema.looseBulletCounts.at(looseIdx) ?? 0;
          if (
            spareMag &&
            spareMag.currentBullets < spareMag.capacity &&
            looseCount > 0
          ) {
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
      if (lastInput.fire && !isReloading) {
        const fireIntervalMs = 1000 / def.fireRateHz;
        const elapsed = now - timer.lastFireTime;
        if (elapsed >= fireIntervalMs && schema.equippedMag.currentBullets > 0) {
          schema.equippedMag.currentBullets--;
          timer.lastFireTime = now;
          if (def.isHitscan) {
            onHitscan(sessionId, lastInput.yaw, lastInput.pitch, def.id);
          }
          // Projectile weapons handled by ProjectileSystem via a separate message
        }
      }
    }
  }

  private findSpare(schema: PlayerSchema, ammoType: string): MagazineSchema | null {
    for (let i = 0; i < schema.magazines.length; i++) {
      const m = schema.magazines.at(i);
      if (m && m.weaponType === ammoType && m.currentBullets > 0) return m;
    }
    return null;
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
      mag.capacity = def.magCapacity;
      schema.magazines.push(mag);
      return mag;
    }
    return null;
  }
}
