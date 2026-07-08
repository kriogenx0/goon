import { Scene, Camera, BlackAndWhitePostProcess } from "@babylonjs/core";

export class PostProcessing {
  private bwPass: BlackAndWhitePostProcess | null = null;
  private camera: Camera;

  constructor(_scene: Scene, camera: Camera) {
    this.camera = camera;
  }

  /** Call when the local player dies — applies full greyscale. */
  setGreyscale(enabled: boolean) {
    if (enabled && !this.bwPass) {
      this.bwPass = new BlackAndWhitePostProcess("death_bw", 1.0, this.camera);
    } else if (!enabled && this.bwPass) {
      this.bwPass.dispose();
      this.bwPass = null;
    }
  }
}
