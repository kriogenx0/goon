import { Engine, Scene, Color4 } from "@babylonjs/core";

export class SceneManager {
  engine: Engine;
  scene: Scene;

  constructor(canvas: HTMLCanvasElement) {
    this.engine = new Engine(canvas, true, {
      antialias: true,
      adaptToDeviceRatio: true,
      preserveDrawingBuffer: false,
    });
    this.scene = new Scene(this.engine);
    this.scene.clearColor = new Color4(0.05, 0.05, 0.06, 1);
    // Disable default Babylon keyboard/mouse handling — InputManager owns it
    this.scene.actionManager = null as unknown as typeof this.scene.actionManager;
  }
}
