import { Scene, Camera, TargetCamera, Vector3, Ray } from "@babylonjs/core";
import { LocalPlayer } from "../entities/LocalPlayer";
import { InputSnapshot, WEAPONS, getRecoilWithAttachments, ATTACHMENTS } from "goon-shared";
import { HUD } from "../hud/HUD";
import { WeaponMesh } from "../entities/WeaponMesh";
import { WeaponEffects } from "../scene/WeaponEffects";
import { audio } from "../scene/AudioEngine";

export class WeaponController {
  private loadProgress = 0;
  private currentMesh: WeaponMesh | null = null;
  private lastWeaponSlot = -1;

  // Recoil state
  private recoilPitch = 0;
  private recoilKickZ = 0;
  private lastFireState = false;
  private adsFactor = 0;
  private currentRecoilOffset = 0; // accumulated pitch offset recovering back to 0

  // Client-side bullet prediction
  private predictedBullets = -1;  // -1 = not yet synced from server
  private lastFireRateTimer = 0;  // seconds since last shot (for rate limiting prediction)

  // Reload animation state
  private reloadProgress = 0; // 0=idle, >0=animating (seconds elapsed)
  private reloadDuration = 0;
  private isReloading = false;

  // Target hit callback (shooting range)
  private onTargetHit: ((meshName: string) => boolean) | null = null;

  constructor(
    private player: LocalPlayer,
    private hud?: HUD,
    private scene?: Scene,
    private camera?: TargetCamera,
    private effects?: WeaponEffects,
  ) {}

  setTargetHitCallback(cb: (name: string) => boolean) { this.onTargetHit = cb; }

