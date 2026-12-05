import {
  Scene, MeshBuilder, Mesh, VertexBuffer, VertexData,
  Color3, Vector3, AbstractMesh, Material, Matrix,
} from "@babylonjs/core";
import "@babylonjs/loaders/glTF";
import { ModelHub } from "./ModelHub";
import { Landmarks } from "./Landmarks";
import { surface, plainPBR } from "../materials/Surfaces";
import { createBevelBox } from "./Bevel";
import { quality } from "./Quality";
import {
  WORLD_SIZE, WALL_THICKNESS, BUILDINGS, getTerrainHeight,
  LAMP_POSITIONS, ROAD_RECTS, SIDEWALK_RECTS, ROAD_DASH_RECTS, SIDEWALK_TOP,
  TREE_POSITIONS, COVER_PROPS, COVER_SIZES, CoverKind,
} from "goon-shared";

export class ArenaMap {
  public shadowReceivers: Mesh[] = [];
  public shadowCasters: Mesh[] = [];

  private floorMat!: Material;
  private woodMat!: Material;
  private roadMat!: Material;
  private sidewalkMat!: Material;
  private concreteMat!: Material;

  /** World-space texture tile size (m) per material name; default 2m. */
  private tileSize = new Map<string, number>();
  /** Per-material weathering: brightness variation between objects and grime towards the ground. */
  private weathering = new Map<string, { vary: number; grime: number }>();

  constructor(private scene: Scene) {
    this.initMaterials(scene);
    this.buildGround(scene);
    const before = new Set(scene.meshes);
    this.buildStreets(scene);   // roads + sidewalks (above ground, covers grass)
    this.buildBuildings(scene);
    this.buildStreetFurniture(scene); // lamp posts + signs
    this.mergeStatic(scene, before);
  }

  /**
   * Collapses the ~2,000 static boxes the city is built from into one mesh
   * per material (a few dozen draw calls instead of thousands), and gives
   * every surface world-space UVs so textures keep a constant real-world
   * scale instead of being stretched across 220m sidewalks or 14m walls.
   */
  private mergeStatic(scene: Scene, before: Set<AbstractMesh>) {
    const groups = new Map<Material, Mesh[]>();
    for (const m of scene.meshes) {
      if (before.has(m) || !(m instanceof Mesh) || !m.material) continue;
      const mat = m.material;
      if (!groups.has(mat)) groups.set(mat, []);
      groups.get(mat)!.push(m);
    }
    const casters = new Set(this.shadowCasters);
    const receivers = new Set(this.shadowReceivers);
    this.shadowCasters = this.shadowCasters.filter(m => !m.isDisposed() && before.has(m));
    this.shadowReceivers = this.shadowReceivers.filter(m => !m.isDisposed() && before.has(m));

    for (const [mat, meshes] of groups) {
      const w = this.weathering.get(mat.name) ?? { vary: 0.04, grime: 0 };
      for (const m of meshes) this.weather(m, w.vary, w.grime);
      const cast = meshes.some(m => casters.has(m));
      const receive = meshes.some(m => receivers.has(m) || m.receiveShadows);
      const merged = meshes.length === 1 ? meshes[0] : Mesh.MergeMeshes(meshes, true, true);
      if (!merged) continue;
      if (meshes.length === 1) merged.bakeCurrentTransformIntoVertices();
      merged.name = `static_${mat.name}`;
      merged.material = mat;
      this.applyWorldUVs(merged, this.tileSize.get(mat.name) ?? 2);
      merged.receiveShadows = receive;
      merged.freezeWorldMatrix();
      merged.doNotSyncBoundingInfo = true;
      if (cast) this.shadowCasters.push(merged);
      if (receive) this.shadowReceivers.push(merged);
    }
  }

  /**
   * Bakes subtle per-object imperfection into vertex colours: each object is
   * a slightly different shade (paint batches, sun-bleaching), and surfaces
   * darken towards the ground where rain splash and dirt collect.
   */
  private weather(m: Mesh, vary: number, grime: number) {
    m.computeWorldMatrix(true);
    const pos = m.getVerticesData(VertexBuffer.PositionKind);
    if (!pos) return;
    const c = m.getBoundingInfo().boundingBox.centerWorld;
    const h = hash2(Math.round(c.x * 7.3), Math.round(c.z * 5.1));
    const k = 1 + (h - 0.5) * 2 * vary;
    const warm = 1 + (hash2(Math.round(c.z * 3.7), Math.round(c.x * 9.1)) - 0.5) * vary * 0.6;
    const wm = m.getWorldMatrix();
    const cols = new Float32Array((pos.length / 3) * 4);
    const v = new Vector3();
    for (let i = 0, j = 0; i < pos.length; i += 3, j += 4) {
      Vector3.TransformCoordinatesFromFloatsToRef(pos[i], pos[i + 1], pos[i + 2], wm, v);
      const g = 1 - grime * (1 - smoothstep(0, 1.6, v.y));
      cols[j] = k * warm * g; cols[j + 1] = k * g; cols[j + 2] = k * (2 - warm) * g; cols[j + 3] = 1;
    }
    m.setVerticesData(VertexBuffer.ColorKind, cols, false);
  }

  /** Planar-projects UVs from world position along each face's dominant axis. */
  private applyWorldUVs(mesh: Mesh, tile: number) {
    const pos = mesh.getVerticesData(VertexBuffer.PositionKind);
    const nor = mesh.getVerticesData(VertexBuffer.NormalKind);
    if (!pos || !nor) return;
    const uv = new Float32Array((pos.length / 3) * 2);
    for (let i = 0, j = 0; i < pos.length; i += 3, j += 2) {
      const ax = Math.abs(nor[i]), ay = Math.abs(nor[i + 1]), az = Math.abs(nor[i + 2]);
      let u: number, v: number;
      if (ay >= ax && ay >= az) { u = pos[i]; v = pos[i + 2]; }
      else if (ax >= az)        { u = pos[i + 2]; v = pos[i + 1]; }
      else                      { u = pos[i]; v = pos[i + 1]; }
      uv[j] = u / tile;
      uv[j + 1] = v / tile;
    }
    mesh.setVerticesData(VertexBuffer.UVKind, uv, false);
  }


  /** Async phase: scatter terrain rocks and trees after construction. */
  async init(onShadowCaster?: (m: AbstractMesh) => void): Promise<void> {
    await Promise.all([
      this.scatterTerrainRocks(this.scene, onShadowCaster),
      this.buildTrees(this.scene, onShadowCaster),
      this.buildCover(this.scene, onShadowCaster),
      this.dressInteriors(this.scene),
      this.buildForestRing(this.scene),
      this.scatterBermRocks(this.scene),
      new Landmarks(this.scene).build(onShadowCaster),
    ]);
  }

