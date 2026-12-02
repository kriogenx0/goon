import {
  Scene, DirectionalLight, HemisphericLight,
  Vector3, Color3, MeshBuilder, Mesh, AbstractMesh,
} from "@babylonjs/core";
import { CascadedShadowGenerator } from "@babylonjs/core/Lights/Shadows/cascadedShadowGenerator";
import { SkyMaterial } from "@babylonjs/materials/sky";

interface ShadowCasterSource {
  shadowCasters: Mesh[];
}

/** Direction the sunlight travels (from sun toward ground). Mid-afternoon. */
export const SUN_DIRECTION = new Vector3(-0.55, -0.85, 0.40).normalize();

export class Lighting {
  shadowGenerator: CascadedShadowGenerator;
  sun: DirectionalLight;

  constructor(scene: Scene, arenaMap: ShadowCasterSource) {
    // Lighting is authored in linear HDR and tone-mapped (ACES) by the
    // post-process pipeline, so the sun can be bright without clipping and
    // shadowed faces still get real sky fill instead of going pitch black.

    // ── Sky fill ──────────────────────────────────────────────────────────
    const hemi = new HemisphericLight("hemi", new Vector3(0, 1, 0), scene);
    hemi.intensity   = 0.65;
    hemi.diffuse     = new Color3(0.72, 0.82, 1.00); // blue sky from above
    hemi.groundColor = new Color3(0.40, 0.36, 0.30); // warm bounce from the ground
    hemi.specular    = Color3.Black();

    // ── Sun ──────────────────────────────────────────────────────────────
    const sun = new DirectionalLight("sun", SUN_DIRECTION, scene);
    sun.position  = SUN_DIRECTION.scale(-150);
    sun.intensity = 2.1;
    sun.diffuse   = new Color3(1.0, 0.93, 0.80);
    sun.specular  = new Color3(0.9, 0.85, 0.75);
    sun.shadowMinZ = 0;
    sun.shadowMaxZ = 400;
    this.sun = sun;

    // ── Cascaded shadows: sharp up close, still present in the distance ──
    const csm = new CascadedShadowGenerator(2048, sun);
    csm.numCascades = 3;
    csm.lambda = 0.8;
    csm.shadowMaxZ = 140;               // cascades cover the first 140m of view
    csm.cascadeBlendPercentage = 0.08;
    csm.stabilizeCascades = true;
    csm.depthClamp = true;
    csm.usePercentageCloserFiltering = true;
    csm.filteringQuality = CascadedShadowGenerator.QUALITY_MEDIUM;
    csm.bias = 0.004;
    csm.normalBias = 0.02;
    csm.darkness = 0;                   // hemi light provides the fill
    csm.transparencyShadow = true;      // foliage alpha casts dappled shadows
    this.shadowGenerator = csm;

    // Static city geometry is merged into a few large meshes, so every
    // caster can be included cheaply (previously only 20 were, and those
    // were mostly cliffs and sidewalks — buildings cast no shadows at all).
    for (const mesh of arenaMap.shadowCasters) {
      csm.addShadowCaster(mesh, true);
    }

    this.buildSky(scene);

    // ── Atmosphere: fog colour matches the sky's horizon haze ────────────
    scene.ambientColor.set(0.0, 0.0, 0.0);
    scene.clearColor.set(0.73, 0.82, 0.92, 1);
    scene.fogMode    = Scene.FOGMODE_EXP2;
    scene.fogDensity = 0.0032;
    scene.fogColor   = new Color3(0.73, 0.82, 0.92);
  }

  /** Physically based atmospheric-scattering sky, with the sun where the light comes from. */
  private buildSky(scene: Scene) {
    const sky = new SkyMaterial("skyMat", scene);
    sky.backFaceCulling = false;
    sky.useSunPosition = true;
    sky.sunPosition = SUN_DIRECTION.scale(-100);
    sky.luminance = 1.0;
    sky.turbidity = 9;
    sky.rayleigh = 2.2;
    sky.mieCoefficient = 0.004;
    sky.mieDirectionalG = 0.85;
    sky.dithering = true;

    const box = MeshBuilder.CreateBox("skyBox", { size: 1000 }, scene);
    box.material = sky;
    box.infiniteDistance = true;
    box.isPickable = false;
    box.applyFog = false;
    box.renderingGroupId = 0;
  }

  addDynamicShadowCaster(mesh: AbstractMesh) {
    this.shadowGenerator.addShadowCaster(mesh, true);
  }
}
