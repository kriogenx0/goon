import {
  Scene, Camera, BlackAndWhitePostProcess, DefaultRenderingPipeline,
  ImageProcessingConfiguration, Color4, SSAO2RenderingPipeline,
} from "@babylonjs/core";
import { isHighQuality } from "./Quality";

export class PostProcessing {
  private bwPass: BlackAndWhitePostProcess | null = null;
  private camera: Camera;
  readonly pipeline: DefaultRenderingPipeline;
  readonly ssao: SSAO2RenderingPipeline | null = null;

  constructor(scene: Scene, camera: Camera) {
    this.camera = camera;
    const engine = scene.getEngine();

    // Low tier renders slightly under native resolution on high-DPI screens.
    if (!isHighQuality) engine.setHardwareScalingLevel(Math.max(1, (window.devicePixelRatio || 1) / 1.5));

    // ── Ambient occlusion: darkens creases, corners and contact areas the
    // sky can't reach (under cars, where walls meet the ground, eaves).
    if (isHighQuality && engine.webGLVersion >= 2 && SSAO2RenderingPipeline.IsSupported) {
      const ssao = new SSAO2RenderingPipeline("ssao", scene, { ssaoRatio: 0.5, blurRatio: 1 }, [camera], false);
      ssao.radius = 1.2;
      ssao.totalStrength = 1.1;
      ssao.base = 0.12;
      ssao.samples = 16;
      ssao.maxZ = 120;
      ssao.minZAspect = 0.4;
      ssao.expensiveBlur = true;
      ssao.bilateralSamples = 12;
      this.ssao = ssao;
    }

    // ── Camera response: HDR → ACES film curve, lens and sensor character ─
    const p = new DefaultRenderingPipeline("main", true, scene, [camera]);
    if (engine.webGLVersion >= 2 && isHighQuality) p.samples = 4;  // MSAA on the HDR target
    else p.fxaaEnabled = true;

    p.imageProcessingEnabled = true;
    const ip = p.imageProcessing;
    ip.toneMappingEnabled = true;
    ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
    ip.exposure = 1.05;
    ip.contrast = 1.06;
    // Gentle lens falloff, not a stylised vignette
    ip.vignetteEnabled = true;
    ip.vignetteWeight = 0.9;
    ip.vignetteStretch = 0.6;
    ip.vignetteColor = new Color4(0, 0, 0, 0);
    ip.vignetteBlendMode = ImageProcessingConfiguration.VIGNETTEMODE_MULTIPLY;

    // Highlights (sun glints on cars and glass) bloom a little, like a lens
    p.bloomEnabled = true;
    p.bloomThreshold = 0.9;
    p.bloomWeight = 0.12;
    p.bloomKernel = 64;
    p.bloomScale = 0.5;

    if (isHighQuality) {
      // Fine sensor grain and a hint of lens fringing break up the "clean CG" look
      p.grainEnabled = true;
      p.grain.intensity = 6;
      p.grain.animated = true;
      p.chromaticAberrationEnabled = true;
      p.chromaticAberration.aberrationAmount = 6;
      p.chromaticAberration.radialIntensity = 0.6;
      p.sharpenEnabled = true;
      p.sharpen.edgeAmount = 0.15;
    }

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