  tick(snap: InputSnapshot) {
    const def = WEAPONS.find(w => w.id === this.player.activeWeaponSlot);
    // 255 = no weapon equipped at all — hide everything
    if (this.player.activeWeaponSlot === 255 || !def) {
      this.clearMesh();
      if (this.player.activeWeaponSlot !== this.lastWeaponSlot) this.lastWeaponSlot = this.player.activeWeaponSlot;
      return;
    }

    // Build slot→weaponId map from owned weapons (mirrors HUD.ts logic, max 3 slots)
    const slotToWeaponId = new Map<number, number>();
    const usedSlots = new Set<number>();
    for (let wid = 0; wid < 64; wid++) {
      const owned = wid < 32
        ? (this.player.weaponsOwnedLo & (1 << wid)) !== 0
        : (this.player.weaponsOwnedHi & (1 << (wid - 32))) !== 0;
      if (!owned) continue;
      const wdef = WEAPONS.find(w => w.id === wid);
      if (!wdef) continue;
      let slotIdx = (() => {
        switch (wdef.category as string) {
          case "pistol": case "melee": return 2;
          default: return usedSlots.has(0) ? 1 : 0;
        }
      })();
      if (slotIdx > 2) slotIdx = 2; // cap at slot 3
      if (!usedSlots.has(slotIdx)) {
        slotToWeaponId.set(slotIdx, wid);
        usedSlots.add(slotIdx);
      }
    }

    // Weapon switching: key 1-3 maps to slot 0-2, resolve to weapon ID
    if (snap.switchWeapon >= 0 && snap.switchWeapon <= 2) {
      const targetId = slotToWeaponId.get(snap.switchWeapon);
      if (targetId !== undefined) {
        this.player.activeWeaponSlot = targetId;
        this.loadProgress = 0;
      }
    }

    // Swap viewmodel when slot changes — show for all weapons including knife
    if (this.player.activeWeaponSlot !== this.lastWeaponSlot) {
      this.updateMesh(this.player.activeWeaponSlot);
      this.predictedBullets = -1;
      this.lastWeaponSlot = this.player.activeWeaponSlot;
    }

    // ── Sprint: hide weapon + crosshair (Ctrl = sprint, Shift = ADS) ─────────
    const sprintTarget = snap.sprint && (Math.abs(snap.moveX) + Math.abs(snap.moveZ)) > 0 ? 1 : 0;
    if (this.currentMesh) {
      // Lerp weapon off screen to the right when sprinting
      const offX = 0.22 + sprintTarget * 0.6;
      const offY = -0.20 - sprintTarget * 0.4;
      const sprintLerp = Math.min(1, snap.dt * 10);
      this.currentMesh.root.position.x += (offX - this.currentMesh.root.position.x) * sprintLerp;
      this.currentMesh.root.position.y += (offY - this.currentMesh.root.position.y) * sprintLerp;
    }
    // Tell HUD to hide/show crosshair while sprinting
    if (this.hud) this.hud.sprintHideCrosshair = sprintTarget > 0.5;

    // ── Client-side bullet count prediction ───────────────────────────────
    // Sync predicted count from server whenever it arrives
    if (this.hud && this.hud.equippedCapacity > 0) {
      const serverBullets = this.hud.equippedBullets;
      // Accept server value when not actively firing (it's authoritative)
      if (!snap.fire) this.predictedBullets = serverBullets;
      else if (this.predictedBullets < 0) this.predictedBullets = serverBullets;
    }

    // Decrement predicted count on the client the moment the trigger is pulled,
    // so the HUD responds instantly instead of waiting for a server round-trip.
    this.lastFireRateTimer += snap.dt;
    const fireRateMult = this.player.powerupFireRateSecs > 0 ? 2.0 : 1.0;
    const effectiveFireRate = def.fireRateHz * fireRateMult;
    const hasAmmo = this.predictedBullets !== 0;
    if (snap.fire && hasAmmo && this.predictedBullets > 0) {
      if (def.isFullAuto) {
        if (this.lastFireRateTimer >= 1 / effectiveFireRate) {
          this.predictedBullets = Math.max(0, this.predictedBullets - 1);
          this.lastFireRateTimer = 0;
        }
      } else if (!this.lastFireState) {
        this.predictedBullets = Math.max(0, this.predictedBullets - 1);
        this.lastFireRateTimer = 0;
      }
    }
    if (!snap.fire) this.lastFireRateTimer = 0;

    // Push predicted count to HUD (server value overwrites when gun not firing)
    if (this.hud && this.predictedBullets >= 0) {
      this.hud.equippedBullets = this.predictedBullets;
    }

    // ── ADS — right click OR Shift, blocked while sprinting ──────────────────
    const adsTarget = (snap.altFire && !snap.sprint) ? 1 : 0;
    this.adsFactor += (adsTarget - this.adsFactor) * Math.min(1, snap.dt * 12);
    if (this.camera) {
      // Zoom FOV: normal ~60°, ADS ~40°; a 4x scope zooms to ~15° on rifles/snipers
      const scoped = (this.player.attachments & ATTACHMENTS.scope.bit) !== 0
        && (def.category === "rifle" || def.category === "sniper" || def.category === "oldschool" || def.category === "scifi");
      this.camera.fov = 1.05 - this.adsFactor * (scoped ? 0.79 : 0.42);
    }
    if (this.currentMesh) {
      // Pull gun to center when ADS
      this.currentMesh.root.position.x = 0.22 - this.adsFactor * 0.22;
      this.currentMesh.root.position.y = -0.20 + this.adsFactor * 0.04;
    }

    // ── Recoil (only when magazine has ammo) ─────────────────────────────
    const hasAmmoForRecoil = (this.predictedBullets > 0) || (this.predictedBullets < 0 && (this.hud?.equippedBullets ?? 1) > 0);

    if (hasAmmoForRecoil) {
      const justFired = (snap.fire && def.isFullAuto && this.lastFireRateTimer <= snap.dt)
                     || (snap.fire && !this.lastFireState && !def.isFullAuto);
      if (snap.fire && def.isFullAuto) {
        const recoilAmt = getRecoilWithAttachments(def, this.player.attachments) * snap.dt * effectiveFireRate;
        this.recoilPitch += recoilAmt;
        this.recoilKickZ += recoilAmt * 0.3;
        // Gunshot audio on rate-limited trigger
        if (this.lastFireRateTimer <= snap.dt) audio.shoot(def.category ?? "rifle");
      } else if (snap.fire && !this.lastFireState) {
        this.recoilPitch += getRecoilWithAttachments(def, this.player.attachments);
        this.recoilKickZ += getRecoilWithAttachments(def, this.player.attachments) * 0.3;
        audio.shoot(def.category ?? "rifle");
        // Bullet hole: cast a ray from camera into the scene
        this.spawnBulletHole();
      }
    } else if (snap.fire && !this.lastFireState) {
      audio.emptyClick();
    }
    this.lastFireState = snap.fire;

    // ── Screen recoil — kick UP instantly, recover smoothly over ~200ms ──────
    if (this.recoilPitch > 0 && this.camera) {
      this.currentRecoilOffset += this.recoilPitch; // immediate upward kick
      this.recoilPitch = 0;
    }
    // Recovery: lerp recoilOffset back toward 0 at fixed rate (200ms half-life)
    if (this.currentRecoilOffset > 0.001) {
      const recovery = this.currentRecoilOffset * Math.min(1, snap.dt * 18); // ~55ms to halve
      this.currentRecoilOffset -= recovery;
      if (this.camera) {
        this.camera.rotation.x -= recovery; // pull camera back down
      }
    } else if (this.currentRecoilOffset > 0) {
      if (this.camera) this.camera.rotation.x -= this.currentRecoilOffset;
      this.currentRecoilOffset = 0;
    }

    // Decay gun kick — 50ms half-life at 60fps: factor = 0.5^(dt/0.05)
    this.recoilKickZ *= Math.pow(0.5, snap.dt / 0.05);

    // ── Reload animation — only play if there's a usable spare mag ──────────
    const hasSpareMag = this.hud
      ? this.hud.magazines.some(m => m.weaponType === def.ammoType && m.currentBullets > 0)
      : true; // no HUD reference — allow animation
    if (snap.reload && !this.isReloading && def && hasSpareMag) {
      this.isReloading = true;
      this.reloadProgress = 0;
      this.reloadDuration = def.reloadTimeMs / 1000;
      audio.reload(def.reloadTimeMs); // play reload sounds at the right timing
    }
    if (this.isReloading) {
      this.reloadProgress += snap.dt;
      const t = Math.min(1, this.reloadProgress / this.reloadDuration);
      // Phase 1 (0–0.4): drop mag — gun tilts down and rotates
      // Phase 2 (0.4–0.7): insert new mag — gun tilts up
      // Phase 3 (0.7–1.0): chamber — gun returns to normal
      if (this.currentMesh) {
        const ss = (x: number) => x * x * (3 - 2 * x);
        const phase = t < 0.4 ? ss(t / 0.4) : t < 0.7 ? ss(1 - (t - 0.4) / 0.3) : 0;
        this.currentMesh.root.rotation.x = phase * 0.5;     // tilt forward
        this.currentMesh.root.rotation.z = phase * 0.3;     // lean right
        this.currentMesh.root.position.y = -0.20 - phase * 0.12; // drop slightly
      }
      if (this.reloadProgress >= this.reloadDuration) {
        this.isReloading = false;
        this.reloadProgress = 0;
        if (this.currentMesh) {
          this.currentMesh.root.rotation.x = 0;
          this.currentMesh.root.rotation.z = 0;
          this.currentMesh.root.position.y = -0.20;
        }
      }
    }

    if (this.currentMesh) {
      // Pull gun backward (toward camera) on fire; muzzle kicks up
      this.currentMesh.root.position.z = 0.50 - this.recoilKickZ;
      this.currentMesh.root.rotation.x = -this.recoilKickZ * 1.2; // tilt muzzle up
    }

    // Bullet load progress
    if (snap.loadBullet) {
      this.loadProgress += snap.dt / (def.loadBulletTimeMs / 1000);
      if (this.loadProgress >= 1) this.loadProgress = 1;
    } else {
      this.loadProgress = 0;
    }

    this.hud?.setLoadProgress(this.loadProgress, snap.loadBullet);
  }

