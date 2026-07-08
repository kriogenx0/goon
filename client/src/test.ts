import { Engine, Scene, ArcRotateCamera, Vector3, HemisphericLight,
  DirectionalLight, Color3, Color4, MeshBuilder, StandardMaterial,
  SceneLoader, AbstractMesh, TransformNode, BoundingInfo } from "@babylonjs/core";
import "@babylonjs/loaders/glTF";

// ── Model catalogues ──────────────────────────────────────────────────────────

const CHARACTERS = [
  { name: "Sophia",    file: "/assets/players/sophia.glb",    scale: 1.0  },
  { name: "Eric",      file: "/assets/players/eric.glb",      scale: 0.0095 },
  { name: "Aya",       file: "/assets/players/aya.glb",       scale: 0.01 },
  { name: "Knight",    file: "/assets/players/knight.glb",    scale: 0.01 },
  { name: "Nathan",    file: "/assets/players/nathan.glb",    scale: 0.01 },
  { name: "Character", file: "/assets/players/character.glb", scale: 0.01 },
];

const WEAPONS = [
  { name: "Glock 17",   file: "/assets/models/weapons/glock17_real2.glb",  scale: 1.0 },
  { name: "Colt 1911",  file: "/assets/models/weapons/colt1911_real2.glb", scale: 1.0 },
  { name: "S&W 29",     file: "/assets/models/weapons/sw29_real2.glb",     scale: 1.0 },
  { name: "Beretta",    file: "/assets/models/weapons/beretta.glb",        scale: 1.0 },
  { name: "AWP",        file: "/assets/models/weapons/awp_pack.glb",       scale: 1.0 },
  { name: "Barrett M82",file: "/assets/models/weapons/barrettm82_ksr.glb", scale: 1.0 },
  { name: "Knife",      file: "/assets/models/weapons/knife_sword.glb",    scale: 1.0 },
];

// ── State ─────────────────────────────────────────────────────────────────────

let currentTab: "characters" | "weapons" = "characters";
let currentModels = CHARACTERS;
let activeIndex = 0;
let loadedRoot: TransformNode | null = null;
let isLoading = false;
let engine: Engine;
let scene: Scene;
let camera: ArcRotateCamera;

// ── Scene setup ───────────────────────────────────────────────────────────────

async function init() {
  const canvas = document.getElementById("renderCanvas") as unknown as HTMLCanvasElement;
  engine = new Engine(canvas, true, { preserveDrawingBuffer: true });
  scene  = new Scene(engine);
  scene.clearColor = new Color4(0.08, 0.08, 0.10, 1);

  // Orbit camera
  camera = new ArcRotateCamera("cam", -Math.PI / 2, Math.PI / 3, 4, Vector3.Zero(), scene);
  camera.attachControl(canvas, true);
  camera.lowerRadiusLimit = 0.3;
  camera.upperRadiusLimit = 20;
  camera.wheelDeltaPercentage = 0.02;

  // Lighting
  const hemi = new HemisphericLight("hemi", new Vector3(0, 1, 0), scene);
  hemi.intensity = 0.5;
  hemi.diffuse   = new Color3(0.8, 0.9, 1.0);

  const key = new DirectionalLight("key", new Vector3(-1, -2, -1).normalize(), scene);
  key.intensity = 0.8;
  key.diffuse   = new Color3(1.0, 0.95, 0.85);

  const fill = new DirectionalLight("fill", new Vector3(1, 0.5, 1).normalize(), scene);
  fill.intensity = 0.3;
  fill.diffuse   = new Color3(0.5, 0.7, 1.0);

  // Ground grid
  buildGrid(scene);

  // Keyboard
  window.addEventListener("keydown", (e) => {
    if (e.code === "KeyR") resetCamera();
    if (e.code === "ArrowLeft")  loadModel(Math.max(0, activeIndex - 1));
    if (e.code === "ArrowRight") loadModel(Math.min(currentModels.length - 1, activeIndex + 1));
  });

  engine.runRenderLoop(() => scene.render());
  window.addEventListener("resize", () => engine.resize());

  buildStrip(currentModels);
  await loadModel(0);
}

function buildGrid(scene: Scene) {
  const gridMat = new StandardMaterial("grid", scene);
  gridMat.diffuseColor  = new Color3(0.18, 0.18, 0.20);
  gridMat.specularColor = Color3.Black();

  // Main ground plane
  const ground = MeshBuilder.CreateGround("ground", { width: 20, height: 20, subdivisions: 20 }, scene);
  ground.material = gridMat;
  ground.isPickable = false;

  // 1m grid lines
  const lineMat = new StandardMaterial("lineMat", scene);
  lineMat.emissiveColor = new Color3(0.25, 0.25, 0.28);
  lineMat.disableLighting = true;

  for (let i = -10; i <= 10; i++) {
    const hLine = MeshBuilder.CreateBox(`hl_${i}`, { width: 20, height: 0.005, depth: 0.01 }, scene);
    hLine.position.set(0, 0.003, i);
    hLine.material = lineMat; hLine.isPickable = false;
    const vLine = MeshBuilder.CreateBox(`vl_${i}`, { width: 0.01, height: 0.005, depth: 20 }, scene);
    vLine.position.set(i, 0.003, 0);
    vLine.material = lineMat; vLine.isPickable = false;
  }

  // Axis indicators
  const xMat = new StandardMaterial("xmat", scene);
  xMat.emissiveColor = new Color3(0.8, 0.2, 0.2); xMat.disableLighting = true;
  const xAxis = MeshBuilder.CreateBox("xaxis", { width: 1, height: 0.008, depth: 0.015 }, scene);
  xAxis.position.set(0.5, 0.005, 0); xAxis.material = xMat; xAxis.isPickable = false;

  const zMat = new StandardMaterial("zmat", scene);
  zMat.emissiveColor = new Color3(0.2, 0.4, 0.9); zMat.disableLighting = true;
  const zAxis = MeshBuilder.CreateBox("zaxis", { width: 0.015, height: 0.008, depth: 1 }, scene);
  zAxis.position.set(0, 0.005, 0.5); zAxis.material = zMat; zAxis.isPickable = false;
}

