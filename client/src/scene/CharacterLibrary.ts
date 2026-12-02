import { Scene, TransformNode, AnimationGroup } from "@babylonjs/core";
import { ModelHub } from "./ModelHub";

/** Player character from modelhub: rigged survivor with Idle, Walk, Run and Jump clips. */
const CHAR_PATH = "characters/survivor/Survivor.glb";
const CHAR_HEIGHT = 1.78; // metres

export type CharacterAnim = "Idle" | "Walk" | "Run" | "Jump";

/** A placed character. `root` has its feet at y = 0 and faces +Z. */
export interface CharacterHandle {
  root: TransformNode;
  play(anim: CharacterAnim): void;
}

export class CharacterLibrary {
  private static _inst: CharacterLibrary | null = null;
  private _loadCount = 0;

  private constructor(private scene: Scene) {}

  static get(scene: Scene): CharacterLibrary {
    if (!CharacterLibrary._inst) CharacterLibrary._inst = new CharacterLibrary(scene);
    return CharacterLibrary._inst;
  }

  /** Starts the download early; the model is parsed once and copied per player. */
  waitReady(): Promise<void> { return ModelHub.get(this.scene).preload([CHAR_PATH]); }
  get count(): number { return 1; }

  async instantiate(scene: Scene, _charIndex: number, parent: TransformNode): Promise<CharacterHandle | null> {
    const uid = this._loadCount++;
    const inst = await ModelHub.get(scene).instantiate(CHAR_PATH, {
      parent,
      fit: { size: CHAR_HEIGHT, axis: "y", anchor: "ground" },
    });
    if (!inst) {
      console.error(`[CharacterLibrary] Load failed for player ${uid}`);
      return null;
    }
    inst.root.name = `charRoot_${uid}`;

    const anims = new Map<string, AnimationGroup>();
    for (const g of inst.animationGroups) {
      g.stop();
      // Names come back suffixed by the instancing (e.g. "Idle_mh3").
      const base = g.name.replace(/_mh\d+$/, "");
      anims.set(base, g);
    }
    let current: AnimationGroup | null = null;
    const play = (anim: CharacterAnim) => {
      const g = anims.get(anim);
      if (!g || g === current) return;
      current?.stop();
      current = g;
      g.start(anim !== "Jump", 1.0);
    };
    play("Idle");

    return { root: inst.root, play };
  }
}

/** Stable numeric hash of a string (0–65535). */
export function hashString(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) & 0xffff;
  return h;
}