  private initMaterials(scene: Scene) {
    // CC0 Poly Haven texture sets (client/public/assets/textures/ATTRIBUTIONS.md)
    this.tileSize.set("floorMat", 2).set("woodMat", 1.5).set("roadMat", 4)
      .set("sidewalkMat", 3).set("concreteMat", 2.5).set("roadPaintW", 4).set("roadPaintY", 4);
    this.floorMat    = surface(scene, "floorMat",    { set: "weathered_planks", noise: 0.06 });
    this.woodMat     = surface(scene, "woodMat",     { set: "weathered_planks", tint: new Color3(1.1, 1.0, 0.9) });
    this.roadMat     = surface(scene, "roadMat",     { set: "asphalt_02", tint: new Color3(0.85, 0.85, 0.85), noise: 0.12, noiseSize: 14, macroStrength: 0.6 });
    this.sidewalkMat = surface(scene, "sidewalkMat", { set: "concrete_pavement", tint: new Color3(1.05, 1.03, 1.0), noise: 0.1, noiseSize: 6 });
    this.concreteMat = surface(scene, "concreteMat", { set: "concrete_pavement", tint: new Color3(0.8, 0.78, 0.75), macroScale: 0.07, noise: 0.08 });
    this.weathering.set("sidewalkMat", { vary: 0.05, grime: 0.0 }).set("concreteMat", { vary: 0.05, grime: 0.15 });
  }

  /**
   * Terrain that keeps going past the playable square: inside the map it is
   * exactly the shared height function the physics uses; beyond the edge it
   * rises into a grassy berm and rolling hills that fade into the haze, so
   * there is never a wall, void or visible end of the world.
   */
  private buildGround(scene: Scene) {
    const half = WORLD_SIZE / 2;
    const INNER = 200;                  // same grid as the physics heightfield
    const coords: number[] = [];
    for (let i = 0; i <= INNER; i++) coords.push(-half + (i * WORLD_SIZE) / INNER);
    const outer: number[] = [];
    for (let x = half, step = WORLD_SIZE / INNER; x < 1500; ) { step *= 1.13; x += step; outer.push(x); }
    const axis = [...outer.map(v => -v).reverse(), ...coords, ...outer];
    const n = axis.length;

    const positions = new Float32Array(n * n * 3);
    const uvs = new Float32Array(n * n * 2);
    const colors = new Float32Array(n * n * 4);
    for (let iz = 0; iz < n; iz++) {
      for (let ix = 0; ix < n; ix++) {
        const x = axis[ix], z = axis[iz];
        const k = iz * n + ix;
        const y = worldHeight(x, z);
        positions[k * 3] = x; positions[k * 3 + 1] = y; positions[k * 3 + 2] = z;
        uvs[k * 2] = x / 3; uvs[k * 2 + 1] = z / 3;
        // Macro colour: lush and dry patches, greener in hollows
        const m = fbm(x * 0.018 + 3.1, z * 0.018 - 7.7);
        const dry = smoothstep(0.35, 0.75, m);
        colors[k * 4]     = 0.86 + dry * 0.12;
        colors[k * 4 + 1] = 0.97 + dry * 0.05;
        colors[k * 4 + 2] = 0.85 - dry * 0.12;
        colors[k * 4 + 3] = 1;
      }
    }
    const indices = new Uint32Array((n - 1) * (n - 1) * 6);
    let t = 0;
    for (let iz = 0; iz < n - 1; iz++) {
      for (let ix = 0; ix < n - 1; ix++) {
        const a = iz * n + ix, b = a + 1, c = a + n, d = c + 1;
        indices[t++] = a; indices[t++] = b; indices[t++] = c;
        indices[t++] = b; indices[t++] = d; indices[t++] = c;
      }
    }
    const normals = new Float32Array(positions.length);
    VertexData.ComputeNormals(positions, indices, normals);
    const vd = new VertexData();
    vd.positions = positions; vd.indices = indices; vd.normals = normals; vd.uvs = uvs; vd.colors = colors;
    const ground = new Mesh("ground", scene);
    vd.applyToMesh(ground, false);

    ground.material = surface(scene, "groundMat", {
      set: "leafy_grass", blendSet: "forrest_ground_01", blendCover: 0.2,
      tint: new Color3(0.56, 0.86, 0.42), noise: 0.12, noiseSize: 22, macroScale: 0.08, macroStrength: 0.55,
    });
    ground.receiveShadows = true;
    ground.isPickable = true;
    ground.freezeWorldMatrix();
    this.shadowReceivers.push(ground);
  }

  private buildStreets(scene: Scene) {
    // Road paint is the asphalt texture brightened, so the aggregate and
    // cracks show through worn paint instead of a flat painted stripe.
    const dashMat = surface(scene, "roadPaintY", { set: "asphalt_02", tint: new Color3(3.4, 2.5, 0.45), noise: 0.2, noiseSize: 2, roughness: 0.8 });
    const edgeMat = surface(scene, "roadPaintW", { set: "asphalt_02", tint: new Color3(3.2, 3.15, 3.0), noise: 0.2, noiseSize: 2, roughness: 0.8 });
    const flat = (name: string, r: { x: number; z: number; w: number; d: number }, y: number, mat: Material) => {
      const m = MeshBuilder.CreateGround(name, { width: r.w, height: r.d }, scene);
      m.position.set(r.x, y, r.z);
      m.material = mat;
      m.receiveShadows = true;
      this.shadowReceivers.push(m);
      return m;
    };

    // Asphalt (segments meet at intersections without overlapping)
    ROAD_RECTS.forEach((r, i) => flat(`road_${i}`, r, 0.04, this.roadMat));
    // Dashed centre line
    ROAD_DASH_RECTS.forEach((r, i) => flat(`dash_${i}`, r, 0.05, dashMat));
    // White edge lines 0.4m inside each kerb
    ROAD_RECTS.forEach((r, i) => {
      const alongZ = r.d > r.w;
      for (const side of [-1, 1]) {
        const off = (alongZ ? r.w : r.d) / 2 - 0.4;
        const e = alongZ
          ? { x: r.x + side * off, z: r.z, w: 0.12, d: r.d }
          : { x: r.x, z: r.z + side * off, w: r.w, d: 0.12 };
        flat(`edge_${i}_${side}`, e, 0.05, edgeMat);
      }
    });

    // Raised sidewalks (0.17m kerbs) — collision boxes match these exactly
    SIDEWALK_RECTS.forEach((r, i) => {
      const sw = createBevelBox(`sw_${i}`, { width: r.w, height: SIDEWALK_TOP, depth: r.d, bevel: 0.04 }, scene);
      sw.position.set(r.x, SIDEWALK_TOP / 2, r.z);
      sw.material = this.sidewalkMat;
      sw.receiveShadows = true;
      this.shadowReceivers.push(sw);
    });
  }