// ── Model loading ─────────────────────────────────────────────────────────────

async function loadModel(index: number) {
  if (isLoading) return;
  isLoading = true;
  setLoading(true);

  activeIndex = index;
  highlightButton(index);

  // Dispose previous
  if (loadedRoot) { loadedRoot.dispose(false, true); loadedRoot = null; }

  const entry = currentModels[index];
  try {
    const lastSlash = entry.file.lastIndexOf("/");
    const rootUrl  = entry.file.slice(0, lastSlash + 1);
    const filename = entry.file.slice(lastSlash + 1);
    const r = await SceneLoader.ImportMeshAsync("", rootUrl, filename, scene);

    const root = new TransformNode("modelRoot", scene);
    root.scaling.setAll(entry.scale);
    r.meshes.forEach(m => { if (m.parent === null || m.parent === r.meshes[0]) m.parent = root; });
    if (r.meshes[0]) r.meshes[0].parent = root;

    // Re-centre: move the model so its bounding box bottom sits on y=0
    let minY = Infinity, maxY = -Infinity;
    let minX = Infinity, maxX = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;
    r.meshes.forEach(m => {
      m.computeWorldMatrix(true);
      const info = m.getBoundingInfo();
      minY = Math.min(minY, info.boundingBox.minimumWorld.y);
      maxY = Math.max(maxY, info.boundingBox.maximumWorld.y);
      minX = Math.min(minX, info.boundingBox.minimumWorld.x);
      maxX = Math.max(maxX, info.boundingBox.maximumWorld.x);
      minZ = Math.min(minZ, info.boundingBox.minimumWorld.z);
      maxZ = Math.max(maxZ, info.boundingBox.maximumWorld.z);
    });

    root.position.y = -minY;

    const height = (maxY - minY) * entry.scale;
    const width  = Math.max(maxX - minX, maxZ - minZ) * entry.scale;

    updateInfoBar(entry.name, height, width);

    // Fit camera to model
    const fitDist = Math.max(height, width) * 1.8;
    camera.radius = Math.max(0.5, fitDist);
    camera.target = new Vector3(
      ((minX + maxX) / 2) * entry.scale,
      height / 2,
      ((minZ + maxZ) / 2) * entry.scale,
    );

    loadedRoot = root;
    setButtonState(index, "active");
  } catch (e) {
    console.error(`[ModelViewer] Failed to load ${entry.file}:`, e);
    setButtonState(index, "error");
    updateInfoBar(entry.name + " (failed)", 0, 0);
  }

  isLoading = false;
  setLoading(false);
}

// ── UI helpers ────────────────────────────────────────────────────────────────

function buildStrip(models: typeof CHARACTERS) {
  const strip = document.getElementById("model-strip")!;
  strip.innerHTML = "";
  models.forEach((m, i) => {
    const btn = document.createElement("button");
    btn.className = "model-btn";
    btn.id = `mbtn_${i}`;
    btn.textContent = m.name;
    btn.onclick = () => loadModel(i);
    strip.appendChild(btn);
  });
}

function highlightButton(index: number) {
  document.querySelectorAll(".model-btn").forEach((b, i) => {
    b.classList.toggle("active", i === index);
  });
}

function setButtonState(index: number, state: "active" | "error" | "loading") {
  const btn = document.getElementById(`mbtn_${index}`);
  if (!btn) return;
  btn.className = "model-btn " + state;
}

function setLoading(on: boolean) {
  const el = document.getElementById("loading-overlay")!;
  el.classList.toggle("hidden", !on);
}

function updateInfoBar(name: string, height: number, width: number) {
  document.getElementById("info-name")!.textContent = name;
  document.getElementById("info-dims")!.textContent =
    height > 0 ? `H: ${height.toFixed(2)}m  W: ${width.toFixed(2)}m` : "";
  document.getElementById("info-size")!.textContent = "";
}

function resetCamera() {
  camera.alpha = -Math.PI / 2;
  camera.beta  = Math.PI / 3;
}

// ── Tab switching ─────────────────────────────────────────────────────────────

(window as any).switchTab = async (tab: "characters" | "weapons") => {
  currentTab = tab;
  currentModels = tab === "characters" ? CHARACTERS : WEAPONS;

  const label = tab === "characters" ? "Characters" : "Weapons";
  document.querySelectorAll(".tab").forEach(t =>
    t.classList.toggle("active", t.textContent === label));

  buildStrip(currentModels);
  if (loadedRoot) { loadedRoot.dispose(false, true); loadedRoot = null; }
  await loadModel(0);
};

init().catch(console.error);
