import { Scene, MeshBuilder, StandardMaterial, Color3, Mesh, Vector3, TransformNode, Animation, AbstractMesh } from "@babylonjs/core";
import { PickupSchema, pickupWeaponDef, RARITY_COLORS, Rarity, ATTACHMENTS, AttachmentName } from "goon-shared";
import { AssetManager } from "../scene/AssetManager";
import { ModelHub } from "../scene/ModelHub";
import { WEAPON_MODELS, weaponModelRotation } from "../scene/WeaponModels";

export class Pickup {
  root: TransformNode;
  label: string; // shown in the HUD prompt when player is nearby
  private mesh: Mesh;
  private id: string;
  private bobOffset: number;

  constructor(scene: Scene, schema: PickupSchema, index: number) {
    this.id = schema.id;
    this.bobOffset = index * 0.4;
    this.root = new TransformNode(`pickup_${schema.id}`, scene);
    this.root.position.set(schema.x, schema.y + 0.3, schema.z);

    // Build a human-readable label
    if (schema.kind === "weapon") {
      const def = pickupWeaponDef(schema);
      const tier = schema.rarity ? ` [${schema.rarity}]` : "";
      this.label = def ? `${def.displayName}${tier}` : schema.weaponType;
    } else if (schema.kind === "magazine") {
      this.label = `${schema.weaponType} magazine`;
    } else if (schema.kind === "loose_bullets") {
      this.label = `${schema.quantity} ${schema.weaponType} rounds`;
    } else if (schema.kind === "attachment") {
      const att = ATTACHMENTS[schema.attachment as AttachmentName];
      this.label = att ? `${att.displayName} — ${att.description}` : "Attachment";
    } else if (schema.kind === "healthkit") {
      this.label = `Health Kit (+${schema.quantity})`;
    } else if (schema.kind === "armor") {
      this.label = `Armor (+${schema.quantity})`;
    } else if (schema.kind === "powerup_sprint") {
      this.label = "Double Sprint (30s)";
    } else if (schema.kind === "powerup_firerate") {
      this.label = "Rapid Fire (30s)";
    } else {
      this.label = schema.kind;
    }

    const mat = new StandardMaterial(`pickupMat_${schema.id}`, scene);

    if (schema.kind === "weapon") {
      this.mesh = MeshBuilder.CreateBox(`pickup_mesh_${schema.id}`, { width: 0.5, height: 0.1, depth: 0.18 }, scene);
      // Tint by loot tier so good guns stand out from across the room
      const tierColor = Color3.FromHexString(RARITY_COLORS[(schema.rarity || "common") as Rarity] ?? "#c8c8c8");
      mat.emissiveColor = tierColor.scale(0.6);
      mat.diffuseColor  = tierColor.scale(0.5);
      this.addRarityGlow(scene, tierColor, schema.rarity as Rarity);
    } else if (schema.kind === "magazine") {
      this.mesh = MeshBuilder.CreateBox(`pickup_mesh_${schema.id}`, { width: 0.06, height: 0.14, depth: 0.03 }, scene);
      mat.emissiveColor = new Color3(0.6, 0.6, 0.1);
      mat.diffuseColor  = new Color3(0.5, 0.5, 0.1);
    } else if (schema.kind === "loose_bullets") {
      this.mesh = MeshBuilder.CreateBox(`pickup_mesh_${schema.id}`, { width: 0.06, height: 0.14, depth: 0.03 }, scene);
      mat.emissiveColor = new Color3(0.6, 0.6, 0.1);
      mat.diffuseColor  = new Color3(0.5, 0.5, 0.1);
      this.tryLoadHubProp(scene, "environment/polyhaven/ammo_box.glb", 0.32);
    } else if (schema.kind === "healthkit") {
      this.mesh = MeshBuilder.CreateCylinder(`pickup_mesh_${schema.id}`, { height: 0.20, diameter: 0.14, tessellation: 12 }, scene);
      mat.emissiveColor = new Color3(0.8, 0.1, 0.1);
      mat.diffuseColor  = new Color3(0.7, 0.1, 0.1);
      this.tryLoadHubProp(scene, "environment/polyhaven/medical_box.glb", 0.45);
    } else if (schema.kind === "attachment") {
      this.mesh = MeshBuilder.CreateBox(`pickup_mesh_${schema.id}`, { width: 0.16, height: 0.08, depth: 0.16 }, scene);
      mat.emissiveColor = new Color3(0.2, 0.7, 0.9);
      mat.diffuseColor  = new Color3(0.1, 0.5, 0.7);
    } else if (schema.kind === "armor") {
      this.mesh = MeshBuilder.CreateBox(`pickup_mesh_${schema.id}`, { width: 0.20, height: 0.24, depth: 0.06 }, scene);
      mat.emissiveColor = new Color3(0.1, 0.4, 0.8);
      mat.diffuseColor  = new Color3(0.1, 0.3, 0.7);
    } else if (schema.kind === "powerup_sprint") {
      // Bright cyan star-shaped powerup
      this.mesh = MeshBuilder.CreateSphere(`pickup_mesh_${schema.id}`, { diameter: 0.30, segments: 8 }, scene);
      mat.emissiveColor = new Color3(0.0, 0.8, 1.0);
      mat.diffuseColor  = new Color3(0.0, 0.6, 0.9);
      this.label = "⚡ Double Sprint (30s)";
    } else if (schema.kind === "powerup_firerate") {
      this.mesh = MeshBuilder.CreateSphere(`pickup_mesh_${schema.id}`, { diameter: 0.30, segments: 8 }, scene);
      mat.emissiveColor = new Color3(1.0, 0.4, 0.0);
      mat.diffuseColor  = new Color3(0.9, 0.3, 0.0);
      this.label = "🔥 Rapid Fire (30s)";
    } else if (schema.kind === "powerup_jump") {
      this.mesh = MeshBuilder.CreateSphere(`pickup_mesh_${schema.id}`, { diameter: 0.30, segments: 8 }, scene);
      mat.emissiveColor = new Color3(0.7, 0.0, 1.0);
      mat.diffuseColor  = new Color3(0.5, 0.0, 0.9);
      this.label = "🚀 Super Jump (30s)";
    } else {
      this.mesh = MeshBuilder.CreateSphere(`pickup_mesh_${schema.id}`, { diameter: 0.10, segments: 8 }, scene);
      mat.emissiveColor = new Color3(0.8, 0.5, 0.1);
      mat.diffuseColor  = new Color3(0.7, 0.4, 0.1);
    }

    mat.disableLighting = false;
    this.mesh.material = mat;
    this.mesh.parent = this.root;

    // Slow spin animation
    const anim = new Animation(
      `pickup_spin_${schema.id}`,
      "rotation.y",
      30,
      Animation.ANIMATIONTYPE_FLOAT,
      Animation.ANIMATIONLOOPMODE_CYCLE,
    );
    anim.setKeys([
      { frame: 0, value: 0 },
      { frame: 300, value: Math.PI * 2 },
    ]);
    this.root.animations = [anim];
    scene.beginAnimation(this.root, 0, 300, true);

    // For weapon pickups: try to load the GLTF model and swap it in
    if (schema.kind === "weapon") {
      const def = pickupWeaponDef(schema);
      if (def) this.tryLoadWeaponModel(scene, def.name);
    }
  }

