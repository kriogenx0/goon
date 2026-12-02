import {
  Scene, MeshBuilder, Color3, Mesh, Vector3, TransformNode,
  PBRMetallicRoughnessMaterial, AbstractMesh,
} from "@babylonjs/core";
import { WEAPONS, WeaponDef } from "goon-shared";
import { AssetManager } from "../scene/AssetManager";
import { ModelHub } from "../scene/ModelHub";
import { WEAPON_MODELS, weaponModelRotation } from "../scene/WeaponModels";

/** First-person guns are drawn slightly smaller than life so they don't fill the screen. */
const VIEWMODEL_SCALE = 0.8;

export class WeaponMesh {
  root: TransformNode;
  private barrelTip!: TransformNode;
  private loaded = false;
  private disposed = false;

  constructor(private scene: Scene, weaponId: number) {
    const def = WEAPONS.find(w => w.id === weaponId)!;
    this.root = new TransformNode(`weaponMesh_${weaponId}`, scene);
    this.root.position = new Vector3(0.22, -0.20, 0.50);

    // modelhub gun first, then the weapon's own GLTF, then primitives
    this.tryLoadModelHub(def)
      .then(ok => ok ? undefined : this.tryLoadGLTF(def))
      .catch(() => this.buildPrimitive(def));
  }

  private async tryLoadModelHub(def: WeaponDef): Promise<boolean> {
    const model = WEAPON_MODELS[def.name];
    if (!model) return false;
    const inst = await ModelHub.get(this.scene).instantiate(model.path, {
      rotation: weaponModelRotation(model.path),
      fit: { size: model.length * VIEWMODEL_SCALE, axis: "z", anchor: "center" },
    });
    if (!inst) return false;
    if (this.disposed || this.loaded) { inst.dispose(); return true; }

    inst.root.parent = this.root;
    // Keep the viewmodel out of shooting raycasts.
    for (const m of inst.meshes) m.isPickable = false;

    // Muzzle: front of the gun, in the upper part where the barrel is.
    const tip = new TransformNode(`${def.name}_muzzle`, this.scene);
    tip.parent = this.root;
    tip.position.set(0, inst.min.y + (inst.max.y - inst.min.y) * 0.75, inst.max.z);
    this.barrelTip = tip;
    this.loaded = true;
    return true;
  }

  private async tryLoadGLTF(def: WeaponDef) {
    const am = await AssetManager.init(this.scene);
    const result = await am.loadWeapon(def.name);
    if (this.disposed) return;
    if (!result) {
      this.buildPrimitive(def);
      return;
    }

    // Per-model scale overrides — adjust here when a model appears too large/small
    const MODEL_SCALES: Record<string, number> = {
      beretta: 0.06, // 20% → then 30% of that = 6% of original
    };
    const modelScale = MODEL_SCALES[am.resolvedName(def.name)] ?? 1.0;

    result.meshes.forEach((m, i) => {
      if (i === 0) return;
      const clone = m.clone(`${def.name}_clone_${i}`, this.root);
      if (clone) clone.setEnabled(true);
    });

    this.root.scaling.setAll(modelScale);
    this.root.rotation.set(-Math.PI / 2, 0, 0);
    this.barrelTip = this.root;
    this.loaded = true;
  }

  private buildPrimitive(def: WeaponDef) {
    if (this.loaded) return;
    const bodyMat = this.makeMaterial(`wMat_body_${def.id}`, def);
    const detailMat = this.makeDetailMaterial(`wMat_detail_${def.id}`, def);

    // ── Melee: knife silhouette ───────────────────────────────────────────────
    if ((def.category as string) === "melee") {
      // Blade — thin flat box tapering visually
      const blade = MeshBuilder.CreateBox(`wBlade_${def.id}`,
        { width: 0.015, height: 0.025, depth: 0.28 }, this.scene);
      blade.position.set(0, 0.01, 0.10);
      blade.material = bodyMat;
      blade.parent = this.root;
      // Handle — slightly wider, shorter
      const handle = MeshBuilder.CreateBox(`wHandle_${def.id}`,
        { width: 0.025, height: 0.035, depth: 0.12 }, this.scene);
      handle.position.set(0, 0, -0.08);
      handle.material = detailMat;
      handle.parent = this.root;
      // Guard — thin cross-piece
      const guard = MeshBuilder.CreateBox(`wGuard_${def.id}`,
        { width: 0.08, height: 0.012, depth: 0.012 }, this.scene);
      guard.position.set(0, 0, -0.01);
      guard.material = detailMat;
      guard.parent = this.root;
      this.barrelTip = blade;
      return;
    }

    let body: Mesh;
    if (def.primitiveShape === "cylinder") {
      body = MeshBuilder.CreateCylinder(`wBody_${def.id}`, { height: 0.55, diameter: 0.07 }, this.scene);
      body.rotation.x = Math.PI / 2;
    } else if (def.primitiveShape === "sphere") {
      body = MeshBuilder.CreateSphere(`wBody_${def.id}`, { diameter: 0.14 }, this.scene);
    } else {
      body = MeshBuilder.CreateBox(`wBody_${def.id}`, { width: 0.05, height: 0.10, depth: 0.48 }, this.scene);
    }
    body.material = bodyMat;
    body.parent = this.root;

    // Grip
    if (def.category !== "explosive") {
      const grip = MeshBuilder.CreateBox(`wGrip_${def.id}`, { width: 0.04, height: 0.14, depth: 0.06 }, this.scene);
      grip.position.set(0, -0.08, -0.1);
      grip.material = detailMat;
      grip.parent = this.root;
    }

    // Barrel / muzzle
    const barrel = MeshBuilder.CreateCylinder(`wBarrel_${def.id}`, { height: 0.06, diameter: 0.025 }, this.scene);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0, 0.28);
    barrel.material = detailMat;
    barrel.parent = this.root;
    this.barrelTip = barrel;