  private buildStreetFurniture(scene: Scene) {
    // Street lamps: tapered galvanised steel poles, switched off in daylight
    const poleMat = plainPBR(scene, "poleMat", new Color3(0.42, 0.43, 0.42), 0.55, 0.85);
    const lensMat = plainPBR(scene, "lampLensMat", new Color3(0.75, 0.75, 0.72), 0.25, 0);
    const footMat = this.concreteMat;

    for (let i = 0; i < LAMP_POSITIONS.length; i++) {
      const { x, z } = LAMP_POSITIONS[i];
      const lean = (hash2(i, 7) - 0.5) * 0.012;     // poles are never perfectly plumb
      const pole = MeshBuilder.CreateCylinder(`lamp_pole_${i}`,
        { height: 5, diameterTop: 0.09, diameterBottom: 0.16, tessellation: 16 }, scene);
      pole.position.set(x, 2.5, z);
      pole.rotation.x = lean; pole.rotation.z = -lean * 0.7;
      pole.material = poleMat;
      this.shadowCasters.push(pole);

      const foot = createBevelBox(`lamp_foot_${i}`, { width: 0.4, height: 0.25, depth: 0.4, bevel: 0.03 }, scene);
      foot.position.set(x, 0.1, z);
      foot.material = footMat;

      const arm = MeshBuilder.CreateCylinder(`lamp_arm_${i}`,
        { height: 1.25, diameter: 0.06, tessellation: 10 }, scene);
      arm.rotation.x = Math.PI / 2 - 0.12;
      arm.position.set(x, 4.88, z + 0.6);
      arm.material = poleMat;
      this.shadowCasters.push(arm);

      const head = createBevelBox(`lamp_head_${i}`, { width: 0.32, height: 0.12, depth: 0.55, bevel: 0.04 }, scene);
      head.position.set(x, 4.9, z + 1.15);
      head.material = poleMat;
      this.shadowCasters.push(head);
      const lens = createBevelBox(`lamp_lens_${i}`, { width: 0.26, height: 0.03, depth: 0.45, bevel: 0.01 }, scene);
      lens.position.set(x, 4.83, z + 1.15);
      lens.material = lensMat;
    }
  }

  private buildBuildings(scene: Scene) {
    const t = WALL_THICKNESS;

    /**
     * Build a pentagon gable-end wall (the N or S face of a pitched-roof house).
     * Shape: rectangle from y=0 to y=wallH, then triangle peak at y=wallH+ridgeH.
     * Wall lies in the XY plane, extruded `depth` units along Z, centred at (cx, cy, cz).
     */
    const makeGableWall = (mName: string, cx: number, cy: number, cz: number,
                            wallW: number, wallH: number, wallRidgeH: number, depth: number,
                            mat: Material, doorOnThisWall = false): Mesh => {
      // Pentagon vertices in local XY (wall centre at origin)
      const hw = wallW / 2;
      // 5 outline points: BL, BR, TR, peak, TL
      const pts2D = [
        [-hw,        0],
        [ hw,        0],
        [ hw,        wallH],
        [  0,        wallH + wallRidgeH],
        [-hw,        wallH],
      ];

      // If there's a door on this wall, cut a 1m gap at the bottom centre
      const dw = 1.0, dh = Math.min(2.2, wallH - 0.1);

      // Build two faces (front and back) + side quads via VertexData
      const positions: number[] = [];
      const indices:   number[] = [];
      const normals:   number[] = [];
      const uvs:       number[] = [];

      const hd = depth / 2;

      // Helper: add a quad (two triangles) given 4 3D points
      const addQuad = (a: number[], b: number[], c: number[], d: number[]) => {
        const base = positions.length / 3;
        [a, b, c, d].forEach(p => { positions.push(p[0], p[1], p[2]); uvs.push(0, 0); });
        indices.push(base, base+1, base+2, base, base+2, base+3);
      };

      // Front face (z = +hd), normal = +Z
      // Pentagon triangulation: split into 3 triangles from vertex 0
      const front = pts2D.map(p => [p[0], p[1], hd]);
      const back  = pts2D.map(p => [p[0], p[1], -hd]);
      // Front
      [[0,1,2],[0,2,3],[0,3,4]].forEach(([a,b,c]) => {
        const base = positions.length / 3;
        [front[a],front[b],front[c]].forEach(p => { positions.push(p[0],p[1],p[2]); uvs.push(0,0); });
        indices.push(base, base+1, base+2);
      });
      // Back (winding reversed)
      [[0,2,1],[0,3,2],[0,4,3]].forEach(([a,b,c]) => {
        const base = positions.length / 3;
        [back[a],back[b],back[c]].forEach(p => { positions.push(p[0],p[1],p[2]); uvs.push(0,0); });
        indices.push(base, base+1, base+2);
      });
      // Side quads around the perimeter
      const n = pts2D.length;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        addQuad(front[i], front[j], back[j], back[i]);
      }

      // Door opening: if needed, carve by adding inward-facing quads and removing floor section
      // (Simple approach: just leave the rectangular bottom section solid — door is handled separately
      //  by addDoorWall which sub-divides into lintel + sides. For the gable end we just make it solid.)

      const vd = new VertexData();
      vd.positions = new Float32Array(positions);
      vd.indices   = new Uint32Array(indices);
      // Compute normals
      const nArr = new Float32Array(positions.length);
      VertexData.ComputeNormals(vd.positions, vd.indices, nArr);
      vd.normals = nArr;
      vd.uvs     = new Float32Array(uvs);

      const mesh = new Mesh(mName, scene);
      vd.applyToMesh(mesh, false);
      mesh.position.set(cx, cy, cz);
      mesh.material = mat;
      mesh.receiveShadows = true;
      this.shadowCasters.push(mesh);
      this.shadowReceivers.push(mesh);
      return mesh;
    };

