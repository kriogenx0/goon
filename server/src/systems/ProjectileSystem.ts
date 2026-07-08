import { v4 as uuidv4 } from "uuid";
import { WEAPONS } from "goon-shared";

export interface LiveProjectile {
  id: string;
  weaponId: number;
  ownerId: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  spawnedAt: number;
  fuseMs: number;    // 0 = impact detonation, >0 = timed (grenades)
  age: number;       // ms
}

export class ProjectileSystem {
  projectiles = new Map<string, LiveProjectile>();

  spawn(ownerId: string, weaponId: number, ox: number, oy: number, oz: number, yaw: number, pitch: number) {
    const def = WEAPONS.find(w => w.id === weaponId);
    if (!def || def.isHitscan) return null;

    const speed = def.projectileSpeed;
    const proj: LiveProjectile = {
      id: uuidv4(),
      weaponId,
      ownerId,
      x: ox, y: oy, z: oz,
      vx: Math.cos(pitch) * Math.sin(yaw) * speed,
      vy: Math.sin(pitch) * speed,
      vz: Math.cos(pitch) * Math.cos(yaw) * speed,
      spawnedAt: Date.now(),
      fuseMs: def.name === "grenade" ? 3000 : 0,
      age: 0,
    };
    this.projectiles.set(proj.id, proj);
    return proj;
  }

  update(
    dt: number,
    onExplode: (proj: LiveProjectile) => void,
  ) {
    const gravity = -10;
    const dtMs = dt * 1000;

    for (const [id, proj] of this.projectiles) {
      proj.vy += gravity * dt;
      proj.x += proj.vx * dt;
      proj.y += proj.vy * dt;
      proj.z += proj.vz * dt;
      proj.age += dtMs;

      // Timed fuse
      if (proj.fuseMs > 0 && proj.age >= proj.fuseMs) {
        onExplode(proj);
        this.projectiles.delete(id);
        continue;
      }

      // Ground hit
      if (proj.y <= 0) {
        proj.y = 0;
        if (proj.fuseMs <= 0) {
          onExplode(proj);
          this.projectiles.delete(id);
        } else {
          // Grenade bounces
          proj.vy = Math.abs(proj.vy) * 0.5;
          proj.vx *= 0.7;
          proj.vz *= 0.7;
        }
        continue;
      }

      // Max lifetime (30 seconds)
      if (proj.age > 30_000) {
        this.projectiles.delete(id);
      }
    }
  }
}
