/**
 * Surfaces — photographic PBR materials for the map, built from CC0 Poly
 * Haven texture sets in /assets/textures (see ATTRIBUTIONS.md there).
 *
 * Every set has albedo (sRGB), an OpenGL normal map and a packed ARM map
 * (R = ambient occlusion, G = roughness, B = metalness).
 *
 * Map meshes carry world-space UVs measured in texture tiles, so a texture
 * keeps its real-world size on every wall and road. A small material plugin
 * hides the tiling: it re-samples the albedo at a much larger scale and
 * modulates the detail by it, adds low-frequency world-space brightness
 * noise (sun-bleaching, damp patches, dirt) and can blend in a second
 * texture by a noise mask (grass ↔ bare earth).
 */
import {
  Scene, PBRMaterial, Texture, Color3, Material, MaterialPluginBase,
  MaterialDefines, AbstractMesh, UniformBuffer, Nullable, SubMesh, BaseTexture,
} from "@babylonjs/core";

const BASE = "/assets/textures/";

export interface SurfaceOptions {
  /** Texture set folder in /assets/textures. */
  set: string;
  /** Tint multiplied into the albedo. */
  tint?: Color3;
  /** Scale of the macro re-sample relative to the detail UVs (smaller = larger features). */
  macroScale?: number;
  /** How strongly the macro sample modulates the detail (0 = off). */
  macroStrength?: number;
  /** World-space brightness noise amplitude (0 = off). */
  noise?: number;
  /** World-space wavelength of that noise in metres. */
  noiseSize?: number;
  /** Second texture set blended in by a world-space noise mask. */
  blendSet?: string;
  /** Fraction of the surface covered by the blend set (0..1). */
  blendCover?: number;
  /** Normal map strength. */
  bump?: number;
  /** Multiplier for the roughness read from the ARM map. */
  roughness?: number;
  /** Force metalness (otherwise read from the ARM map). */
  metallic?: number;
  /** Environment (IBL) reflection strength for this surface. */
  envIntensity?: number;
}

const texCache = new Map<string, Texture>();
function tex(scene: Scene, url: string, srgb: boolean): Texture {
  const key = url;
  let t = texCache.get(key);
  if (!t) {
    t = new Texture(url, scene, false, true, Texture.TRILINEAR_SAMPLINGMODE);
    t.gammaSpace = srgb;
    t.wrapU = Texture.WRAP_ADDRESSMODE;
    t.wrapV = Texture.WRAP_ADDRESSMODE;
    // Ground-level surfaces are seen at grazing angles.
    t.anisotropicFilteringLevel = 8;
    texCache.set(key, t);
  }
  return t;
}

/** Shader plugin that breaks up visible texture repetition. */
class AntiTilePlugin extends MaterialPluginBase {
  blendTexture: Nullable<BaseTexture> = null;

  constructor(material: Material, private o: Required<Pick<SurfaceOptions,
    "macroScale" | "macroStrength" | "noise" | "noiseSize" | "blendCover">>) {
    super(material, "AntiTile", 210, { ANTITILE: false, ANTITILE_BLEND: false });
    this._enable(true);
  }

  getClassName() { return "AntiTilePlugin"; }
  isCompatible() { return true; }

  prepareDefines(defines: MaterialDefines) {
    defines["ANTITILE"] = true;
    defines["ANTITILE_BLEND"] = !!this.blendTexture;
  }

  getSamplers(samplers: string[]) { samplers.push("antiTileBlendSampler"); }

  getUniforms() {
    return {
      ubo: [{ name: "antiTileParams", size: 4, type: "vec4" }, { name: "antiTileParams2", size: 4, type: "vec4" }],
      fragment: "uniform vec4 antiTileParams;\nuniform vec4 antiTileParams2;",
    };
  }

  bindForSubMesh(ubo: UniformBuffer, _scene: Scene, _engine: unknown, _subMesh: SubMesh) {
    ubo.updateFloat4("antiTileParams", this.o.macroScale, this.o.macroStrength, this.o.noise, 1 / this.o.noiseSize);
    ubo.updateFloat4("antiTileParams2", this.o.blendCover, 0, 0, 0);
    if (this.blendTexture) ubo.setTexture("antiTileBlendSampler", this.blendTexture);
  }

  getActiveTextures(active: BaseTexture[]) { if (this.blendTexture) active.push(this.blendTexture); }
  hasTexture(t: BaseTexture) { return t === this.blendTexture; }