    // Muted suburban palette (tints over a photographed stucco texture)
    const WALL_PALETTE = [
      new Color3(1.00, 0.97, 0.90), new Color3(0.93, 0.86, 0.74),
      new Color3(0.80, 0.86, 0.88), new Color3(0.95, 0.90, 0.84),
      new Color3(0.86, 0.80, 0.72),
    ];
    const wallMats = WALL_PALETTE.map((c, i) => {
      const name = `bldWall_${i}`;
      this.tileSize.set(name, 3);
      this.weathering.set(name, { vary: 0.06, grime: 0.22 });
      return surface(scene, name, { set: "white_stucco", tint: c.scale(0.95), noise: 0.09, noiseSize: 2.5, macroStrength: 0.45, bump: 1.6 });
    });
    const roofMats = [
      surface(scene, "bldRoof_0", { set: "clay_roof_tiles_02", tint: new Color3(1.0, 0.92, 0.88), noise: 0.1, noiseSize: 5 }),
      surface(scene, "bldRoof_1", { set: "grey_roof_tiles", noise: 0.1, noiseSize: 5 }),
      surface(scene, "bldRoof_2", { set: "clay_roof_tiles_02", tint: new Color3(0.78, 0.66, 0.6), noise: 0.1, noiseSize: 5 }),
    ];
    roofMats.forEach(m => { this.tileSize.set(m.name, 2.5); this.weathering.set(m.name, { vary: 0.08, grime: 0 }); });
    this.weathering.set("bldTrimMat", { vary: 0.03, grime: 0 });

    const add = (
      name: string, opts: { width: number; height: number; depth: number }, pos: [number, number, number],
      mat: Material,
      cast = true, receive = true, bevel = 0.025,
    ) => {
      const m = createBevelBox(name, { ...opts, bevel }, scene);
      m.position.set(...pos);
      m.material = mat;
      m.receiveShadows = receive;
      if (cast) this.shadowCasters.push(m);
      if (receive) this.shadowReceivers.push(m);
      return m;
    };

    const doorMat = surface(scene, "bldDoorMat", { set: "weathered_planks", tint: new Color3(0.95, 0.75, 0.6) });
    this.tileSize.set(doorMat.name, 1.2);
    // Glass: almost black at normal incidence, mirror-like at grazing angles (Fresnel)
    const winMat = plainPBR(scene, "bldWinMat", new Color3(0.045, 0.05, 0.055), 0.06, 0);
    // Painted timber window frames, fascia boards
    const trimMat = plainPBR(scene, "bldTrimMat", new Color3(0.78, 0.76, 0.72), 0.55, 0);
    // Galvanised gutters and downpipes
    const gutterMat = plainPBR(scene, "bldGutterMat", new Color3(0.55, 0.56, 0.56), 0.4, 0.9);

