import {
  Scene, MeshBuilder, PBRMetallicRoughnessMaterial, Color3,
  Mesh, TransformNode,
  StandardMaterial, DynamicTexture,
} from "@babylonjs/core";
import { CharacterLibrary, CharacterHandle, hashString } from "../scene/CharacterLibrary";
import { WEAPONS } from "goon-shared";
import { ModelHub } from "../scene/ModelHub";
import { WEAPON_MODELS, weaponModelRotation } from "../scene/WeaponModels";

export class RemotePlayer {
  root: TransformNode;
  body: Mesh;  // fallback body mesh — exposed for shadow caster
  private head: Mesh;
  private leftArm: Mesh;
  private rightArm: Mesh;
  private character: CharacterHandle | null = null;
  private prevX = 0;
  private prevZ = 0;
  private weaponRoot: TransformNode | null = null; // holds the carried weapon mesh
  private currentWeaponSlot = -1;

  private posBuffer: Array<{ x: number; y: number; z: number; rotY: number; t: number }> = [];
  private prevRenderTime = -1;

  constructor(private scene: Scene, public sessionId: string) {
    this.root = new TransformNode(`rp_${sessionId}`, scene);

    // Build the procedural fallback character first (always available)
    const hue = (sessionId.charCodeAt(0) ?? 0) / 255;
    const bodyMat = new PBRMetallicRoughnessMaterial(`rpBodyMat_${sessionId}`, scene);
    bodyMat.baseColor = new Color3(0.15 + hue * 0.4, 0.20 + (1 - hue) * 0.3, 0.25);
    bodyMat.metallic = 0; bodyMat.roughness = 0.8;

    const skinMat = new PBRMetallicRoughnessMaterial(`rpSkinMat_${sessionId}`, scene);
    skinMat.baseColor = new Color3(0.80, 0.65, 0.52);
    skinMat.metallic = 0; skinMat.roughness = 0.9;

    const pantsMat = new PBRMetallicRoughnessMaterial(`rpPantsMat_${sessionId}`, scene);
    pantsMat.baseColor = new Color3(0.20, 0.22, 0.28);
    pantsMat.metallic = 0; pantsMat.roughness = 0.85;

    this.body = MeshBuilder.CreateCylinder(`rp_torso_${sessionId}`, {
      height: 0.80, diameterTop: 0.40, diameterBottom: 0.38, tessellation: 10,
    }, scene);
    this.body.position.y = 1.15; this.body.material = bodyMat; this.body.parent = this.root;

    const hips = MeshBuilder.CreateCylinder(`rp_hips_${sessionId}`, { height: 0.28, diameter: 0.42, tessellation: 10 }, scene);
    hips.position.y = 0.72; hips.material = pantsMat; hips.parent = this.root;

    for (const [side, ox] of [["L", -0.12], ["R", 0.12]] as [string, number][]) {
      for (const [seg, cy, diam] of [["U", 0.42, 0.16], ["L", 0.06, 0.12]] as [string, number, number][]) {
        const leg = MeshBuilder.CreateCylinder(`rp_leg${seg}_${side}_${sessionId}`, { height: 0.46, diameter: diam, tessellation: 8 }, scene);
        leg.position.set(ox, cy, 0); leg.material = pantsMat; leg.parent = this.root;
      }
      const foot = MeshBuilder.CreateBox(`rp_foot_${side}_${sessionId}`, { width: 0.14, height: 0.08, depth: 0.22 }, scene);
      foot.position.set(ox, -0.16, 0.04); foot.material = pantsMat; foot.parent = this.root;
    }

    const neck = MeshBuilder.CreateCylinder(`rp_neck_${sessionId}`, { height: 0.14, diameter: 0.14, tessellation: 8 }, scene);
    neck.position.y = 1.62; neck.material = skinMat; neck.parent = this.root;

    this.head = MeshBuilder.CreateSphere(`rp_head_${sessionId}`, { diameter: 0.30, segments: 8 }, scene);
    this.head.position.y = 1.82; this.head.material = skinMat; this.head.parent = this.root;

    this.rightArm = MeshBuilder.CreateCylinder(`rp_armR_${sessionId}`, { height: 0.56, diameter: 0.10, tessellation: 7 }, scene);
    this.rightArm.position.set(0.28, 1.10, 0); this.rightArm.rotation.z = 0.3;
    this.rightArm.material = bodyMat; this.rightArm.parent = this.root;

    this.leftArm = MeshBuilder.CreateCylinder(`rp_armL_${sessionId}`, { height: 0.56, diameter: 0.10, tessellation: 7 }, scene);
    this.leftArm.position.set(-0.28, 1.10, 0); this.leftArm.rotation.z = -0.3;
    this.leftArm.material = bodyMat; this.leftArm.parent = this.root;

    // Hide fallback primitives immediately — Sophia will appear once loaded.
    // If the load fails the catch handler re-enables them.
    this.body.setEnabled(false);
    this.head.setEnabled(false);
    this.leftArm.setEnabled(false);
    this.rightArm.setEnabled(false);

    this.loadGLTF(scene, sessionId).catch((e) => {
      console.warn("[RemotePlayer] loadGLTF failed for", sessionId.slice(0,8), e);
      // Re-show primitives as fallback
      this.body.setEnabled(true);
      this.head.setEnabled(true);
      this.leftArm.setEnabled(true);
      this.rightArm.setEnabled(true);
    });
  }