    // Sci-fi emissive accent
    if (def.category === "scifi") {
      const glow = MeshBuilder.CreateCylinder(`wGlow_${def.id}`, { height: 0.2, diameter: 0.035 }, this.scene);
      glow.rotation.x = Math.PI / 2;
      glow.position.set(0, 0, 0.1);
      const glowMat = new PBRMetallicRoughnessMaterial(`wGlowMat_${def.id}`, this.scene);
      glowMat.emissiveColor = def.ammoType === "laser" ? new Color3(1, 0.1, 0.1) :
                               def.ammoType === "rail"  ? new Color3(0.3, 0.9, 1)  :
                                                          new Color3(0, 0.7, 1);
      glow.material = glowMat;
      glow.parent = this.root;
    }
    this.loaded = true;
  }

  private makeMaterial(name: string, def: WeaponDef): PBRMetallicRoughnessMaterial {
    const mat = new PBRMetallicRoughnessMaterial(name, this.scene);
    // Desert Eagle is white (ivory/pearl finish — distinctive)
    if (def.name === "deserteagle") {
      mat.baseColor = new Color3(0.95, 0.94, 0.92); mat.metallic = 0.85; mat.roughness = 0.18;
      return mat;
    }
    switch (def.category) {
      case "pistol":    mat.baseColor = new Color3(0.15, 0.15, 0.17); mat.metallic = 0.9;  mat.roughness = 0.3;  break;
      case "smg":       mat.baseColor = new Color3(0.18, 0.18, 0.15); mat.metallic = 0.7;  mat.roughness = 0.45; break;
      case "rifle":     mat.baseColor = new Color3(0.12, 0.14, 0.12); mat.metallic = 0.6;  mat.roughness = 0.5;  break;
      case "sniper":    mat.baseColor = new Color3(0.18, 0.17, 0.14); mat.metallic = 0.65; mat.roughness = 0.4;  break;
      case "shotgun":   mat.baseColor = new Color3(0.20, 0.18, 0.13); mat.metallic = 0.4;  mat.roughness = 0.6;  break;
      case "oldschool": mat.baseColor = new Color3(0.35, 0.25, 0.12); mat.metallic = 0.1;  mat.roughness = 0.85; break;
      case "explosive": mat.baseColor = new Color3(0.45, 0.32, 0.10); mat.metallic = 0.2;  mat.roughness = 0.7;  break;
      case "scifi":     mat.baseColor = new Color3(0.08, 0.12, 0.20); mat.metallic = 0.95; mat.roughness = 0.2;  break;
      default:          mat.baseColor = new Color3(0.2,  0.2,  0.2);  mat.metallic = 0.5;  mat.roughness = 0.5;
    }
    return mat;
  }

  private makeDetailMaterial(name: string, _def: WeaponDef): PBRMetallicRoughnessMaterial {
    const mat = new PBRMetallicRoughnessMaterial(name, this.scene);
    mat.baseColor = new Color3(0.08, 0.08, 0.08);
    mat.metallic = 0.95; mat.roughness = 0.2;
    return mat;
  }

  getBarrelWorldPosition(): Vector3 {
    return (this.barrelTip ?? this.root).getAbsolutePosition();
  }

  dispose() {
    this.disposed = true;
    this.root.dispose(false, true);
  }
}