  /** A faint light column over rare-and-better guns so they read at a distance. */
  private addRarityGlow(scene: Scene, color: Color3, rarity: Rarity) {
    if (rarity !== "rare" && rarity !== "epic" && rarity !== "legendary") return;
    const beam = MeshBuilder.CreateCylinder(`pickup_beam_${this.id}`, { height: 2.2, diameter: 0.06, tessellation: 6 }, scene);
    const bm = new StandardMaterial(`pickup_beamMat_${this.id}`, scene);
    bm.emissiveColor = color;
    bm.disableLighting = true;
    bm.alpha = rarity === "rare" ? 0.25 : 0.45;
    beam.material = bm;
    beam.isPickable = false;
    beam.position.y = 1.1;
    beam.parent = this.root;
  }

  private async tryLoadWeaponModel(scene: Scene, weaponName: string) {
    const model = WEAPON_MODELS[weaponName];
    if (model) {
      const inst = await ModelHub.get(scene).instantiate(model.path, {
        rotation: weaponModelRotation(model.path),
        // A little larger than life so guns on the floor are easy to spot.
        fit: { size: model.length * 1.25, axis: "z", anchor: "center" },
      });
      if (inst) {
        if (this.root.isDisposed()) { inst.dispose(); return; }
        this.mesh.setEnabled(false);
        inst.root.parent = this.root;
        return;
      }
    }
    const am = await AssetManager.init(scene);
    const result = await am.loadWeapon(weaponName);
    if (!result || result.meshes.length < 2) return;
    // Hide the placeholder mesh
    this.mesh.setEnabled(false);
    // Clone the real model and attach to root
    result.meshes.forEach((m, i) => {
      if (i === 0) return;
      const clone = m.clone(`wp_clone_${weaponName}_${i}`, this.root);
      if (clone) {
        clone.setEnabled(true);
        clone.scaling.setAll(0.01);
      }
    });
  }

  /** Swap the placeholder for a modelhub prop, fitted to `size` metres. */
  private async tryLoadHubProp(scene: Scene, path: string, size: number) {
    const inst = await ModelHub.get(scene).instantiate(path, { fit: { size, axis: "max", anchor: "center" } });
    if (!inst) return;
    if (this.root.isDisposed()) { inst.dispose(); return; }
    this.mesh.setEnabled(false);
    inst.root.parent = this.root;
  }

  update(time: number) {
    this.root.position.y = 0.4 + Math.sin(time * 1.5 + this.bobOffset) * 0.08;
  }

  dispose() {
    this.root.dispose(false, true);
  }
}
