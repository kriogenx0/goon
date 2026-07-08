import { Scene, SceneLoader, TransformNode } from "@babylonjs/core";
import "@babylonjs/loaders/glTF";

const BASE      = "/assets/players/";
const CHAR_FILE = "sophia.glb";
const SCALE     = 1.0;

export class CharacterLibrary {
  private static _inst: CharacterLibrary | null = null;

  // Serialise all loads so Babylon never processes the same GLB concurrently.
  // The browser caches the HTTP response so only the first fetch hits the network.
  private _queue: Promise<TransformNode | null> = Promise.resolve(null);
  private _loadCount = 0;

  private constructor(private scene: Scene) {}

  static get(scene: Scene): CharacterLibrary {
    if (!CharacterLibrary._inst) CharacterLibrary._inst = new CharacterLibrary(scene);
    return CharacterLibrary._inst;
  }

  waitReady(): Promise<void> { return Promise.resolve(); }
  get count(): number { return 1; }

  instantiate(scene: Scene, _charIndex: number, parent: TransformNode): Promise<TransformNode | null> {
    // Chain each load onto the previous one so they run sequentially.
    // The HTTP response is cached after the first fetch, so subsequent loads
    // just parse from cache — fast enough (typically <50ms each).
    const uid = this._loadCount++;
    this._queue = this._queue.then(() => this._doLoad(scene, uid, parent));
    return this._queue;
  }

  private async _doLoad(scene: Scene, uid: number, parent: TransformNode): Promise<TransformNode | null> {
    try {
      const r = await SceneLoader.ImportMeshAsync("", BASE, CHAR_FILE, scene);

      const root = new TransformNode(`charRoot_${uid}`, scene);
      root.scaling.setAll(SCALE);
      root.parent = parent;

      // meshes[0] is the Babylon __root__ node — parent of the entire hierarchy.
      // Parenting it moves bones + mesh together.
      if (r.meshes[0]) r.meshes[0].parent = root;

      // Ensure all meshes are visible
      r.meshes.forEach(m => m.setEnabled(true));

      return root;
    } catch (e) {
      console.error(`[CharacterLibrary] Load failed for player ${uid}:`, e);
      return null;
    }
  }
}

/** Stable numeric hash of a string (0–65535). */
export function hashString(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) & 0xffff;
  return h;
}
