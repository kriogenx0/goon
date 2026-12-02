/**
 * AssetManager — central GLTF/GLB model cache.
 *
 * Most guns now come from modelhub (see WeaponModels.ts and ModelHub.ts); this
 * cache is the fallback for weapons that have no modelhub model yet.
 *
 * Weapon files live in:  client/public/assets/models/weapons/<name>.gltf (or .glb)
 * Character file:        client/public/assets/models/character.glb
 *
 * To add real weapon models (FBX packs):
 *   bash scripts/convert-fbx.sh   (requires Blender or fbx2gltf)
 */

import { Scene, SceneLoader, AbstractMesh, AnimationGroup, Tools } from "@babylonjs/core";
import "@babylonjs/loaders/glTF"; // registers both GLTF and GLB loaders

interface LoadResult {
  meshes: AbstractMesh[];
  animationGroups: AnimationGroup[];
}

export class AssetManager {
  private static instance: AssetManager | null = null;
  private characterCache: LoadResult | null = null;
  private weaponCache = new Map<string, LoadResult | null>(); // null = confirmed missing

  private constructor(private scene: Scene) {}

  static async init(scene: Scene): Promise<AssetManager> {
    if (!AssetManager.instance) {
      AssetManager.instance = new AssetManager(scene);
    }
    return AssetManager.instance;
  }

  /** Load the shared character model. Returns null if file absent. */
  async loadCharacter(): Promise<LoadResult | null> {
    if (this.characterCache !== undefined) return this.characterCache;
    // Try realistic characters first, in order of quality/size
    for (const file of ["aya.glb", "eric.glb", "sophia.glb", "nathan.glb", "character.glb"]) {
      try {
        const result = await SceneLoader.ImportMeshAsync("", "/assets/players/", file, this.scene);
        result.meshes.forEach(m => m.setEnabled(false));
        this.characterCache = { meshes: result.meshes, animationGroups: result.animationGroups };
        console.log(`[AssetManager] Loaded character: ${file}`);
        return this.characterCache;
      } catch { /* try next */ }
    }
    this.characterCache = null;
    return null;
  }

  /**
   * Load a weapon viewmodel. Tries <name>.gltf then <name>.glb.
   * Returns null if neither is present — WeaponMesh falls back to primitives.
   */
  /** Returns the resolved model filename (after overrides) for a weapon name. */
  resolvedName(weaponName: string): string {
    const OVERRIDES: Record<string, string> = {
      glock17: "beretta", colt1911: "beretta", "2011": "beretta",
      deserteagle: "beretta", sig226: "beretta", cz75: "beretta",
      walther: "beretta", sw29: "beretta",
    };
    return OVERRIDES[weaponName] ?? weaponName;
  }

  async loadWeapon(weaponName: string): Promise<LoadResult | null> {
    const resolvedName = this.resolvedName(weaponName);
    if (this.weaponCache.has(resolvedName)) return this.weaponCache.get(resolvedName)!;

    for (const ext of ["gltf", "glb"]) {
      try {
        const result = await SceneLoader.ImportMeshAsync(
          "", "/assets/models/weapons/", `${resolvedName}.${ext}`, this.scene,
        );
        result.meshes.forEach(m => m.setEnabled(false));
        const cached: LoadResult = { meshes: result.meshes, animationGroups: result.animationGroups };
        this.weaponCache.set(resolvedName, cached);
        return cached;
      } catch { /* try next extension */ }
    }
    this.weaponCache.set(resolvedName, null);
    return null;
  }
}
