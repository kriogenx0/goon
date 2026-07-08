import {
  Scene, DirectionalLight, HemisphericLight,
  Vector3, Color3, MeshBuilder, StandardMaterial, Mesh,
  DynamicTexture, AbstractMesh,
} from "@babylonjs/core";
import { CascadedShadowGenerator } from "@babylonjs/core/Lights/Shadows/cascadedShadowGenerator";

interface ShadowCasterSource {
  shadowCasters: Mesh[];
}

export class Lighting {
  shadowGenerator: CascadedShadowGenerator;

  constructor(scene: Scene, arenaMap: ShadowCasterSource) {
    // StandardMaterial output is clamped to [0,1].
    // For shading to be VISIBLE: ambient + sun × max_face_factor must stay ≤ 1.0
    // Sun direction is (-0.55,-1,0.35) normalized → top face factor ≈ 0.84
    // Budget: ambient(0.10) + sun(0.85) × 0.84 = 0.81 on the brightest face
    //         dark face gets only ambient(0.10) → 8:1 ratio → clearly visible

    // ── Ambient: just enough to see into shadows ──────────────────────────────
    const hemi = new HemisphericLight("hemi", new Vector3(0, 1, 0), scene);
    hemi.intensity   = 0.10;
    hemi.diffuse     = new Color3(0.70, 0.82, 1.00); // cool blue sky
    hemi.groundColor = new Color3(0.25, 0.30, 0.20); // dark ground bounce
    hemi.specular    = Color3.Black();

    // ── Sun: intentionally low so no face clips to white ─────────────────────
    const sunDir = new Vector3(-0.55, -1.0, 0.35).normalize();
    const sun = new DirectionalLight("sun", sunDir, scene);
    sun.position  = new Vector3(80, 120, -50);
    sun.intensity = 0.85;                            // ← key change: won't clip
    sun.diffuse   = new Color3(1.0, 0.95, 0.82);
    sun.specular  = new Color3(0.12, 0.10, 0.08);   // warm gloss on sun-facing surfaces

    // ── Cascaded Shadow Generator — handles large 400m outdoor scenes ────────
    // CSM splits the view frustum into 4 cascades so near objects get sharp
    // shadows and far objects get softer ones without a single giant frustum.
    this.shadowGenerator = new CascadedShadowGenerator(1024, sun); // 1024 vs 2048 — 4× cheaper
    this.shadowGenerator.numCascades = 2;           // 2 vs 4 — halves cascade passes
    this.shadowGenerator.lambda      = 0.85;
    this.shadowGenerator.depthClamp  = true;
    this.shadowGenerator.autoCalcDepthBounds = true;
    this.shadowGenerator.useBlurExponentialShadowMap = true;
    this.shadowGenerator.blurKernel  = 6;
    this.shadowGenerator.darkness    = 0.40;
    this.shadowGenerator.stabilizeCascades = true;

    // Cap shadow casters to the 20 largest buildings — rocks/street furniture
    // too small to cast meaningful shadows at this map scale.
    const casters = [...arenaMap.shadowCasters].slice(0, 20);
    for (const mesh of casters) {
      this.shadowGenerator.addShadowCaster(mesh, true);
    }

    // ── Visible sun sphere ────────────────────────────────────────────────────
    this.buildSunVisual(scene, sun.position.scale(0.6));

    // ── Scene settings ────────────────────────────────────────────────────────
    scene.clearColor.set(0.50, 0.72, 0.92, 1);
    scene.fogMode    = Scene.FOGMODE_EXP2;
    scene.fogDensity = 0.004;
    scene.fogColor   = new Color3(0.72, 0.82, 0.95);
  }

  private buildSunVisual(scene: Scene, pos: Vector3) {
    const sun = MeshBuilder.CreateSphere("sunSphere", { diameter: 14, segments: 10 }, scene);
    sun.position.copyFrom(pos);
    sun.isPickable = false;
    const mat = new StandardMaterial("sunMat", scene);
    mat.emissiveColor   = new Color3(1.0, 0.96, 0.72);
    mat.disableLighting = true;
    sun.material = mat;

    const corona = MeshBuilder.CreateSphere("sunCorona", { diameter: 24, segments: 8 }, scene);
    corona.position.copyFrom(pos);
    corona.isPickable = false;
    const cMat = new StandardMaterial("coronaMat", scene);
    cMat.emissiveColor   = new Color3(1.0, 0.88, 0.45);
    cMat.disableLighting = true;
    cMat.alpha = 0.20;
    corona.material = cMat;

    const sky = MeshBuilder.CreateSphere("sky", {
      diameter: 900, sideOrientation: Mesh.BACKSIDE, segments: 8,
    }, scene);
    sky.isPickable = false;
    const skyTex = new DynamicTexture("skyTex", { width: 4, height: 256 }, scene, false);
    const ctx = skyTex.getContext() as unknown as CanvasRenderingContext2D;
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0,    "#1e4f9e");
    g.addColorStop(0.50, "#4a8fd6");
    g.addColorStop(0.82, "#88c0f0");
    g.addColorStop(1,    "#c8dff5");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 4, 256);
    skyTex.update();
    const skyMat = new StandardMaterial("skyMat", scene);
    skyMat.emissiveTexture  = skyTex;
    skyMat.disableLighting  = true;
    skyMat.backFaceCulling  = false;
    sky.material = skyMat;
  }

  addDynamicShadowCaster(mesh: AbstractMesh) {
    this.shadowGenerator.addShadowCaster(mesh, true);
  }
}