  getCustomCode(shaderType: string) {
    if (shaderType !== "fragment") return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `
#ifdef ANTITILE
#ifdef ANTITILE_BLEND
uniform sampler2D antiTileBlendSampler;
#endif
float atHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float atNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(atHash(i), atHash(i + vec2(1.0, 0.0)), f.x),
             mix(atHash(i + vec2(0.0, 1.0)), atHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float atFbm(vec2 p) { return atNoise(p) * 0.55 + atNoise(p * 2.13 + 7.1) * 0.3 + atNoise(p * 4.7 + 3.3) * 0.15; }
#endif
`,
      CUSTOM_FRAGMENT_UPDATE_ALPHA: `
#if defined(ANTITILE) && defined(ALBEDO)
{
  // World position projected on the surface's dominant plane.
  vec3 an = abs(normalW);
  vec2 wp = an.y > max(an.x, an.z) ? vPositionW.xz : (an.x > an.z ? vPositionW.zy : vPositionW.xy);
  float n = atFbm(wp * antiTileParams.w);
  vec3 detailAvg = toLinearSpace(texture2D(albedoSampler, vAlbedoUV, 12.0).rgb);
#ifdef ANTITILE_BLEND
  // Patchy second material: sharpened noise mask, broken up by the detail texture.
  float cover = antiTileParams2.x;
  float m = smoothstep(1.0 - cover - 0.08, 1.0 - cover + 0.08, atFbm(wp * antiTileParams.w * 1.7 + 11.0) + (albedoTexture.g - 0.4) * 0.25);
  // Swap the detail texture for the other one while keeping tints and vertex colours.
  vec3 other = toLinearSpace(texture2D(antiTileBlendSampler, vAlbedoUV * 0.8).rgb);
  surfaceAlbedo = mix(surfaceAlbedo, surfaceAlbedo * clamp(other / max(toLinearSpace(albedoTexture.rgb), vec3(0.03)), 0.0, 4.0), m);
#endif
  vec3 macro = toLinearSpace(texture2D(albedoSampler, vAlbedoUV * antiTileParams.x + vec2(0.37, 0.61)).rgb);
  surfaceAlbedo *= mix(vec3(1.0), clamp(macro / max(detailAvg, vec3(0.02)), 0.4, 1.8), antiTileParams.y);
  surfaceAlbedo *= 1.0 + (n - 0.5) * 2.0 * antiTileParams.z;
}
#endif
`,
    };
  }
}

const matCache = new Map<string, PBRMaterial>();

/** Creates (or returns the cached) PBR material for a surface. */
export function surface(scene: Scene, name: string, opts: SurfaceOptions): PBRMaterial {
  const cached = matCache.get(name);
  if (cached && cached.getScene() === scene) return cached;

  const m = new PBRMaterial(name, scene);
  m.albedoTexture = tex(scene, `${BASE}${opts.set}/albedo.jpg`, true);
  m.bumpTexture = tex(scene, `${BASE}${opts.set}/normal.jpg`, false);
  m.bumpTexture.level = opts.bump ?? 1;
  m.metallicTexture = tex(scene, `${BASE}${opts.set}/arm.jpg`, false);
  m.useAmbientOcclusionFromMetallicTextureRed = true;
  m.useRoughnessFromMetallicTextureGreen = true;
  m.useMetallnessFromMetallicTextureBlue = opts.metallic === undefined;
  m.metallic = opts.metallic ?? 1;
  m.roughness = opts.roughness ?? 1;
  m.albedoColor = opts.tint ?? Color3.White();
  m.environmentIntensity = opts.envIntensity ?? 1;
  // World-UV meshes are built in Babylon's left-handed space with planar
  // projections; OpenGL normal maps need their green channel flipped here.
  m.invertNormalMapY = true;

  const plugin = new AntiTilePlugin(m, {
    macroScale: opts.macroScale ?? 0.11,
    macroStrength: opts.macroStrength ?? 0.5,
    noise: opts.noise ?? 0.08,
    noiseSize: opts.noiseSize ?? 9,
    blendCover: opts.blendCover ?? 0.35,
  });
  if (opts.blendSet) plugin.blendTexture = tex(scene, `${BASE}${opts.blendSet}/albedo.jpg`, true);

  matCache.set(name, m);
  return m;
}

/** Untextured PBR (painted metal, glass, plastic) for small details. */
export function plainPBR(scene: Scene, name: string, color: Color3, roughness: number, metallic = 0): PBRMaterial {
  const cached = matCache.get(name);
  if (cached && cached.getScene() === scene) return cached;
  const m = new PBRMaterial(name, scene);
  m.albedoColor = color;
  m.roughness = roughness;
  m.metallic = metallic;
  matCache.set(name, m);
  return m;
}

export type { AbstractMesh };