  private async loadGLTF(scene: Scene, sessionId: string) {
    const lib = CharacterLibrary.get(scene);
    await lib.waitReady();
    if (lib.count === 0) return;

    const charIndex = hashString(sessionId) % lib.count;
    const character = await lib.instantiate(scene, charIndex, this.root);
    if (!character) throw new Error("instantiate returned null"); // triggers catch → re-enable fallback

    this.character = character;
  }

  receiveState(x: number, y: number, z: number, rotY: number, now: number) {
    // Keep a longer buffer (5 entries) for smoother interpolation at higher render rates
    if (this.posBuffer.length >= 5) this.posBuffer.shift();
    this.posBuffer.push({ x, y, z, rotY, t: now });
  }

  update(renderTime: number) {
    if (this.isDead || this.posBuffer.length === 0) return;

    const dt = this.prevRenderTime < 0 ? 1 / 60 : Math.min(renderTime - this.prevRenderTime, 0.1);
    this.prevRenderTime = renderTime;

    if (this.posBuffer.length === 1) {
      // Lerp current display toward the only known position
      const s = this.posBuffer[0];
      const lerpSpeed = Math.min(1, dt * 21);
      this.root.position.x += (s.x - this.root.position.x) * lerpSpeed;
      this.root.position.y += ((s.y - 0.9) - this.root.position.y) * lerpSpeed;
      this.root.position.z += (s.z - this.root.position.z) * lerpSpeed;
      this.root.rotation.y = s.rotY;
      return;
    }

    const older = this.posBuffer[this.posBuffer.length - 2];
    const newer = this.posBuffer[this.posBuffer.length - 1];
    const duration = newer.t - older.t;
    if (duration <= 0) return;

    // Clamp t to [0,1] — no extrapolation, use lerp to target instead
    const t = Math.max(0, Math.min(1.0, (renderTime - older.t) / duration));

    const targetX = older.x + (newer.x - older.x) * t;
    const targetY = older.y - 0.9 + (newer.y - older.y) * t;
    const targetZ = older.z + (newer.z - older.z) * t;

    // Smooth lerp toward interpolated target — eliminates micro-jitter from packet timing
    const lerpSpeed = Math.min(1, dt * 26); // 0.35/frame @ 60fps → speed ≈ 26/s
    this.root.position.x += (targetX - this.root.position.x) * lerpSpeed;
    this.root.position.y += (targetY - this.root.position.y) * lerpSpeed;
    this.root.position.z += (targetZ - this.root.position.z) * lerpSpeed;
    let dyaw = newer.rotY - older.rotY;
    if (dyaw > Math.PI) dyaw -= Math.PI * 2;
    if (dyaw < -Math.PI) dyaw += Math.PI * 2;
    this.root.rotation.y = older.rotY + dyaw * Math.min(1, t);

    // Drive character animation based on how fast the player is moving
    if (this.character && dt > 0) {
      const speed = Math.hypot(this.root.position.x - this.prevX, this.root.position.z - this.prevZ) / dt;
      this.character.play(speed > 4 ? "Run" : speed > 0.6 ? "Walk" : "Idle");
    }
    this.prevX = this.root.position.x;
    this.prevZ = this.root.position.z;
  }

