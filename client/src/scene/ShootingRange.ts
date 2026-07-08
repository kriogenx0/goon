import {
  Scene, MeshBuilder, StandardMaterial, Color3, DynamicTexture, Mesh, Vector3,
} from "@babylonjs/core";

const LENGTH = 30; // shooting distance
const WIDTH  = 22;
const HEIGHT = 4.5;
const NUM_TARGETS = 10;
export const TARGET_RADIUS = 0.7;

export class ShootingRange {
  public shadowCasters: Mesh[] = [];
  public shadowReceivers: Mesh[] = [];
  public targets: Mesh[] = [];

  constructor(private scene: Scene) {
    this.buildRoom();
    this.buildTargets();
    this.buildBench();
  }

  private buildRoom() {
    const concMat = new StandardMaterial("rangFloor", this.scene);
    concMat.diffuseColor = new Color3(0.46, 0.46, 0.43);
    concMat.specularColor = new Color3(0.02, 0.02, 0.02);

    const wallMat = new StandardMaterial("rangWall", this.scene);
    wallMat.diffuseColor = new Color3(0.84, 0.82, 0.76);
    wallMat.specularColor = new Color3(0.02, 0.02, 0.02);

    // Floor
    const floor = MeshBuilder.CreateGround("rangeFloor", { width: WIDTH, height: LENGTH }, this.scene);
    floor.position.set(0, 0, LENGTH / 2);
    floor.material = concMat;
    floor.receiveShadows = true;
    this.shadowReceivers.push(floor);

    // Ceiling
    const ceil = MeshBuilder.CreateBox("rangeCeil", { width: WIDTH, height: 0.3, depth: LENGTH }, this.scene);
    ceil.position.set(0, HEIGHT, LENGTH / 2);
    ceil.material = concMat;

    // Left wall
    const wL = MeshBuilder.CreateBox("rangeWallL", { width: 0.3, height: HEIGHT, depth: LENGTH }, this.scene);
    wL.position.set(-WIDTH / 2, HEIGHT / 2, LENGTH / 2);
    wL.material = wallMat;
    this.shadowCasters.push(wL);

    // Right wall
    const wR = MeshBuilder.CreateBox("rangeWallR", { width: 0.3, height: HEIGHT, depth: LENGTH }, this.scene);
    wR.position.set(WIDTH / 2, HEIGHT / 2, LENGTH / 2);
    wR.material = wallMat;
    this.shadowCasters.push(wR);

    // Back wall (targets on this)
    const back = MeshBuilder.CreateBox("rangeBack", { width: WIDTH, height: HEIGHT, depth: 0.3 }, this.scene);
    back.position.set(0, HEIGHT / 2, LENGTH);
    back.material = wallMat;
    back.receiveShadows = true;
    this.shadowCasters.push(back);
    this.shadowReceivers.push(back);
  }

  private buildTargets() {
    const spacing = WIDTH / NUM_TARGETS;
    for (let i = 0; i < NUM_TARGETS; i++) {
      const x = -WIDTH / 2 + (i + 0.5) * spacing;
      const y = 1.9;
      const z = LENGTH - 0.15; // just in front of back wall

      // Bullseye texture on a 256×256 canvas
      const S = 256, cx = S / 2, cy = S / 2;
      const tex = new DynamicTexture(`targetTex_${i}`, { width: S, height: S }, this.scene, false);
      const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;

      // Rings from outermost to innermost: red → white → red → white → red bullseye
      const rings: Array<[string, number]> = [
        ["#cc0000", 1.00],   // red outer
        ["#ffffff", 0.78],   // white
        ["#cc0000", 0.56],   // red
        ["#ffffff", 0.34],   // white
        ["#cc0000", 0.14],   // red bullseye
      ];
      const r = S / 2 - 2;
      for (const [color, frac] of rings) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(cx, cy, r * frac, 0, Math.PI * 2);
        ctx.fill();
      }
      // Thin black border
      ctx.strokeStyle = "#000";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
      // Ring dividers
      ctx.strokeStyle = "rgba(0,0,0,0.35)";
      ctx.lineWidth = 1.5;
      for (const [, frac] of rings.slice(1)) {
        ctx.beginPath();
        ctx.arc(cx, cy, r * frac, 0, Math.PI * 2);
        ctx.stroke();
      }
      tex.update();

      const mat = new StandardMaterial(`targetMat_${i}`, this.scene);
      mat.diffuseTexture = tex;
      mat.specularColor = new Color3(0.04, 0.04, 0.04);

      const disc = MeshBuilder.CreateDisc(`target_${i}`, {
        radius: TARGET_RADIUS, tessellation: 32,
      }, this.scene);
      disc.position.set(x, y, z);
      disc.rotation.y = Math.PI; // face toward player (-Z direction)
      disc.material = mat;
      disc.isPickable = true;
      this.targets.push(disc);
      this.shadowReceivers.push(disc);

      // Number label above each target
      const numTex = new DynamicTexture(`numTex_${i}`, { width: 64, height: 64 }, this.scene, false);
      const nc = numTex.getContext() as unknown as CanvasRenderingContext2D;
      nc.fillStyle = "rgba(0,0,0,0)";
      nc.fillRect(0, 0, 64, 64);
      nc.fillStyle = "#fff";
      nc.font = "bold 40px monospace";
      nc.textAlign = "center";
      nc.textBaseline = "middle";
      nc.fillText(`${i + 1}`, 32, 32);
      numTex.update();
      numTex.hasAlpha = true;
      const numMat = new StandardMaterial(`numMat_${i}`, this.scene);
      numMat.diffuseTexture = numTex;
      numMat.emissiveColor = new Color3(1, 1, 1);
      numMat.disableLighting = true;
      numMat.backFaceCulling = false;
      const label = MeshBuilder.CreatePlane(`targetLabel_${i}`, { width: 0.35, height: 0.35 }, this.scene);
      label.position.set(x, y + TARGET_RADIUS + 0.25, z);
      label.rotation.y = Math.PI;
      label.material = numMat;
      label.isPickable = false;
    }
  }

  private buildBench() {
    const mat = new StandardMaterial("benchMat", this.scene);
    mat.diffuseColor = new Color3(0.48, 0.34, 0.18);
    mat.specularColor = Color3.Black();

    const top = MeshBuilder.CreateBox("bench", { width: WIDTH - 2, height: 0.07, depth: 0.9 }, this.scene);
    top.position.set(0, 0.92, 1.6);
    top.material = mat;
    this.shadowCasters.push(top);

    for (let i = 0; i < 4; i++) {
      const bx = -WIDTH / 2 + 2 + i * ((WIDTH - 4) / 3);
      const leg = MeshBuilder.CreateBox(`benchLeg_${i}`, { width: 0.1, height: 0.92, depth: 0.9 }, this.scene);
      leg.position.set(bx, 0.46, 1.6);
      leg.material = mat;
    }
  }

  /** Returns true if the mesh name is a target. Flashes it on hit. */
  onBulletHit(meshName: string): boolean {
    if (!meshName.startsWith("target_")) return false;
    const target = this.targets.find(t => t.name === meshName);
    if (!target) return false;
    // Brief scale flash
    target.scaling.setAll(1.1);
    setTimeout(() => target.scaling.setAll(1.0), 100);
    return true;
  }
}
