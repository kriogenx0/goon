import {
  Scene, ParticleSystem, SphereParticleEmitter, Vector3, Color4, Color3,
  Texture, Mesh, MeshBuilder, StandardMaterial, DynamicTexture, Quaternion, Matrix,
} from "@babylonjs/core";

const MAX_BULLET_HOLES = 60;

export class WeaponEffects {
  private bulletHoles: Mesh[] = [];
  private bulletHoleMat: StandardMaterial;

  constructor(private scene: Scene) {
    // Shared dark bullet-hole material
    this.bulletHoleMat = new StandardMaterial("bulletHoleMat", scene);
    this.bulletHoleMat.diffuseColor  = new Color3(0.04, 0.04, 0.04);
    this.bulletHoleMat.specularColor = Color3.Black();
    this.bulletHoleMat.disableLighting = true;
    this.bulletHoleMat.alpha = 0.88;
  }

  /** Short burst of particles at barrel tip — for rifles, pistols, SMGs */
  muzzleFlash(x: number, y: number, z: number) {
    const ps = new ParticleSystem("muzzle", 30, this.scene);
    ps.emitter = new Vector3(x, y, z);
    ps.minEmitBox = new Vector3(-0.05, -0.05, 0);
    ps.maxEmitBox = new Vector3(0.05, 0.05, 0.1);
    ps.color1 = new Color4(1, 0.9, 0.4, 1);
    ps.color2 = new Color4(1, 0.5, 0.1, 0.5);
    ps.colorDead = new Color4(0.3, 0.1, 0, 0);
    ps.minSize = 0.05;
    ps.maxSize = 0.15;
    ps.minLifeTime = 0.02;
    ps.maxLifeTime = 0.05;
    ps.emitRate = 300;
    ps.blendMode = ParticleSystem.BLENDMODE_ADD;
    ps.direction1 = new Vector3(-0.5, -0.5, 1);
    ps.direction2 = new Vector3(0.5, 0.5, 3);
    ps.minEmitPower = 3;
    ps.maxEmitPower = 8;
    ps.updateSpeed = 0.01;
    ps.start();
    setTimeout(() => ps.stop(), 80);
    setTimeout(() => ps.dispose(), 300);
  }

  /** Rail gun trail — thin bright line from origin to hit */
  railTrail(
    fromX: number, fromY: number, fromZ: number,
    toX: number, toY: number, toZ: number,
  ) {
    const from = new Vector3(fromX, fromY, fromZ);
    const to = new Vector3(toX, toY, toZ);
    const mid = Vector3.Lerp(from, to, 0.5);
    const dist = Vector3.Distance(from, to);
    const trail = MeshBuilder.CreateCylinder("railTrail", {
      height: dist,
      diameter: 0.03,
    }, this.scene);
    trail.position = mid;
    trail.lookAt(to);
    trail.rotation.x += Math.PI / 2;
    const mat = new StandardMaterial("railMat", this.scene);
    mat.emissiveColor = new Color3(0.4, 0.8, 1.0);
    mat.disableLighting = true;
    trail.material = mat;
    // Fade out
    let alpha = 1.0;
    const fade = setInterval(() => {
      alpha -= 0.08;
      mat.alpha = Math.max(0, alpha);
      if (alpha <= 0) { clearInterval(fade); trail.dispose(); }
    }, 16);
  }

  /** Laser sustained beam from origin in direction — call each frame while firing */
  laserBeam(
    fromX: number, fromY: number, fromZ: number,
    toX: number, toY: number, toZ: number,
    beamId: string,
  ): Mesh {
    let beam = this.scene.getMeshByName(`laser_${beamId}`) as Mesh | null;
    const from = new Vector3(fromX, fromY, fromZ);
    const to = new Vector3(toX, toY, toZ);
    const mid = Vector3.Lerp(from, to, 0.5);
    const dist = Vector3.Distance(from, to);

    if (!beam) {
      beam = MeshBuilder.CreateCylinder(`laser_${beamId}`, { height: 1, diameter: 0.04 }, this.scene);
      const mat = new StandardMaterial(`laserMat_${beamId}`, this.scene);
      mat.emissiveColor = new Color3(1, 0, 0);
      mat.disableLighting = true;
      mat.alpha = 0.85;
      beam.material = mat;
    }

    beam.position = mid;
    beam.lookAt(to);
    beam.rotation.x += Math.PI / 2;
    beam.scaling.y = dist;
    return beam;
  }

  removeLaserBeam(beamId: string) {
    const beam = this.scene.getMeshByName(`laser_${beamId}`);
    beam?.dispose();
  }

