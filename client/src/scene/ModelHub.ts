/**
 * ModelHub — loads models vendored from the shared modelhub repository.
 *
 * Files live in client/public/assets/modelhub/<modelhub path> and are listed in
 * client/modelhub.txt (refresh with `make models`). Refer to a model by its
 * modelhub path, e.g. "weapons/quaternius/Pistol_1.glb".
 *
 * Each file is fetched and parsed once into an AssetContainer; every call to
 * `instantiate` makes an independent copy (own skeleton and animation groups)
 * and can fit it to a real-world size, so callers never hard-code the source
 * file's units or scale.
 */

import {
  Scene, SceneLoader, AssetContainer, TransformNode, AbstractMesh,
  AnimationGroup, Vector3,
} from "@babylonjs/core";
import "@babylonjs/loaders/glTF";

export const MODELHUB_BASE = "/assets/modelhub/";

export interface FitOptions {
  /** Target size in metres along `axis` ("max" = the largest dimension). */
  size: number;
  axis?: "x" | "y" | "z" | "max";
  /**
   * "ground": centre on X/Z and put the lowest point at y = 0 (props, characters).
   * "base":   keep the model's own X/Z origin (e.g. a tree's trunk) and put the lowest point at y = 0.
   * "center": centre on all three axes (held items, pickups).
   * "none":   keep the model's own origin.
   */
  anchor?: "ground" | "base" | "center" | "none";
}

export interface InstantiateOptions {
  parent?: TransformNode | null;
  fit?: FitOptions;
  /** Rotation applied to the model before measuring (radians), e.g. to face a gun along +Z. */
  rotation?: Vector3;
  /** Let the meshes cast/receive shadows etc. Called once per mesh with geometry. */
  onMesh?: (mesh: AbstractMesh) => void;
}

export interface ModelInstance {
  /** Outer node: position/rotate/parent this one. */
  root: TransformNode;
  meshes: AbstractMesh[];
  animationGroups: AnimationGroup[];
  /** Bounds of the fitted model in `root`'s local space. */
  min: Vector3;
  max: Vector3;
  dispose(): void;
}

let uid = 0;

export class ModelHub {
  private static instances = new WeakMap<Scene, ModelHub>();
  private containers = new Map<string, Promise<AssetContainer | null>>();

  private constructor(private scene: Scene) {}

  static get(scene: Scene): ModelHub {
    let hub = ModelHub.instances.get(scene);
    if (!hub) {
      hub = new ModelHub(scene);
      ModelHub.instances.set(scene, hub);
    }
    return hub;
  }

  /** Fetch and parse a model once. Resolves to null if the file is missing or broken. */
  load(path: string): Promise<AssetContainer | null> {
    let p = this.containers.get(path);
    if (!p) {
      const slash = path.lastIndexOf("/");
      const dir = MODELHUB_BASE + path.slice(0, slash + 1);
      const file = path.slice(slash + 1);
      p = SceneLoader.LoadAssetContainerAsync(dir, file, this.scene).catch((e) => {
        console.warn(`[ModelHub] failed to load ${path}:`, e);
        return null;
      });
      this.containers.set(path, p);
    }
    return p;
  }

  /** Start loading several models in the background. */
  preload(paths: string[]): Promise<void> {
    return Promise.all(paths.map(p => this.load(p))).then(() => undefined);
  }

  /** Make a new copy of a model in the scene. Resolves to null if it can't be loaded. */
  async instantiate(path: string, opts: InstantiateOptions = {}): Promise<ModelInstance | null> {
    const container = await this.load(path);
    if (!container) return null;

    const id = uid++;
    const entries = container.instantiateModelsToScene(
      (name) => `${name}_mh${id}`, false, { doNotInstantiate: true },
    );

    // root (fit scale + offset) → pivot (orientation) → glTF __root__ nodes
    const root = new TransformNode(`mh_${path}_${id}`, this.scene);
    const pivot = new TransformNode(`mh_pivot_${id}`, this.scene);
    pivot.parent = root;
    if (opts.rotation) pivot.rotation.copyFrom(opts.rotation);
    for (const n of entries.rootNodes) n.parent = pivot;

    const meshes = root.getChildMeshes(false);
    for (const m of meshes) {
      m.setEnabled(true);
      if (opts.onMesh && m.getTotalVertices() > 0) opts.onMesh(m);
    }

    // Measure in root space while root is still at the world origin.
    root.computeWorldMatrix(true);
    let { min, max } = root.getHierarchyBoundingVectors(true);
    if (opts.fit && isFinite(min.x)) {
      const size = max.subtract(min);
      const axis = opts.fit.axis ?? "max";
      const current = axis === "max" ? Math.max(size.x, size.y, size.z) : size[axis];
      const s = current > 1e-6 ? opts.fit.size / current : 1;
      pivot.scaling.setAll(s);

      const anchor = opts.fit.anchor ?? "center";
      const c = min.add(max).scale(0.5 * s);
      if (anchor === "ground") pivot.position.set(-c.x, -min.y * s, -c.z);
      else if (anchor === "base") pivot.position.set(0, -min.y * s, 0);
      else if (anchor === "center") pivot.position.set(-c.x, -c.y, -c.z);

      min = min.scale(s).add(pivot.position);
      max = max.scale(s).add(pivot.position);
    }

    root.parent = opts.parent ?? null;

    return {
      root,
      meshes,
      animationGroups: entries.animationGroups,
      min, max,
      dispose: () => {
        for (const g of entries.animationGroups) g.dispose();
        for (const s of entries.skeletons) s.dispose();
        root.dispose(false, false);
      },
    };
  }
}
