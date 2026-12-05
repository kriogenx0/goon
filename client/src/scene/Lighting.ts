import {
  Scene, DirectionalLight, HemisphericLight, Vector3, Color3, MeshBuilder, Mesh, AbstractMesh,
  CubeTexture, EquiRectangularCubeTexture, StandardMaterial, Texture, PBRBaseMaterial,
} from "@babylonjs/core";
import { CascadedShadowGenerator } from "@babylonjs/core/Lights/Shadows/cascadedShadowGenerator";
import { quality, QualityProfile } from "./Quality";

interface ShadowCasterSource {
  shadowCasters: Mesh[];
}

/**
 * Direction the sunlight travels (from sun toward ground). It matches the
 * sun in the photographed sky (Poly Haven "Kloofendal 48d Partly Cloudy",
 * sun ≈ 48° above the horizon), so shadows fall away from where the sun is
 * actually visible in the sky.
 */
const SUN_ELEVATION = 48.2 * Math.PI / 180;
const SUN_AZIMUTH = 0.66;  // radians from +X toward +Z: where the sun sits in the HDRI
export const SUN_DIRECTION = new Vector3(
  -Math.cos(SUN_ELEVATION) * Math.cos(SUN_AZIMUTH),
  -Math.sin(SUN_ELEVATION),
  -Math.cos(SUN_ELEVATION) * Math.sin(SUN_AZIMUTH),
).normalize();

/** Linear-space colour of the sky at the horizon; fog fades distant terrain into it. */
export const HORIZON_COLOR = new Color3(0.36, 0.40, 0.48);

export class Lighting {
  shadowGenerator: CascadedShadowGenerator;
  sun: DirectionalLight;

  constructor(scene: Scene, arenaMap: ShadowCasterSource) {
    // Image-based lighting: all ambient/sky light comes from a real HDR sky
    // photograph (prefiltered .env), with the sun clipped out of it so it can
    // be a proper shadow-casting directional light. No flat ambient term.
    const env = CubeTexture.CreateFromPrefilteredData("/assets/textures/sky/sky.env", scene);
    env.rotationY = 0;
    scene.environmentTexture = env;
    scene.environmentIntensity = 1.0;
    scene.ambientColor.set(0, 0, 0);

    // Older Standard (non-PBR) materials — shooting range walls, pickups,
    // dropped weapons — don't read the HDRI, so they get an equivalent sky
    // fill from a hemisphere light that PBR surfaces ignore.
    const legacyFill = new HemisphericLight("legacySkyFill", new Vector3(0, 1, 0), scene);
    legacyFill.intensity = 0.6;
    legacyFill.diffuse = new Color3(0.72, 0.8, 0.95);
    legacyFill.groundColor = new Color3(0.32, 0.3, 0.26);
    legacyFill.specular = Color3.Black();
    const canAffect = legacyFill.canAffectMesh.bind(legacyFill);
    legacyFill.canAffectMesh = (m: AbstractMesh) => !(m.material instanceof PBRBaseMaterial) && canAffect(m);

    // ── Sun: ~5500K afternoon sunlight, about 5× the sky's illuminance ───
    const sun = new DirectionalLight("sun", SUN_DIRECTION, scene);
    sun.position  = SUN_DIRECTION.scale(-150);
    sun.intensity = 2.6;
    sun.diffuse   = new Color3(1.0, 0.94, 0.86);
    sun.specular  = new Color3(1.0, 0.94, 0.86);
    sun.shadowMinZ = 0;
    sun.shadowMaxZ = 400;
    this.sun = sun;

    // ── Cascaded shadows: crisp contact shadows up close, present far away ─
    const csm = new CascadedShadowGenerator(quality.initial.shadowSize, sun);
    csm.lambda = 0.85;
    csm.cascadeBlendPercentage = 0.08;
    csm.stabilizeCascades = true;
    csm.depthClamp = true;
    csm.usePercentageCloserFiltering = true;
    // Soft penumbra that widens with distance from the caster, like real sun shadows
    csm.contactHardeningLightSizeUVRatio = 0.04;
    csm.bias = 0.003;
    csm.normalBias = 0.02;
    csm.darkness = 0;                   // the sky (IBL) provides all the fill
    csm.transparencyShadow = true;      // foliage alpha casts dappled shadows
    this.shadowGenerator = csm;
    this.applyQuality(quality.profile);
    quality.onChange((q) => this.applyQuality(q));

    for (const mesh of arenaMap.shadowCasters) {
      csm.addShadowCaster(mesh, true);
    }

    this.buildSky(scene);

    // ── Aerial perspective: distant land fades into the horizon haze ─────
    scene.clearColor.set(HORIZON_COLOR.r, HORIZON_COLOR.g, HORIZON_COLOR.b, 1);
    scene.fogMode    = Scene.FOGMODE_EXP2;
    scene.fogDensity = 0.0017;
    scene.fogColor   = HORIZON_COLOR.clone();
  }

  /** Photographed sky dome (same HDRI the lighting comes from). */
  private buildSky(scene: Scene) {
    const size = quality.initial.skySize;
    const skyTex = new EquiRectangularCubeTexture("/assets/textures/sky/sky.jpg", scene, size);
    skyTex.coordinatesMode = Texture.SKYBOX_MODE;

    const mat = new StandardMaterial("skyMat", scene);
    mat.backFaceCulling = false;
    mat.reflectionTexture = skyTex;
    mat.disableLighting = true;
    mat.diffuseColor = Color3.Black();
    mat.specularColor = Color3.Black();
    // The JPG is display-referred; lift it so it sits above the scene's
    // midtones after ACES tone mapping, as a real sky does.
    mat.reflectionTexture.level = 1.2;
    mat.fogEnabled = false;

    const box = MeshBuilder.CreateBox("skyBox", { size: 1000 }, scene);
    box.material = mat;
    box.infiniteDistance = true;
    box.isPickable = false;
    box.applyFog = false;
    box.renderingGroupId = 0;
  }

  /** Shadow reach, cascades and filtering for a quality tier (map size is fixed at start). */
  private applyQuality(q: QualityProfile) {
    const csm = this.shadowGenerator;
    if (csm.numCascades !== q.cascades) csm.numCascades = q.cascades;
    csm.shadowMaxZ = q.shadowDistance;
    csm.filteringQuality = q.shadowFilter === "high" ? CascadedShadowGenerator.QUALITY_HIGH
      : q.shadowFilter === "medium" ? CascadedShadowGenerator.QUALITY_MEDIUM
      : CascadedShadowGenerator.QUALITY_LOW;
  }

  addDynamicShadowCaster(mesh: AbstractMesh) {
    this.shadowGenerator.addShadowCaster(mesh, true);
  }
}