  /** Plasma bolt flying projectile — call each frame with current position */
  plasmaBolt(id: string, x: number, y: number, z: number): Mesh {
    let bolt = this.scene.getMeshByName(`plasma_${id}`) as Mesh | null;
    if (!bolt) {
      bolt = MeshBuilder.CreateSphere(`plasma_${id}`, { diameter: 0.2 }, this.scene);
      const mat = new StandardMaterial(`plasmaMat_${id}`, this.scene);
      mat.emissiveColor = new Color3(0, 0.8, 1);
      mat.disableLighting = true;
      bolt.material = mat;

      // Glow trail
      const trail = new ParticleSystem(`plasmaTrail_${id}`, 20, this.scene);
      trail.emitter = bolt;
      trail.color1 = new Color4(0, 0.8, 1.0, 0.8);
      trail.color2 = new Color4(0, 0.4, 0.8, 0.3);
      trail.colorDead = new Color4(0, 0, 0, 0);
      trail.minSize = 0.05;
      trail.maxSize = 0.12;
      trail.minLifeTime = 0.05;
      trail.maxLifeTime = 0.12;
      trail.emitRate = 40;
      trail.blendMode = ParticleSystem.BLENDMODE_ADD;
      trail.direction1 = new Vector3(-0.5, -0.5, -0.5);
      trail.direction2 = new Vector3(0.5, 0.5, 0.5);
      trail.minEmitPower = 0.2;
      trail.maxEmitPower = 0.5;
      trail.start();
    }
    bolt.position.set(x, y, z);
    return bolt;
  }

  removePlasmaBolt(id: string) {
    const bolt = this.scene.getMeshByName(`plasma_${id}`);
    if (bolt) {
      // Detach and stop trail
      const trail = this.scene.getParticleSystemByID(`plasmaTrail_${id}`);
      if (trail) { trail.stop(); setTimeout(() => trail.dispose(), 200); }
      bolt.dispose();
    }
  }

  /** Explosion — sphere flash + debris particles */
  explosion(x: number, y: number, z: number, radius: number) {
    // Flash sphere
    const flash = MeshBuilder.CreateSphere("explFlash", { diameter: radius * 2 }, this.scene);
    flash.position.set(x, y, z);
    const flashMat = new StandardMaterial("explFlashMat", this.scene);
    flashMat.emissiveColor = new Color3(1, 0.6, 0.1);
    flashMat.disableLighting = true;
    flashMat.alpha = 0.8;
    flash.material = flashMat;

    let alpha = 0.8;
    const fadeFlash = setInterval(() => {
      alpha -= 0.12;
      flashMat.alpha = Math.max(0, alpha);
      flash.scaling.multiplyInPlace(new Vector3(1.05, 1.05, 1.05));
      if (alpha <= 0) { clearInterval(fadeFlash); flash.dispose(); }
    }, 16);

    // Debris particles
    const ps = new ParticleSystem("explosion", 80, this.scene);
    ps.emitter = new Vector3(x, y, z);
    ps.color1 = new Color4(1, 0.6, 0.1, 1);
    ps.color2 = new Color4(0.8, 0.2, 0, 0.8);
    ps.colorDead = new Color4(0.2, 0.2, 0.2, 0);
    ps.minSize = 0.05;
    ps.maxSize = 0.3;
    ps.minLifeTime = 0.3;
    ps.maxLifeTime = 1.0;
    ps.emitRate = 500;
    ps.blendMode = ParticleSystem.BLENDMODE_ADD;
    ps.direction1 = new Vector3(-radius, radius * 0.5, -radius);
    ps.direction2 = new Vector3(radius, radius * 1.5, radius);
    ps.minEmitPower = 2;
    ps.maxEmitPower = 6;
    ps.gravity = new Vector3(0, -9.8, 0);
    ps.start();
    setTimeout(() => ps.stop(), 100);
    setTimeout(() => ps.dispose(), 2000);
  }

  /** Rocket smoke trail — call each frame */
  rocketTrail(id: string, x: number, y: number, z: number): ParticleSystem {
    let ps = this.scene.getParticleSystemByID(`rocket_${id}`) as ParticleSystem | null;
    if (!ps) {
      ps = new ParticleSystem(`rocket_${id}`, 30, this.scene);
      ps.emitter = new Vector3(x, y, z);
      ps.color1 = new Color4(0.6, 0.6, 0.6, 0.6);
      ps.color2 = new Color4(0.4, 0.4, 0.4, 0.3);
      ps.colorDead = new Color4(0.2, 0.2, 0.2, 0);
      ps.minSize = 0.1;
      ps.maxSize = 0.4;
      ps.minLifeTime = 0.4;
      ps.maxLifeTime = 1.2;
      ps.emitRate = 30;
      ps.direction1 = new Vector3(-0.3, 0.3, -0.3);
      ps.direction2 = new Vector3(0.3, 0.8, 0.3);
      ps.minEmitPower = 0.2;
      ps.maxEmitPower = 0.5;
      ps.gravity = new Vector3(0, 0.5, 0);
      ps.start();
    } else {
      (ps.emitter as Vector3).set(x, y, z);
    }
    return ps;
  }

  removeRocketTrail(id: string) {
    const ps = this.scene.getParticleSystemByID(`rocket_${id}`);
    if (ps) { ps.stop(); setTimeout(() => ps.dispose(), 2000); }
  }