  private updateMesh(weaponId: number) {
    this.clearMesh();
    if (!this.scene || !this.camera) return;
    const mesh = new WeaponMesh(this.scene, weaponId);
    mesh.root.parent = this.camera;
    this.currentMesh = mesh;
  }

  private clearMesh() {
    if (this.currentMesh) {
      this.currentMesh.dispose();
      this.currentMesh = null;
    }
  }

  private spawnBulletHole() {
    if (!this.scene || !this.camera || !this.effects) return;
    // Fire a ray from the camera centre forward
    const origin = this.camera.position.clone();
    // Forward in Babylon camera space = (sin(yaw)*cos(pitch), -sin(pitch), cos(yaw)*cos(pitch))
    const yaw   = this.camera.rotation.y;
    const pitch = this.camera.rotation.x;
    const dir = new Vector3(
      Math.sin(yaw) * Math.cos(pitch),
      -Math.sin(pitch),
      Math.cos(yaw) * Math.cos(pitch),
    ).normalize();

    const ray = new Ray(origin, dir, 80);
    const hit = this.scene.pickWithRay(ray, (mesh) =>
      !mesh.name.startsWith("rp_") &&   // skip remote players
      !mesh.name.startsWith("bh_") &&   // skip existing bullet holes
      mesh.isPickable !== false,
    );
    if (hit?.pickedMesh && this.onTargetHit?.(hit.pickedMesh.name)) {
      // Target hit — still spawn a bullet hole on the target
    }
    if (hit?.pickedPoint) {
      const p = hit.pickedPoint;
      const n = hit.getNormal(true) ?? new Vector3(0, 1, 0);
      this.effects.bulletHole(p.x, p.y, p.z, n.x, n.y, n.z);
    }
  }
}
