/**
 * MapLoader — loads Kenney City Kit Industrial GLB buildings and places
 * them at the positions defined in shared/src/map.ts.
 *
 * Each building in the BUILDINGS array is assigned one of the 20 Kenney
 * building variants deterministically by index, so the map looks varied
 * without being random (same every load).
 *
 * Building GLBs live in: client/public/assets/map/buildings/
 */

import { Scene, SceneLoader, AbstractMesh, Vector3, TransformNode } from "@babylonjs/core";
import "@babylonjs/loaders/glTF";
import { BUILDINGS, getTerrainHeight } from "goon-shared";

// Mix of Kenney industrial + residential building variants
const BUILDING_VARIANTS = [
  // Kenney industrial (20)
  "building-a", "building-b", "building-c", "building-d", "building-e",
  "building-f", "building-g", "building-h", "building-i", "building-j",
  "building-k", "building-l", "building-m", "building-n", "building-o",
  "building-p", "building-q", "building-r", "building-s", "building-t",
  // Residential (10)
  "res_residential_buildings_001", "res_residential_buildings_002",
  "res_residential_buildings_003", "res_residential_buildings_004",
  "res_residential_buildings_005", "res_residential_buildings_006",
  "res_residential_buildings_007", "res_residential_buildings_008",
  "res_residential_buildings_009", "res_residential_buildings_010",
  // Sci-Fi (1)
  "scifi_city",
];

// Props scattered at some positions
const PROP_VARIANTS = [
  "chimney-basic", "chimney-medium", "detail-tank",
  "watch_tower", "container", "house_plant",
];
const PROP_BASE_PATH = "/assets/map/props/";

const BASE_PATH = "/assets/map/buildings/";

export class MapLoader {
  private meshCache = new Map<string, AbstractMesh[]>();
  private placedRoots: TransformNode[] = [];

  constructor(private scene: Scene) {}

  /** Load all building GLBs and place them on the map. */
  async loadAll(onShadowCaster?: (mesh: AbstractMesh) => void): Promise<void> {
    // Pre-load all unique variants
    const uniqueVariants = [...new Set([
      ...BUILDING_VARIANTS,
      ...PROP_VARIANTS,
    ])];

    await Promise.all(uniqueVariants.map(v => this.preload(v)));

    // Place buildings
    for (let i = 0; i < BUILDINGS.length; i++) {
      const b = BUILDINGS[i];
      const variant = BUILDING_VARIANTS[i % BUILDING_VARIANTS.length];
      this.place(variant, b.x, b.z, i, b.h, onShadowCaster);
    }
  }

  private async preload(name: string): Promise<void> {
    if (this.meshCache.has(name)) return;
    try {
      const result = await SceneLoader.ImportMeshAsync("", BASE_PATH, `${name}.glb`, this.scene);
      const meshes = result.meshes.filter((_, i) => i > 0); // skip root
      meshes.forEach(m => m.setEnabled(false));
      this.meshCache.set(name, meshes);
    } catch {
      this.meshCache.set(name, []);
    }
  }

  private place(
    variantName: string,
    x: number, z: number,
    idx: number,
    targetHeight: number,
    onShadowCaster?: (mesh: AbstractMesh) => void,
  ) {
    const templates = this.meshCache.get(variantName);
    if (!templates || templates.length === 0) return;

    const groundY = getTerrainHeight(x, z);
    const root = new TransformNode(`mapBuilding_${idx}`, this.scene);
    root.position.set(x, groundY, z);

    // Rotate buildings to face different directions for variety
    root.rotation.y = (idx % 4) * (Math.PI / 2);

    // Scale the Kenney building to roughly match the target height
    // Kenney buildings are typically ~4-8 units tall in their native scale
    // We want them to match the BUILDINGS[i].h definition (~4-12 units)
    // Scale uniformly: target / native (~6)
    const nativeH = 6;
    const scale = targetHeight / nativeH;
    root.scaling.setAll(scale);

    for (const template of templates) {
      const clone = template.clone(`mapBuilding_${idx}_mesh`, root);
      if (clone) {
        clone.setEnabled(true);
        clone.receiveShadows = true;
        onShadowCaster?.(clone);
      }
    }

    this.placedRoots.push(root);
  }

  dispose() {
    for (const root of this.placedRoots) root.dispose(false, true);
    this.placedRoots = [];
    this.meshCache.clear();
  }
}