    BUILDINGS.forEach((b, idx) => {
      const { name, x, z, w, d, h } = b;
      const cy = h / 2;
      const doorH = 2.2;
      const base = 0;

      // Shared materials (a small palette) so buildings merge into a handful of draw calls
      const wallMat = wallMats[idx % wallMats.length];
      const roofMat = roofMats[idx % roofMats.length];

      // Floor, on a concrete foundation plinth that shows around the base
      add(`${name}_fl`, { width: w, height: t, depth: d }, [x, base + t / 2, z], this.floorMat, false, true, 0.01);
      add(`${name}_plinth`, { width: w + t + 0.08, height: t + 0.02, depth: d + t + 0.08 },
          [x, base + (t + 0.02) / 2 - 0.02, z], this.concreteMat, false, true, 0.03);

      // Pitched roof — two panels tilted so they meet at the ridge with no gap.
      // pitchInZ: ridge runs E-W (along X), panels tilt in Z. Used when w >= d.
      // else:      ridge runs N-S (along Z), panels tilt in X. Used when d > w.
      const ridgeH = h * 0.40;
      const pitchInZ = w >= d;
      const halfPitch = (pitchInZ ? d : w) / 2;
      const ridgeLen  = pitchInZ ? w : d;
      const angle = Math.atan2(ridgeH, halfPitch);
      const panelLen = Math.sqrt(ridgeH * ridgeH + halfPitch * halfPitch) + 0.4;
      const panelCentreY = base + h + ridgeH * 0.5;
      const halfShift = halfPitch * 0.5;

      const roofBox = (n: string, wd: number, ht: number, dp: number, bevel: number) =>
        createBevelBox(n, { width: wd, height: ht, depth: dp, bevel }, scene);
      // Eave line (lower edge of each roof panel), used for fascia and gutters
      const eaveOut = halfShift + (panelLen / 2) * Math.cos(angle) - (t / 2) * Math.sin(angle);
      const eaveY = panelCentreY - (panelLen / 2) * Math.sin(angle) - (t / 2) * Math.cos(angle);
      const ridgeSpan = ridgeLen + 0.4;
      // Downpipe positions at alternating corners
      const pipeEnd = (idx % 2 === 0 ? 1 : -1) * (ridgeSpan / 2 - 0.25);

      if (pitchInZ) {
        // Ridge along X, panels tilt in Z
        const rfA = roofBox(`${name}_rfA`, ridgeSpan, t * 0.6, panelLen, 0.02);
        rfA.rotation.x = angle;
        rfA.position.set(x, panelCentreY, z + halfShift);
        rfA.material = roofMat; rfA.receiveShadows = true; this.shadowCasters.push(rfA);

        const rfB = roofBox(`${name}_rfB`, ridgeSpan, t * 0.6, panelLen, 0.02);
        rfB.rotation.x = -angle;
        rfB.position.set(x, panelCentreY, z - halfShift);
        rfB.material = roofMat; rfB.receiveShadows = true; this.shadowCasters.push(rfB);

        const ridge = roofBox(`${name}_ridge`, ridgeSpan, t * 1.1, t * 1.3, t * 0.5);
        ridge.position.set(x, base + h + ridgeH - t * 0.35, z);
        ridge.material = roofMat; this.shadowCasters.push(ridge);

        for (const sd of [-1, 1]) {
          add(`${name}_fascia${sd}`, { width: ridgeSpan, height: 0.2, depth: 0.03 }, [x, eaveY - 0.02, z + sd * eaveOut], trimMat, false, true, 0.008);
          const gut = MeshBuilder.CreateCylinder(`${name}_gut${sd}`, { height: ridgeSpan, diameter: 0.11, tessellation: 10 }, scene);
          gut.rotation.z = Math.PI / 2;
          gut.position.set(x, eaveY - 0.08, z + sd * (eaveOut + 0.07));
          gut.material = gutterMat;
          const pipe = MeshBuilder.CreateCylinder(`${name}_pipe${sd}`, { height: eaveY - base, diameter: 0.07, tessellation: 8 }, scene);
          pipe.position.set(x + pipeEnd, base + (eaveY - base) / 2 - 0.05, z + sd * (d / 2 + t / 2 + 0.06));
          pipe.material = gutterMat;
        }
      } else {
        // Ridge along Z, panels tilt in X
        const rfA = roofBox(`${name}_rfA`, panelLen, t * 0.6, ridgeSpan, 0.02);
        rfA.rotation.z = -angle;
        rfA.position.set(x + halfShift, panelCentreY, z);
        rfA.material = roofMat; rfA.receiveShadows = true; this.shadowCasters.push(rfA);

        const rfB = roofBox(`${name}_rfB`, panelLen, t * 0.6, ridgeSpan, 0.02);
        rfB.rotation.z = angle;
        rfB.position.set(x - halfShift, panelCentreY, z);
        rfB.material = roofMat; rfB.receiveShadows = true; this.shadowCasters.push(rfB);

        const ridge = roofBox(`${name}_ridge`, t * 1.3, t * 1.1, ridgeSpan, t * 0.5);
        ridge.position.set(x, base + h + ridgeH - t * 0.35, z);
        ridge.material = roofMat; this.shadowCasters.push(ridge);

        for (const sd of [-1, 1]) {
          add(`${name}_fascia${sd}`, { width: 0.03, height: 0.2, depth: ridgeSpan }, [x + sd * eaveOut, eaveY - 0.02, z], trimMat, false, true, 0.008);
          const gut = MeshBuilder.CreateCylinder(`${name}_gut${sd}`, { height: ridgeSpan, diameter: 0.11, tessellation: 10 }, scene);
          gut.rotation.x = Math.PI / 2;
          gut.position.set(x + sd * (eaveOut + 0.07), eaveY - 0.08, z);
          gut.material = gutterMat;
          const pipe = MeshBuilder.CreateCylinder(`${name}_pipe${sd}`, { height: eaveY - base, diameter: 0.07, tessellation: 8 }, scene);
          pipe.position.set(x + sd * (w / 2 + t / 2 + 0.06), base + (eaveY - base) / 2 - 0.05, z + pipeEnd);
          pipe.material = gutterMat;
        }
      }

      // Walls — correct gable/eave assignment based on ridge direction.
      // pitchInZ (w >= d): ridge E-W. N and S = rectangular eave walls. E and W = gable ends.
      // !pitchInZ (d > w): ridge N-S. E and W = rectangular eave walls. N and S = gable ends.

      // Helper: cut a doorway into a wall box
      const addDoorWall = (
        wName: string,
        wx: number, wy: number, wz: number,
        wallW: number, wallH: number, wallD: number,
        axis: "x" | "z",
      ) => {
        const dw = 1.0, dh = Math.min(doorH, wallH - 0.05);
        if (axis === "x") {
          const side = (wallW - dw) / 2;
          add(`${wName}_top`, { width: wallW, height: wallH - dh, depth: wallD },
              [wx, wy + dh / 2 + (wallH - dh) / 2 - wallH / 2, wz], wallMat);
          add(`${wName}_L`,   { width: side, height: wallH, depth: wallD },
              [wx - dw / 2 - side / 2, wy, wz], wallMat);
          add(`${wName}_R`,   { width: side, height: wallH, depth: wallD },
              [wx + dw / 2 + side / 2, wy, wz], wallMat);
        } else {
          const side = (wallD - dw) / 2;
          add(`${wName}_top`, { width: wallW, height: wallH - dh, depth: wallD },
              [wx, wy + dh / 2 + (wallH - dh) / 2 - wallH / 2, wz], wallMat);
          add(`${wName}_L`,   { width: wallW, height: wallH, depth: side },
              [wx, wy, wz - dw / 2 - side / 2], wallMat);
          add(`${wName}_R`,   { width: wallW, height: wallH, depth: side },
              [wx, wy, wz + dw / 2 + side / 2], wallMat);
        }
      };

      // Deterministically pick door faces per building
      const twoDoors = idx % 3 === 0;
      const doorFaces: Array<"N"|"S"|"E"|"W"> = ["E"];
      if (twoDoors) doorFaces.push(idx % 2 === 0 ? "N" : "S");
      const hasDoor = (face: "N"|"S"|"E"|"W") => doorFaces.includes(face);

      if (pitchInZ) {
        // w >= d: ridge E-W. N and S = rectangular eave walls. E and W = gable ends.
        // N wall — rectangular
        if (hasDoor("N")) addDoorWall(`${name}_wN`, x, base + cy, z + d / 2, w, h, t, "x");
        else add(`${name}_wN`, { width: w, height: h, depth: t }, [x, base + cy, z + d / 2], wallMat);
        // S wall — rectangular
        if (hasDoor("S")) addDoorWall(`${name}_wS`, x, base + cy, z - d / 2, w, h, t, "x");
        else add(`${name}_wS`, { width: w, height: h, depth: t }, [x, base + cy, z - d / 2], wallMat);
        // W wall — gable end (pentagon spans Z = d, extruded in X = t). Rotate 90° around Y.
        const wWall = makeGableWall(`${name}_wW`, x - w / 2, base, z, d, h, ridgeH, t, wallMat);
        wWall.rotation.y = Math.PI / 2;
        // E wall — gable end with primary door overlay
        const eWall = makeGableWall(`${name}_wE`, x + w / 2, base, z, d, h, ridgeH, t, wallMat);
        eWall.rotation.y = -Math.PI / 2;
        // Door frame on E gable
        const dfMat = doorMat;
        add(`${name}_dfE`, { width: t + 0.06, height: 2.25, depth: 1.1 }, [x + w / 2, base + 1.12, z], dfMat, false, false);
      } else {
        // d > w: ridge N-S. E and W = rectangular eave walls. N and S = gable ends.
        // E wall — rectangular with door
        if (hasDoor("E")) addDoorWall(`${name}_wE`, x + w / 2, base + cy, z, t, h, d, "z");
        else add(`${name}_wE`, { width: t, height: h, depth: d }, [x + w / 2, base + cy, z], wallMat);
        // W wall — rectangular
        if (hasDoor("W")) addDoorWall(`${name}_wW`, x - w / 2, base + cy, z, t, h, d, "z");
        else add(`${name}_wW`, { width: t, height: h, depth: d }, [x - w / 2, base + cy, z], wallMat);
        // N wall — gable end (pentagon spans X = w, extruded in Z = t)
        makeGableWall(`${name}_wN`, x, base, z + d / 2, w, h, ridgeH, t, wallMat);
        // S wall — gable end
        makeGableWall(`${name}_wS`, x, base, z - d / 2, w, h, ridgeH, t, wallMat);
        // Door frame on N or S if they have doors
        const nDoor = hasDoor("N"), sDoor = hasDoor("S");
        if (nDoor || sDoor) {
          const dfMat = doorMat;
          if (nDoor) add(`${name}_dfN`, { width: 1.1, height: 2.25, depth: t + 0.06 }, [x, base + 1.12, z + d / 2], dfMat, false, false);
          if (sDoor) add(`${name}_dfS`, { width: 1.1, height: 2.25, depth: t + 0.06 }, [x, base + 1.12, z - d / 2], dfMat, false, false);
        }
      }

      // Windows on the long eave walls: glass set into a painted timber
      // frame with a cross bar, and a concrete sill that sticks out.
      const winW = 0.9, winH = 0.95, winY = base + 1.35;
      const addWindow = (wn: string, cx: number, cz: number, alongX: boolean, out: number) => {
        // out = +1/-1: which way the wall faces
        const off = t / 2 + 0.005;
        const px = alongX ? cx : cx + out * off;
        const pz = alongX ? cz + out * off : cz;
        const box = (n: string, bw: number, bh: number, bd: number, dx: number, dy: number, dOut: number, mat: Material, bevel: number) => {
          const wdt = alongX ? bw : bd, dep = alongX ? bd : bw;
          add(n, { width: wdt, height: bh, depth: dep },
            [px + (alongX ? dx : out * dOut), winY + dy, pz + (alongX ? out * dOut : dx)], mat, false, true, bevel);
        };
        box(`${wn}_glass`, winW - 0.08, winH - 0.08, 0.02, 0, 0, 0.0, winMat, 0.004);
        const f = 0.06, fd = 0.06;
        box(`${wn}_fT`, winW, f, fd, 0, winH / 2 - f / 2, 0.02, trimMat, 0.01);
        box(`${wn}_fB`, winW, f, fd, 0, -winH / 2 + f / 2, 0.02, trimMat, 0.01);
        box(`${wn}_fL`, f, winH, fd, -winW / 2 + f / 2, 0, 0.02, trimMat, 0.01);
        box(`${wn}_fR`, f, winH, fd, winW / 2 - f / 2, 0, 0.02, trimMat, 0.01);
        box(`${wn}_fM`, 0.035, winH - 0.1, 0.03, 0, 0, 0.02, trimMat, 0.006);
        box(`${wn}_sill`, winW + 0.16, 0.05, 0.12, 0, -winH / 2 - 0.03, 0.05, this.concreteMat, 0.012);
      };

      if (pitchInZ) {
        const count = Math.max(1, Math.floor(w / 3.5));
        for (let wi = 0; wi < count; wi++) {
          const wox = x - w / 2 + (wi + 0.5) * (w / count) + (hash2(idx, wi) - 0.5) * 0.3;
          if (!hasDoor("N")) addWindow(`${name}_winN${wi}`, wox, z + d / 2, true, 1);
          if (!hasDoor("S")) addWindow(`${name}_winS${wi}`, wox, z - d / 2, true, -1);
        }
      } else {
        const count = Math.max(1, Math.floor(d / 3.5));
        for (let wi = 0; wi < count; wi++) {
          const woz = z - d / 2 + (wi + 0.5) * (d / count) + (hash2(idx, wi) - 0.5) * 0.3;
          if (!hasDoor("E")) addWindow(`${name}_winE${wi}`, x + w / 2, woz, false, 1);
          if (!hasDoor("W")) addWindow(`${name}_winW${wi}`, x - w / 2, woz, false, -1);
        }
      }

      // Simple furniture
      this.addFurniture(scene, x, z, w, d, base);
    }); // end BUILDINGS.forEach
  }

  private addFurniture(scene: Scene, x: number, z: number, w: number, d: number, base: number) {
    const table = createBevelBox(`furn_tbl_${x}_${z}`,
      { width: 1.2, height: 0.05, depth: 0.7, bevel: 0.012 }, scene);
    table.position.set(x + w * 0.15, base + 0.75, z - d * 0.15);
    table.material = this.woodMat;
    this.shadowCasters.push(table);

    // Military crate (Poly Haven model, placed in init())
    this.crateSpots.push({ x: x - w * 0.20, y: base, z: z + d * 0.20, rot: (Math.abs(x * 3 + z) % 4) * Math.PI / 2 });
  }

  private crateSpots: Array<{ x: number; y: number; z: number; rot: number }> = [];

  /** Photo-scanned military crates inside the houses. */
  private async dressInteriors(scene: Scene) {
    const FILES = ["environment/polyhaven/wooden_military_crate.glb", "environment/polyhaven/old_military_crate.glb"];
    const hub = ModelHub.get(scene);
    await hub.preload(FILES);
    await Promise.all(this.crateSpots.map(async (c, i) => {
      const file = FILES[i % FILES.length];
      const inst = await hub.instantiate(file, {
        fit: { size: file.includes("wooden") ? 1.0 : 0.8, axis: "max", anchor: "ground" },
        // Indoors: only seen from close by, through a door or window
        instanced: { farAt: 15, hideAt: 60, receiveShadows: true },
        onMesh: (m) => { m.isPickable = false; },
      });
      if (!inst) return;
      inst.root.position.set(c.x, c.y, c.z);
      inst.root.rotation.y = c.rot;
      inst.freeze();
    }));
  }

  /** Abandoned cars and street clutter, where shared COVER_PROPS put their colliders. */
  private async buildCover(scene: Scene, onShadowCaster?: (m: AbstractMesh) => void) {
    const CARS = [
      "vehicles/abandoned/sedan-abandoned-grey.glb",
      "vehicles/abandoned/suv-abandoned-black.glb",
      "vehicles/abandoned/sedan-wrecked.glb",
      "vehicles/abandoned/suv-burned.glb",
    ];
    // Model file, extra yaw to put its long side along +Z, and how to fit it.
    const MODEL: Record<Exclude<CoverKind, "car">, { file: string; yaw: number }> = {
      barrel:   { file: "environment/polyhaven/barrel_01.glb",       yaw: 0 },
      crate:    { file: "environment/polyhaven/wooden_crate_02.glb", yaw: 0 },
      utility:  { file: "environment/polyhaven/utility_box_02.glb",  yaw: Math.PI / 2 },
      trashcan: { file: "environment/polyhaven/metal_trash_can.glb", yaw: 0 },
    };
    const hub = ModelHub.get(scene);
    await Promise.all(COVER_PROPS.map(async (c, i) => {
      const size = COVER_SIZES[c.kind];
      const isCar = c.kind === "car";
      const file = isCar ? CARS[c.variant % CARS.length] : MODEL[c.kind as Exclude<CoverKind, "car">].file;
      const inst = await hub.instantiate(file, {
        rotation: isCar ? undefined : new Vector3(0, MODEL[c.kind as Exclude<CoverKind, "car">].yaw + c.variant * 0.6, 0),
        // Cars are fitted to their length, everything else to its height.
        fit: isCar ? { size: size.len, axis: "z", anchor: "ground" } : { size: size.h, axis: "y", anchor: "ground" },
        // Cover stays visible at any range; only its detail drops.
        instanced: { farAt: isCar ? 35 : 20, receiveShadows: true },
        onMesh: (m) => {
          onShadowCaster?.(m);
          this.shadowCasters.push(m as Mesh);
        },
      });
      if (!inst) return;
      inst.root.name = `cover_${c.kind}_${i}`;
      inst.root.position.set(c.x, getTerrainHeight(c.x, c.z) + c.base, c.z);
      inst.root.rotation.y = c.rot;
      inst.freeze();
    }));
  }

  private async scatterTerrainRocks(scene: Scene, onShadowCaster?: (m: AbstractMesh) => void) {
    // Photo-scanned Poly Haven rocks from modelhub, fitted to metres when placed.
    const ROCK_FILES = [
      "environment/polyhaven/boulder_01.glb",
      "environment/polyhaven/rock_moss_set_01.glb",
      "environment/polyhaven/rock_moss_set_02.glb",
    ];
    const hub = ModelHub.get(scene);
    const loaded = await Promise.all(ROCK_FILES.map(f => hub.load(f)));
    const templates = new Map<string, true>();
    ROCK_FILES.forEach((f, i) => { if (loaded[i]) templates.set(f, true); });
    if (templates.size === 0) return;

    // Deterministic scatter positions: 60 rocks spread around the map edges
    // and in open areas between buildings. Avoid city blocks (|x|<90 && |z|<90).
    const positions: Array<{ x: number; z: number; scale: number; rot: number; file: string }> = [];
    const fileKeys = [...templates.keys()];
    const SEEDS = [
      [  85,  95], [ -92,  80], [  78, -88], [ -80, -90],
      [ 110,  20], [-115,  15], [  20, 110], [ -18,-108],
      [ 130,  55], [-125,  60], [  60, 128], [ -65,-130],
      [ 145,  10], [-140,   5], [  10, 145], [ -12,-142],
      [ 105,  75], [-108,  82], [  75, 105], [ -78,-110],
      [ 120,  35], [-118,  40], [  35, 122], [ -38,-120],
      [  93, -65], [ -95, -70], [ -65,  92], [  68, -93],
      [ 155,  30], [-150,  28], [  28, 152], [ -32,-155],
      [ 170,  50], [-168,  45], [  50, 168], [ -55,-170],
      [  88,  88], [ -90,  85], [  85, -88], [ -86, -92],
      [ 100,   0], [-100,   0], [   0, 100], [   0,-100],
      [ 140,  80], [-138,  75], [  80, 140], [ -82,-140],
      [ 160, -40], [-162, -45], [ -40, 158], [  42,-162],
      [ 175,   0], [-175,   0], [   0, 175], [   0,-175],
      [ 190,  20], [-188,  18], [  20, 192], [ -22,-190],
    ];

    for (let i = 0; i < SEEDS.length; i++) {
      const [sx, sz] = SEEDS[i];
      // Skip positions inside the city block grid
      if (Math.abs(sx) < 88 && Math.abs(sz) < 88) continue;
      const fileIdx = i % fileKeys.length;
      const scale = 0.6 + (i % 5) * 0.25;   // 0.6 – 1.6×
      const rot = (i * 37) % 360;             // pseudo-random rotation
      positions.push({ x: sx, z: sz, scale, rot: (rot * Math.PI) / 180, file: fileKeys[fileIdx] });
    }

    await Promise.all(positions.map(async ({ x, z, scale, rot, file }) => {
      const inst = await hub.instantiate(file, {
        // The moss set is a wide, flat cluster; the single rocks are taller.
        fit: file.includes("moss_set")
          ? { size: 4 * scale, axis: "max", anchor: "ground" }
          : { size: 1.6 * scale, axis: "max", anchor: "ground" },
        instanced: { farAt: 25, receiveShadows: true },
        onMesh: (m) => {
          onShadowCaster?.(m);
          this.shadowCasters.push(m as Mesh);
          this.shadowReceivers.push(m as Mesh);
        },
      });
      if (!inst) return;
      inst.root.name = `rock_${x}_${z}`;
      // Sink slightly so rocks sit in the slope instead of floating on it.
      inst.root.position.set(x, getTerrainHeight(x, z) - 0.1 * scale, z);
      inst.root.rotation.y = rot;
      inst.freeze();
    }));
  }

  /**
   * Woodland beyond the playable edge, so the horizon is a tree line rather
   * than the end of the map. Thin instances keep it to a few draw calls.
   */
  private async buildForestRing(scene: Scene) {
    const FILES = [
      "environment/trees/pine_medium.glb", "environment/trees/pine_large.glb",
      "environment/trees/oak_medium.glb", "environment/trees/ash_large.glb",
    ];
    const half = WORLD_SIZE / 2;
    const COUNT = quality.initial.forestTrees;
    const hub = ModelHub.get(scene);
    await keepFoliageAtDistance(hub, FILES);
    const placements: Matrix[][] = FILES.map(() => []);
    for (let i = 0; i < COUNT * 4 && placements.flat().length < COUNT; i++) {
      // Points in a band 12–110 m outside the edge, densest near it
      const ang = hash2(i, 3) * Math.PI * 2;
      const out = 12 + Math.pow(hash2(i, 11), 2.2) * 98;
      const r = half + out;
      // Push the circle point onto the square ring
      let x = Math.cos(ang) * r * 1.42, z = Math.sin(ang) * r * 1.42;
      const sc = r / Math.max(Math.abs(x), Math.abs(z));
      x *= sc; z *= sc;
      x += (hash2(i, 5) - 0.5) * 20; z += (hash2(i, 9) - 0.5) * 20;
      if (Math.max(Math.abs(x), Math.abs(z)) < half + 10) continue;
      const f = Math.floor(hash2(i, 13) * FILES.length);
      const height = 9 + hash2(i, 17) * 9;
      const m = Matrix.Compose(
        new Vector3(height, height * (0.9 + hash2(i, 19) * 0.2), height),
        Quaternion_FromYaw(hash2(i, 23) * Math.PI * 2),
        new Vector3(x, worldHeight(x, z) - 0.2, z),
      );
      placements[f].push(m);
    }
    await Promise.all(FILES.map(async (file, fi) => {
      if (placements[fi].length === 0) return;
      // One template fitted to 1 m tall; each placement scales it to its height.
      // Never closer than ~12 m and mostly far off: the coarse LOD is plenty.
      const inst = await hub.instantiate(file, { variant: "far", fit: { size: 1, axis: "y", anchor: "base" } });
      if (!inst) return;
      inst.root.computeWorldMatrix(true);
      for (const mesh of inst.meshes) {
        if (!(mesh instanceof Mesh) || mesh.getTotalVertices() === 0) continue;
        const w = mesh.computeWorldMatrix(true).clone();
        const wInv = w.clone().invert();
        // Thin-instance matrices apply before the mesh's own world matrix:
        // v·W·P (fit, then place) == v·(W·P·W⁻¹)·W
        const fixed = placements[fi].map(p => w.multiply(p).multiply(wInv));
        mesh.thinInstanceAdd(fixed, true);
        mesh.thinInstanceRefreshBoundingInfo(false);
        mesh.receiveShadows = false;
        mesh.isPickable = false;
        mesh.alwaysSelectAsActiveMesh = true;
      }
      inst.root.freezeWorldMatrix();
    }));
  }

  /** Boulders half-buried in the grassy berm around the edge. */
  private async scatterBermRocks(scene: Scene) {
    const FILES = ["environment/polyhaven/boulder_01.glb", "environment/polyhaven/rock_moss_set_02.glb"];
    const hub = ModelHub.get(scene);
    const half = WORLD_SIZE / 2;
    const N = quality.initial.bermRocks;
    await Promise.all(Array.from({ length: N }, async (_, i) => {
      const side = i % 4;
      const along = (hash2(i, 31) - 0.5) * (WORLD_SIZE + 40);
      const out = 3 + hash2(i, 37) * 22;
      const x = side === 0 ? half + out : side === 1 ? -half - out : along;
      const z = side === 2 ? half + out : side === 3 ? -half - out : along;
      const file = FILES[i % FILES.length];
      const size = (file.includes("moss") ? 3 : 1.5) * (0.6 + hash2(i, 41) * 1.4);
      const inst = await hub.instantiate(file, {
        fit: { size, axis: "max", anchor: "ground" },
        instanced: { farAt: 25, receiveShadows: true },
        onMesh: (m) => { m.isPickable = false; },
      });
      if (!inst) return;
      inst.root.position.set(x, worldHeight(x, z) - size * 0.2, z);
      inst.root.rotation.y = hash2(i, 43) * Math.PI * 2;
      inst.freeze();
    }));
  }

  private async buildTrees(scene: Scene, onShadowCaster?: (m: AbstractMesh) => void) {
    // Realistic EZ-Tree trees from modelhub, fitted to a height in metres.
    const TREE_FILES = [
      "environment/trees/pine_medium.glb",
      "environment/trees/oak_medium.glb",
      "environment/trees/pine_large.glb",
      "environment/trees/ash_large.glb",
    ];
    const hub = ModelHub.get(scene);
    await hub.preload(TREE_FILES);
    await keepFoliageAtDistance(hub, TREE_FILES);

    // Positions are shared with the physics so trunks are solid. "base" keeps
    // each model's own trunk origin on the collider instead of its bbox centre.
    await Promise.all(TREE_POSITIONS.map(async (tp, i) => {
      const seed = Math.abs(Math.round(tp.x * 3 + tp.z * 5) + i * 31);
      const file = TREE_FILES[seed % TREE_FILES.length];
      const height = 8 + (seed % 5); // 8–12 m
      const inst = await hub.instantiate(file, {
        fit: { size: height, axis: "y", anchor: "base" },
        instanced: { farAt: 45, receiveShadows: true },
        onMesh: (m) => { onShadowCaster?.(m); },
      });
      if (!inst) return;
      inst.root.name = `tree_${tp.x}_${tp.z}`;
      inst.root.position.set(tp.x, getTerrainHeight(tp.x, tp.z), tp.z);
      inst.root.rotation.y = tp.rot;
      inst.freeze();
    }));
  }
}

