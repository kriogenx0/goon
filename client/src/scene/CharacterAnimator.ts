/**
 * CharacterAnimator — loads the Kenney characterMedium.glb mesh and
 * retargets the separate idle/run/jump animation GLBs onto it.
 *
 * The Kenney survivor pack ships:
 *   character.glb  — rigged mesh (Root bone, scale=100 in FBX units)
 *   anim_idle.glb  — animation only (Root|Idle, Root|0.Targeting Pose)
 *   anim_run.glb   — animation only (Root|Run)
 *   anim_jump.glb  — animation only (Root|Jump)
 *
 * Usage:
 *   const anim = await CharacterAnimator.load(scene);
 *   const instance = anim.instantiate();   // clone for each player
 *   instance.setState("run");
 *   instance.root.parent = someTransformNode;
 */

import { Scene, SceneLoader, AbstractMesh, AnimationGroup, TransformNode, Skeleton } from "@babylonjs/core";
import "@babylonjs/loaders/glTF";

const BASE = "/assets/players/";

export interface CharacterInstance {
  root: TransformNode;
  setState(state: "idle" | "run" | "jump"): void;
  dispose(): void;
}

export class CharacterAnimator {
  private static _instance: CharacterAnimator | null = null;

  private meshTemplates: AbstractMesh[] = [];
  private animGroups = new Map<string, AnimationGroup>();
  private ready = false;

  private constructor(private scene: Scene) {}

  static async load(scene: Scene): Promise<CharacterAnimator> {
    if (CharacterAnimator._instance?.ready) return CharacterAnimator._instance;
    const ca = new CharacterAnimator(scene);
    CharacterAnimator._instance = ca;
    await ca._init();
    return ca;
  }

  private async _init() {
    try {
      // Load mesh
      const meshResult = await SceneLoader.ImportMeshAsync("", BASE, "character.glb", this.scene);
      meshResult.meshes.forEach(m => m.setEnabled(false));
      this.meshTemplates = meshResult.meshes.filter((_, i) => i > 0);

      // Load animations — Babylon can extract AnimationGroups from animation-only GLBs
      for (const [state, file, animName] of [
        ["idle", "anim_idle.glb", "Root|Idle"],
        ["run",  "anim_run.glb",  "Root|Run"],
        ["jump", "anim_jump.glb", "Root|Jump"],
      ] as [string, string, string][]) {
        try {
          const r = await SceneLoader.ImportMeshAsync("", BASE, file, this.scene);
          // Disable any meshes that came with the animation file
          r.meshes.forEach(m => m.setEnabled(false));
          const ag = r.animationGroups.find(g => g.name === animName)
                  ?? r.animationGroups[0];
          if (ag) {
            ag.stop();
            this.animGroups.set(state, ag);
          }
        } catch { /* animation file unavailable */ }
      }

      this.ready = true;
    } catch (e) {
      console.warn("[CharacterAnimator] Failed to load character:", e);
    }
  }

  /**
   * Clone the character mesh and return a controllable instance.
   * Falls back gracefully if the model isn't loaded.
   */
  instantiate(scene: Scene): CharacterInstance | null {
    if (!this.ready || this.meshTemplates.length === 0) return null;

    const root = new TransformNode("charInst_" + Date.now(), scene);
    root.scaling.setAll(0.01); // Kenney FBX units → metres

    this.meshTemplates.forEach((t, i) => {
      const clone = t.clone(`charMesh_${i}`, root);
      clone?.setEnabled(true);
    });

    let currentAnim: AnimationGroup | null = null;

    const setState = (state: "idle" | "run" | "jump") => {
      const ag = this.animGroups.get(state);
      if (!ag || ag === currentAnim) return;
      currentAnim?.pause();
      currentAnim = ag;
      ag.start(true, 1.0, ag.from, ag.to, false);
    };

    // Start idle by default
    setState("idle");

    return {
      root,
      setState,
      dispose: () => root.dispose(false, true),
    };
  }
}
