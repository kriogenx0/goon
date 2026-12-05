import type { Scene } from "@babylonjs/core";

/**
 * Full-screen loader shown from the moment a mode is picked until the world is
 * ready to play: physics initialised, map and models loaded, textures decoded
 * and shaders compiled. index.html shows the #loader element straight away
 * (before the game bundle runs); this class drives its bar and text and
 * removes it when everything has settled.
 *
 * Progress comes from two sources: fixed boot stages (physics, building the
 * map) and the scene's own loading work, counted from Babylon's pending-data
 * list (every glTF/file load) plus every texture that is not ready yet.
 */
export class LoadingScreen {
  private readonly root = document.getElementById("loader");
  private readonly bar = document.getElementById("loaderBar");
  private readonly label = document.getElementById("loaderStatus");
  private readonly pct = document.getElementById("loaderPct");

  /** Displayed progress (0..1); never goes backwards. */
  private shown = 0;
  /** Lower and upper bound of the current stage on the bar. */
  private stageFrom = 0;
  private stageTo = 0;
  private scene: Scene | null = null;
  private filesAdded = 0;
  private filesDone = 0;
  private tasks: Promise<unknown>[] = [];
  private finished = false;

  /** A stage that covers [from, to] of the bar, filled by scene loading work. */
  stage(text: string, from: number, to: number) {
    this.stageFrom = from;
    this.stageTo = to;
    this.setText(text);
    this.render(from);
  }

  /** Count every file load the scene starts (glTF models, .env, etc). */
  watchScene(scene: Scene) {
    this.scene = scene;
    const add = scene.addPendingData.bind(scene);
    const remove = scene.removePendingData.bind(scene);
    scene.addPendingData = (data: unknown) => { this.filesAdded++; add(data); };
    scene.removePendingData = (data: unknown) => { this.filesDone++; remove(data); };
  }

  /** Work that must finish before the game is shown. Failures don't block. */
  track(p: Promise<unknown>) {
    this.tasks.push(p.catch(() => {}));
  }

  /**
   * Resolve once every tracked task is done and the scene is fully ready,
   * updating the bar each frame while waiting. Gives up after `timeoutMs` so a
   * stuck asset can never trap the player behind the loader.
   */
  async waitUntilReady(timeoutMs = 90_000): Promise<void> {
    const scene = this.scene;
    const started = performance.now();
    let tasksDone = false;
    void Promise.all(this.tasks).then(() => { tasksDone = true; });

    await new Promise<void>((resolve) => {
      let settledFrames = 0;
      const SETTLE_FRAMES = 5;
      const tick = () => {
        const { done, total } = this.counts();
        const loaded = tasksDone && done === total;
        const ready = loaded && (!scene || scene.isReady(true));
        // Require a few consecutive ready frames: async loaders often queue the
        // next model a frame after the previous one finishes, and the first
        // frames that draw everything are where the GPU compiles shaders.
        settledFrames = ready ? settledFrames + 1 : 0;
        if (!loaded) {
          this.render(this.stageFrom + (this.stageTo - this.stageFrom) * (total > 0 ? done / total : 1));
        } else {
          this.setText("Compiling shaders…");
          this.render(this.stageTo + (1 - this.stageTo) * (settledFrames / SETTLE_FRAMES) * 0.9);
        }
        if (settledFrames >= SETTLE_FRAMES || performance.now() - started > timeoutMs) {
          if (settledFrames < SETTLE_FRAMES) console.warn("Loader timed out — showing the game anyway");
          resolve();
          return;
        }
        requestAnimationFrame(tick);
      };
      tick();
    });
  }

  /** Fill the bar, fade out and remove the loader. */
  finish() {
    if (this.finished || !this.root) return;
    this.finished = true;
    this.setText("Ready");
    this.render(1);
    this.root.classList.add("done");
    document.body.classList.remove("loading");
    setTimeout(() => this.root?.remove(), 600);
  }

  /** Show a failure on the loader instead of leaving it spinning. */
  fail(err: unknown) {
    if (!this.root) return;
    this.root.classList.add("failed");
    this.setText(`Couldn't load the game: ${err instanceof Error ? err.message : String(err)}`);
  }

  private counts() {
    let done = this.filesDone;
    let total = this.filesAdded;
    if (this.scene) {
      for (const t of this.scene.textures) {
        total++;
        if (t.isReady()) done++;
      }
    }
    return { done: Math.min(done, total), total };
  }

  private setText(text: string) {
    if (this.label && this.label.textContent !== text) this.label.textContent = text;
  }

  private render(p: number) {
    this.shown = Math.max(this.shown, Math.min(1, p));
    const pc = Math.floor(this.shown * 100);
    if (this.bar) this.bar.style.transform = `scaleX(${this.shown})`;
    if (this.pct) this.pct.textContent = `${pc}%`;
    this.root?.setAttribute("aria-valuenow", String(pc));
  }
}
