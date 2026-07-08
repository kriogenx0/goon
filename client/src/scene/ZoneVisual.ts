import { Scene, MeshBuilder, StandardMaterial, Color3, Mesh, Vector3, Animation, SineEase, EasingFunction } from "@babylonjs/core";

export class ZoneVisual {
  private ring: Mesh | null = null;
  private dangerFog: Mesh | null = null;
  private centerX = 0;
  private centerZ = 0;
  private radius = 200;

  constructor(private scene: Scene) {
    this.buildRing();
    this.buildDangerFog();
  }

  private buildRing() {
    // Glowing ring at zone boundary
    this.ring = MeshBuilder.CreateTorus("zoneRing", {
      diameter: this.radius * 2,
      thickness: 0.5,
      tessellation: 80,
    }, this.scene);
    this.ring.position.y = 0.3;

    const mat = new StandardMaterial("zoneRingMat", this.scene);
    mat.emissiveColor = new Color3(0.2, 0.6, 1.0);
    mat.alpha = 0.7;
    mat.disableLighting = true;
    mat.wireframe = false;
    this.ring.material = mat;

    // Pulse animation on the ring
    const anim = new Animation(
      "ringPulse", "material.alpha", 30,
      Animation.ANIMATIONTYPE_FLOAT,
      Animation.ANIMATIONLOOPMODE_CYCLE,
    );
    anim.setKeys([
      { frame: 0, value: 0.5 },
      { frame: 30, value: 0.9 },
      { frame: 60, value: 0.5 },
    ]);
    const ease = new SineEase();
    ease.setEasingMode(EasingFunction.EASINGMODE_EASEINOUT);
    anim.setEasingFunction(ease);
    this.ring.animations = [anim];
    this.scene.beginAnimation(this.ring, 0, 60, true);
  }

  private buildDangerFog() {
    // Large translucent cylinder OUTSIDE the zone (inverted — covers the dangerous area)
    this.dangerFog = MeshBuilder.CreateCylinder("dangerFog", {
      height: 8,
      diameter: 500, // covers entire world
      tessellation: 32,
      sideOrientation: Mesh.BACKSIDE,
    }, this.scene);
    this.dangerFog.position.y = 4;

    const mat = new StandardMaterial("dangerFogMat", this.scene);
    mat.emissiveColor = new Color3(0.6, 0, 0.1);
    mat.alpha = 0.15;
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    this.dangerFog.material = mat;
    this.dangerFog.isPickable = false;
  }

  update(centerX: number, centerZ: number, radius: number) {
    this.centerX = centerX;
    this.centerZ = centerZ;
    this.radius = radius;

    if (this.ring) {
      this.ring.position.set(centerX, 0.3, centerZ);
      // Scale ring to match radius
      const scale = radius / 100; // normalized to torus diameter
      this.ring.scaling.set(scale, 1, scale);
    }

    if (this.dangerFog) {
      this.dangerFog.position.set(centerX, 4, centerZ);
    }
  }

  /** Flash red vignette when player is outside zone — call when taking zone damage */
  showZoneDamageFlash(scene: Scene) {
    // Pulse the danger fog brighter briefly
    if (this.dangerFog) {
      const mat = this.dangerFog.material as StandardMaterial;
      mat.alpha = 0.4;
      setTimeout(() => { if (mat) mat.alpha = 0.15; }, 200);
    }
  }

  dispose() {
    this.ring?.dispose();
    this.dangerFog?.dispose();
  }
}