  /** Blood splatter at a player hit position */
  bloodSplatter(x: number, y: number, z: number) {
    const ps = new ParticleSystem("blood", 60, this.scene);
    ps.emitter = new Vector3(x, y + 0.8, z); // aim at chest height
    ps.color1 = new Color4(0.70, 0.04, 0.04, 1.0);
    ps.color2 = new Color4(0.45, 0.02, 0.02, 0.8);
    ps.colorDead = new Color4(0.20, 0.01, 0.01, 0);
    ps.minSize = 0.04;
    ps.maxSize = 0.14;
    ps.minLifeTime = 0.15;
    ps.maxLifeTime = 0.45;
    ps.emitRate = 400;
    ps.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    ps.gravity = new Vector3(0, -12, 0);
    ps.direction1 = new Vector3(-1.5,  2, -1.5);
    ps.direction2 = new Vector3( 1.5,  4,  1.5);
    ps.minEmitPower = 1.5;
    ps.maxEmitPower = 4.0;
    ps.updateSpeed = 0.02;
    ps.start();
    setTimeout(() => ps.stop(), 80);
    setTimeout(() => ps.dispose(), 800);

    // Small blood pool decal on the ground
    const pool = MeshBuilder.CreateDisc(`blood_pool_${Date.now()}`, { radius: 0.18 }, this.scene);
    pool.position.set(x, 0.01, z);
    pool.rotation.x = Math.PI / 2;
    const poolMat = new StandardMaterial(`bpool_mat_${Date.now()}`, this.scene);
    poolMat.diffuseColor = new Color3(0.30, 0.01, 0.01);
    poolMat.disableLighting = true;
    poolMat.alpha = 0.85;
    pool.material = poolMat;
    // Fade after 10 seconds
    setTimeout(() => {
      let a = 0.85;
      const fade = setInterval(() => {
        a -= 0.008;
        poolMat.alpha = Math.max(0, a);
        if (a <= 0) { clearInterval(fade); pool.dispose(); }
      }, 120);
    }, 10000);
  }

  /** Bullet decal on wall/floor — fires a ray from camera and creates a flat disc */
  bulletDecal(x: number, y: number, z: number) {
    // Small dark circle splat
    const decal = MeshBuilder.CreateDisc("decal", { radius: 0.06 }, this.scene);
    decal.position.set(x, y, z);
    const mat = new StandardMaterial("decalMat", this.scene);
    mat.diffuseColor = new Color3(0.05, 0.05, 0.05);
    mat.disableLighting = true;
    mat.alpha = 0.7;
    decal.material = mat;
    // Fade over 8 seconds
    setTimeout(() => {
      let alpha = 0.7;
      const fade = setInterval(() => {
        alpha -= 0.007;
        mat.alpha = Math.max(0, alpha);
        if (alpha <= 0) { clearInterval(fade); decal.dispose(); }
      }, 100);
    }, 8000);
  }

  /**
   * Shoot a bullet hole at a world-space hit point.
   * hitNormal is the surface normal (determines disc orientation).
   * Falls back to a simple disc if no normal provided.
   */
  bulletHole(hitX: number, hitY: number, hitZ: number, normalX = 0, normalY = 1, normalZ = 0) {
    const pos = new Vector3(hitX, hitY, hitZ);
    const norm = new Vector3(normalX, normalY, normalZ).normalize();

    // Solid black disc flush on the surface
    const hole = MeshBuilder.CreateDisc(`bh_${Date.now()}`, { radius: 0.06, tessellation: 12 }, this.scene);

    // Offset 1cm off surface to avoid z-fighting
    hole.position.set(
      pos.x + norm.x * 0.01,
      pos.y + norm.y * 0.01,
      pos.z + norm.z * 0.01,
    );

    // Align disc face to the surface normal using quaternion rotation.
    // CreateDisc faces +Z by default. We want it to face `norm`.
    const defaultFacing = new Vector3(0, 0, 1);
    hole.rotationQuaternion = Quaternion.FromUnitVectorsToRef(defaultFacing, norm, new Quaternion());

    hole.material = this.bulletHoleMat;
    hole.isPickable = false;

    this.bulletHoles.push(hole);
    while (this.bulletHoles.length > MAX_BULLET_HOLES) {
      this.bulletHoles.shift()?.dispose();
    }
  }

  /** Blue dot burst radiating from spawn point — called on player spawn/respawn. */
  spawnBurst(x: number, y: number, z: number) {
    const ps = new ParticleSystem("spawnBurst", 60, this.scene);
    ps.emitter = new Vector3(x, y + 0.5, z);
    ps.particleEmitterType = new SphereParticleEmitter(0.1);
    ps.color1     = new Color4(0.3, 0.7, 1.0, 1.0);
    ps.color2     = new Color4(0.1, 0.4, 0.9, 0.8);
    ps.colorDead  = new Color4(0.0, 0.2, 0.6, 0.0);
    ps.minSize    = 0.06;
    ps.maxSize    = 0.18;
    ps.minLifeTime = 0.4;
    ps.maxLifeTime = 0.9;
    ps.emitRate   = 0;
    ps.minEmitPower = 4;
    ps.maxEmitPower = 10;
    ps.updateSpeed  = 0.02;
    ps.gravity      = new Vector3(0, -4, 0);
    ps.manualEmitCount = 60; // single burst
    ps.start();
    setTimeout(() => ps.dispose(), 1200);
  }
}