  /** Call whenever the server reports an activeWeaponSlot change. */
  setWeaponSlot(slotId: number, scene: Scene) {
    if (slotId === this.currentWeaponSlot) return;
    this.currentWeaponSlot = slotId;

    // Remove old weapon mesh
    this.weaponRoot?.dispose(false, true);
    this.weaponRoot = null;

    const def = WEAPONS.find(w => w.id === slotId);
    if (!def) return;

    // Build a small weapon mesh parented to the right hand position
    const wr = new TransformNode(`rp_weapon_${this.root.name}`, scene);
    wr.parent = this.root;
    // Position: right hand (at arm height, slightly forward)
    wr.position.set(0.28, 0.95, 0.35);
    wr.rotation.set(0, 0, 0);

    const mat = new StandardMaterial(`rp_wmat_${this.root.name}`, scene);
    mat.diffuseColor = this.weaponColour(def.category ?? "rifle");
    mat.specularColor = Color3.Black();

    const body = MeshBuilder.CreateBox(`rp_wbody_${this.root.name}`,
      { width: 0.04, height: 0.08, depth: 0.38 }, scene);
    body.material = mat;
    body.parent = wr;
    this.weaponRoot = wr;

    // Swap the box for the real gun once its modelhub model is loaded.
    const model = WEAPON_MODELS[def.name];
    if (model) {
      ModelHub.get(scene).instantiate(model.path, {
        rotation: weaponModelRotation(model.path),
        fit: { size: model.length, axis: "z", anchor: "center" },
      }).then(inst => {
        if (!inst) return;
        if (this.weaponRoot !== wr || wr.isDisposed()) { inst.dispose(); return; }
        body.setEnabled(false);
        inst.root.parent = wr;
      });
    }
  }

  private weaponColour(category: string): Color3 {
    switch (category) {
      case "pistol":   return new Color3(0.18, 0.18, 0.20);
      case "smg":      return new Color3(0.22, 0.22, 0.18);
      case "rifle":    return new Color3(0.15, 0.17, 0.15);
      case "sniper":   return new Color3(0.20, 0.18, 0.14);
      case "shotgun":  return new Color3(0.25, 0.20, 0.12);
      case "scifi":    return new Color3(0.08, 0.18, 0.32);
      default:         return new Color3(0.20, 0.20, 0.20);
    }
  }

  private bloodDecal: Mesh | null = null;
  isDead = false;

  /** Call when the server marks this player as dead. Lays the body flat and shows a blood pool. */
  setDead(scene: Scene) {
    if (this.isDead) return;
    this.isDead = true;

    // Tip body sideways (left or right randomly based on session id)
    const fallDir = this.sessionId.charCodeAt(0) % 2 === 0 ? 1 : -1;
    this.root.rotation.z = fallDir * Math.PI / 2;
    this.root.position.y = 0.15;

    // Blood pool — dark red decal disc on the ground
    const blood = MeshBuilder.CreateDisc(`blood_${this.root.name}`, { radius: 0.5, tessellation: 14 }, scene);
    blood.rotation.x = Math.PI / 2;
    blood.position.copyFrom(this.root.position);
    blood.position.y = 0.02;
    blood.isPickable = false;

    const mat = new StandardMaterial(`bloodMat_${this.root.name}`, scene);
    mat.diffuseColor = new Color3(0.35, 0.0, 0.0);
    mat.specularColor = Color3.Black();
    blood.material = mat;

    this.bloodDecal = blood;
  }

  dispose() {
    this.bloodDecal?.dispose();
    this.weaponRoot?.dispose(false, true);
    this.root.dispose(false, true);
  }
}