// ── Helpers ────────────────────────────────────────────────────────────────

/**
 * Alpha-tested leaves vanish in the distance because mipmapping averages
 * their alpha below the cut-off, leaving bare sticks on the horizon. A lower
 * cut-off keeps canopies full at range.
 */
async function keepFoliageAtDistance(hub: ModelHub, files: string[]) {
  for (const f of files) {
    const c = await hub.load(f);
    for (const m of c?.materials ?? []) {
      const pm = m as Material & { alphaCutOff?: number; twoSidedLighting?: boolean };
      if (m.transparencyMode === Material.MATERIAL_ALPHATEST || (pm.alphaCutOff !== undefined && m.needAlphaTesting())) {
        pm.alphaCutOff = 0.22;
        pm.twoSidedLighting = true;
      }
    }
  }
}

function Quaternion_FromYaw(yaw: number) {
  return Vector3.Zero().set(0, yaw, 0).toQuaternion();
}

/** Deterministic hash → [0, 1). */
function hash2(a: number, b: number): number {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

function valueNoise(x: number, z: number): number {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm(x: number, z: number): number {
  return valueNoise(x, z) * 0.5 + valueNoise(x * 2.03 + 5.2, z * 2.03 - 1.7) * 0.3 + valueNoise(x * 4.1 - 3.3, z * 4.1 + 8.8) * 0.2;
}

/**
 * Height of the visible landscape. Inside the playable square it is exactly
 * the shared terrain the physics uses; outside it rises into a berm (behind
 * the invisible boundary wall) and then rolling hills.
 */
function worldHeight(x: number, z: number): number {
  const half = WORLD_SIZE / 2;
  const d = Math.max(Math.abs(x), Math.abs(z)) - half;
  if (d <= 0) return getTerrainHeight(x, z);
  const edgeH = getTerrainHeight(Math.max(-half, Math.min(half, x)), Math.max(-half, Math.min(half, z)));
  const berm = 9 * smoothstep(0, 35, d) + (fbm(x * 0.05, z * 0.05) - 0.5) * 3 * smoothstep(0, 10, d);
  const hills = fbm(x * 0.0035 + 1.3, z * 0.0035 - 4.1) * 70 * smoothstep(40, 500, d);
  return edgeH * (1 - smoothstep(0, 35, d)) + berm + hills;
}
