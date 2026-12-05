import {
  Scene, Camera, BlackAndWhitePostProcess, DefaultRenderingPipeline,
  ImageProcessingConfiguration, Color4, SSAO2RenderingPipeline,
} from "@babylonjs/core";
import { quality, QualityProfile } from "./Quality";

export class PostProcessing {
  private bwPass: BlackAndWhitePostProcess | null = null;
  private camera: Camera;
  private scene: Scene;
  readonly pipeline: DefaultRenderingPipeline;
  ssao: SSAO2RenderingPipeline | null = null;

  constructor(scene: Scene, camera: Camera) {
    this.camera = camera;
    this.scene = scene;

    // ── Camera response: HDR → ACES film curve, lens and sensor character ─
    const p = new DefaultRenderingPipeline("main", true, scene, [camera]);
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
    p.bloomScale = 0.5;

    // Fine sensor grain and a hint of lens fringing break up the "clean CG" look
    p.grain.intensity = 6;
    p.grain.animated = true;
    p.chromaticAberration.aberrationAmount = 6;
    p.chromaticAberration.radialIntensity = 0.6;
    p.sharpen.edgeAmount = 0.15;

    this.pipeline = p;
    this.apply(quality.profile);
    quality.onChange((q) => this.apply(q));
  }

  /** Applies a quality tier and the current render resolution; safe to call any time. */
  apply(q: QualityProfile) {
    const engine = this.scene.getEngine();
    engine.setHardwareScalingLevel(1 / quality.pixelRatio);

    const p = this.pipeline;
    const msaa = engine.webGLVersion >= 2 ? q.msaa : 0;
    if (p.samples !== Math.max(1, msaa)) p.samples = Math.max(1, msaa);
    p.fxaaEnabled = msaa === 0;
    if (p.bloomKernel !== q.bloomKernel) p.bloomKernel = q.bloomKernel;
    p.grainEnabled = q.grain;
    p.chromaticAberrationEnabled = q.lensFx;
    p.sharpenEnabled = q.lensFx;
    this.setSSAO(q.ssao);
  }

  /**
   * Ambient occlusion: darkens creases, corners and contact areas the sky
   * can't reach (under cars, where walls meet the ground, eaves). The most
   * expensive pass, so it is built only when a tier wants it.
   */
  private setSSAO(on: boolean) {
    const engine = this.scene.getEngine();
    on = on && engine.webGLVersion >= 2 && SSAO2RenderingPipeline.IsSupported;
    if (on && !this.ssao) {
      const ssao = new SSAO2RenderingPipeline("ssao", this.scene, { ssaoRatio: 0.5, blurRatio: 1 }, [this.camera], false);
      ssao.radius = 1.2;
      ssao.totalStrength = 1.1;
      ssao.base = 0.12;
      ssao.samples = 12;
      ssao.maxZ = 120;
      ssao.minZAspect = 0.4;
      ssao.expensiveBlur = true;
      ssao.bilateralSamples = 8;
      this.ssao = ssao;
    } else if (!on && this.ssao) {
      this.ssao.dispose(false);
      this.ssao = null;
    }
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
