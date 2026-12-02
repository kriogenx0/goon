import {
  Scene, Camera, BlackAndWhitePostProcess, DefaultRenderingPipeline,
  ImageProcessingConfiguration, Color4,
} from "@babylonjs/core";

export class PostProcessing {
  private bwPass: BlackAndWhitePostProcess | null = null;
  private camera: Camera;
  readonly pipeline: DefaultRenderingPipeline;

  constructor(scene: Scene, camera: Camera) {
    this.camera = camera;

    // HDR pipeline: tone mapping + anti-aliasing + a touch of bloom.
    const p = new DefaultRenderingPipeline("main", true, scene, [camera]);
    const engine = scene.getEngine();
    if (engine.webGLVersion >= 2) {
      p.samples = 4;              // MSAA on the HDR target
    } else {
      p.fxaaEnabled = true;
    }

    p.imageProcessingEnabled = true;
    const ip = p.imageProcessing;
    ip.toneMappingEnabled = true;
    ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
    ip.exposure = 1.2;
    ip.contrast = 1.12;
    ip.vignetteEnabled = true;
    ip.vignetteWeight = 1.6;
    ip.vignetteStretch = 0.4;
    ip.vignetteColor = new Color4(0, 0, 0, 0);
    ip.vignetteBlendMode = ImageProcessingConfiguration.VIGNETTEMODE_MULTIPLY;

    p.bloomEnabled = true;
    p.bloomThreshold = 0.85;
    p.bloomWeight = 0.18;
    p.bloomKernel = 48;
    p.bloomScale = 0.5;

    this.pipeline = p;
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
