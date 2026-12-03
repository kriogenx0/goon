import {
  Scene, MeshBuilder, Mesh, VertexBuffer, VertexData,
  Color3, Vector3, TransformNode, AbstractMesh,
  StandardMaterial, DynamicTexture, SceneLoader,
} from "@babylonjs/core";
import "@babylonjs/loaders/glTF";
import { ModelHub } from "./ModelHub";
import {
  grassTexture, brickTexture, asphaltTexture, concreteTexture,
  roofTileTexture, woodGrainTexture, rockTexture, metalTexture,
  asphaltPlainTexture, plasterTexture,
} from "./TextureLibrary";
import {
  WORLD_SIZE, WALL_THICKNESS, BUILDINGS, getTerrainHeight,
  LAMP_POSITIONS, ROAD_RECTS, SIDEWALK_RECTS, ROAD_DASH_RECTS, SIDEWALK_TOP,
  TREE_POSITIONS, COVER_PROPS, COVER_SIZES, CoverKind,
} from "goon-shared";

export class ArenaMap {
  public shadowReceivers: Mesh[] = [];
  public shadowCasters: Mesh[] = [];

  private wallMat!: StandardMaterial;
  private floorMat!: StandardMaterial;
  private roofMat!: StandardMaterial;
  private woodMat!: StandardMaterial;
  private leafMat!: StandardMaterial;
  private rockMat!: StandardMaterial;
  private roadMat!: StandardMaterial;
  private sidewalkMat!: StandardMaterial;

  /** World-space texture tile size (m) per material name; default 2m. */
  private tileSize = new Map<string, number>();
  private shared = new Map<string, StandardMaterial>();

  constructor(private scene: Scene) {
    this.initMaterials(scene);
    this.buildGround(scene);
    const before = new Set(scene.meshes);
    this.buildCliff(scene);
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
    const groups = new Map<StandardMaterial, Mesh[]>();
    for (const m of scene.meshes) {
      if (before.has(m) || !(m instanceof Mesh) || !m.material) continue;
      const mat = m.material as StandardMaterial;
      if (!groups.has(mat)) groups.set(mat, []);
      groups.get(mat)!.push(m);
    }
    const casters = new Set(this.shadowCasters);
    const receivers = new Set(this.shadowReceivers);
    this.shadowCasters = this.shadowCasters.filter(m => !m.isDisposed() && before.has(m));
    this.shadowReceivers = this.shadowReceivers.filter(m => !m.isDisposed() && before.has(m));

    for (const [mat, meshes] of groups) {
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
    for (const mat of groups.keys()) {
      const tex = mat.diffuseTexture as any;
      if (tex) { tex.uScale = 1; tex.vScale = 1; }
      mat.freeze();
    }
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

  /** Material shared across all buildings, keyed by name. */
  private sharedMat(name: string, make: () => StandardMaterial): StandardMaterial {
    let m = this.shared.get(name);
    if (!m) { m = make(); this.shared.set(name, m); }
    return m;
  }

  /** Async phase: scatter terrain rocks and trees after construction. */
  async init(onShadowCaster?: (m: AbstractMesh) => void): Promise<void> {
    await Promise.all([
      this.scatterTerrainRocks(this.scene, onShadowCaster),
      this.buildTrees(this.scene, onShadowCaster),
      this.buildCover(this.scene, onShadowCaster),
      this.dressInteriors(this.scene),
    ]);
  }

  private initMaterials(scene: Scene) {
    const mkTex = (name: string, tex: DynamicTexture, uScale: number, vScale: number, spec = 0.04) => {
      const m = new StandardMaterial(name, scene);
      m.diffuseTexture = tex;
      (m.diffuseTexture as any).uScale = uScale;
      (m.diffuseTexture as any).vScale = vScale;
      m.specularColor = new Color3(spec, spec * 0.9, spec * 0.7);
      m.specularPower = 32;
      return m;
    };

    this.tileSize.set("wallMat", 3).set("floorMat", 2).set("roofMat", 2).set("woodMat", 1)
      .set("rockMat", 4).set("roadMat", 6).set("sidewalkMat", 2.5).set("cliffMat", 6);
    this.wallMat      = mkTex("wallMat",     brickTexture(scene),     4,  4,  0.08);
    this.floorMat     = mkTex("floorMat",    concreteTexture(scene),  2,  2,  0.04);
    this.roofMat      = mkTex("roofMat",     roofTileTexture(scene),  3,  3,  0.06);
    this.woodMat      = mkTex("woodMat",     woodGrainTexture(scene), 3,  3,  0.06);
    this.leafMat      = (()=>{ const m=new StandardMaterial("leafMat",scene); m.diffuseColor=new Color3(0.22,0.50,0.15); m.specularColor=Color3.Black(); return m; })();
    this.rockMat      = mkTex("rockMat",     rockTexture(scene),      2,  2,  0.05);
    this.roadMat      = mkTex("roadMat",     asphaltPlainTexture(scene), 1, 1, 0.05);
    this.sidewalkMat  = mkTex("sidewalkMat", concreteTexture(scene),  2,  2,  0.04);
  }

  private buildGround(scene: Scene) {
    const ground = MeshBuilder.CreateGround("ground", {
      width: WORLD_SIZE, height: WORLD_SIZE,
      subdivisions: 120, // 120² = 14K triangles (was 180² = 32K) — still smooth
      updatable: true,
    }, scene);

    const positions = ground.getVerticesData(VertexBuffer.PositionKind)!;
    for (let i = 0; i < positions.length; i += 3) {
      positions[i + 1] = getTerrainHeight(positions[i], positions[i + 2]);
    }
    ground.updateVerticesData(VertexBuffer.PositionKind, positions);
    ground.createNormals(true);

    const mat = new StandardMaterial("groundMat", scene);
    mat.diffuseTexture = grassTexture(scene);
    (mat.diffuseTexture as any).uScale = 40;
    (mat.diffuseTexture as any).vScale = 40;
    mat.diffuseColor = new Color3(0.78, 0.82, 0.68);   // tame the neon green
    mat.specularColor = new Color3(0.02, 0.03, 0.01);
    mat.specularPower = 64;
    ground.material = mat;
    ground.receiveShadows = true;
    this.shadowReceivers.push(ground);
  }

  private buildCliff(scene: Scene) {
    const CLIFF_H = 12;
    const half = WORLD_SIZE / 2;
    const cw = 4;
    const mat = new StandardMaterial("cliffMat", scene);
    mat.diffuseTexture = rockTexture(scene);
    (mat.diffuseTexture as any).uScale = 8;
    (mat.diffuseTexture as any).vScale = 2;
    mat.specularColor = new Color3(0.04, 0.03, 0.02);
    mat.specularPower = 48;

    const walls: Array<[number, number, number, number, number, number]> = [
      // Rock walls rising ~9m above the map edge so the world doesn't end in a void
      [0, CLIFF_H / 2 - 3,  half + cw / 2, WORLD_SIZE + cw * 2, CLIFF_H, cw],
      [0, CLIFF_H / 2 - 3, -half - cw / 2, WORLD_SIZE + cw * 2, CLIFF_H, cw],
      [ half + cw / 2, CLIFF_H / 2 - 3, 0, cw, CLIFF_H, WORLD_SIZE],
      [-half - cw / 2, CLIFF_H / 2 - 3, 0, cw, CLIFF_H, WORLD_SIZE],
    ];
    walls.forEach(([x, y, z, w, h, d], i) => {
      const m = MeshBuilder.CreateBox(`cliff_${i}`, { width: w, height: h, depth: d }, scene);
      m.position.set(x, y, z);
      m.material = mat;
      this.shadowCasters.push(m);
    });
  }

  private buildStreets(scene: Scene) {
    const lineMat = (name: string, c: Color3) => {
      const m = new StandardMaterial(name, scene);
      m.diffuseColor = c;
      m.specularColor = new Color3(0.05, 0.05, 0.05);
      return m;
    };
    const dashMat = lineMat("roadDashMat", new Color3(0.85, 0.72, 0.12));
    const edgeMat = lineMat("roadEdgeMat", new Color3(0.82, 0.82, 0.80));
    const flat = (name: string, r: { x: number; z: number; w: number; d: number }, y: number, mat: StandardMaterial) => {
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
      const sw = MeshBuilder.CreateBox(`sw_${i}`, { width: r.w, height: SIDEWALK_TOP, depth: r.d }, scene);
      sw.position.set(r.x, SIDEWALK_TOP / 2, r.z);
      sw.material = this.sidewalkMat;
      sw.receiveShadows = true;
      this.shadowReceivers.push(sw);
    });
  }

  private buildStreetFurniture(scene: Scene) {
    // Street lamps
    const poleMat = new StandardMaterial("poleMat", scene);
    poleMat.diffuseColor  = new Color3(0.35, 0.35, 0.38);
    poleMat.specularColor = Color3.Black();

    const lightMat = new StandardMaterial("lampMat", scene);
    lightMat.emissiveColor   = new Color3(1.0, 0.92, 0.70);
    lightMat.disableLighting = true;

    for (let i = 0; i < LAMP_POSITIONS.length; i++) {
      const { x, z } = LAMP_POSITIONS[i];
      const groundY = 0;

      // Pole
      const pole = MeshBuilder.CreateCylinder(`lamp_pole_${i}`,
        { height: 5, diameter: 0.12, tessellation: 8 }, scene);
      pole.position.set(x, groundY + 2.5, z);
      pole.material = poleMat;
      this.shadowCasters.push(pole);

      // Arm extending over road
      const arm = MeshBuilder.CreateBox(`lamp_arm_${i}`,
        { width: 0.08, height: 0.08, depth: 1.2 }, scene);
      arm.position.set(x, groundY + 4.9, z + 0.6);
      arm.material = poleMat;

      // Lamp head
      const head = MeshBuilder.CreateBox(`lamp_head_${i}`,
        { width: 0.35, height: 0.18, depth: 0.5 }, scene);
      head.position.set(x, groundY + 4.75, z + 1.1);
      head.material = lightMat;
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
                            mat: StandardMaterial, doorOnThisWall = false): Mesh => {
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

    // Muted suburban palette (tints over a light plaster/concrete texture)
    const WALL_PALETTE = [
      new Color3(1.00, 0.97, 0.90), new Color3(0.93, 0.86, 0.74),
      new Color3(0.80, 0.86, 0.88), new Color3(0.95, 0.90, 0.84),
      new Color3(0.86, 0.80, 0.72),
    ];
    const ROOF_PALETTE = [
      new Color3(1.0, 0.62, 0.50), new Color3(0.55, 0.55, 0.60), new Color3(0.70, 0.48, 0.38),
    ];

    const add = (
      name: string, opts: object, pos: [number, number, number],
      mat: StandardMaterial,
      cast = true, receive = true,
    ) => {
      const m = MeshBuilder.CreateBox(name, opts, scene);
      m.position.set(...pos);
      m.material = mat;
      m.receiveShadows = receive;
      if (cast) this.shadowCasters.push(m);
      if (receive) this.shadowReceivers.push(m);
      return m;
    };

    const doorMat = new StandardMaterial("bldDoorMat", scene);
    doorMat.diffuseTexture = woodGrainTexture(scene);
    doorMat.diffuseColor = new Color3(0.75, 0.55, 0.38);
    doorMat.specularColor = new Color3(0.04, 0.03, 0.02);
    this.tileSize.set(doorMat.name, 1);
    // Glass: dark, glossy so the sky glints off it
    const winMat = new StandardMaterial("bldWinMat", scene);
    winMat.diffuseColor  = new Color3(0.06, 0.09, 0.13);
    winMat.specularColor = new Color3(0.9, 0.9, 0.95);
    winMat.specularPower = 128;
    winMat.emissiveColor = new Color3(0.03, 0.05, 0.08);

    BUILDINGS.forEach((b, idx) => {
      const { name, x, z, w, d, h } = b;
      const cy = h / 2;
      const doorH = 2.2;
      const base = 0;

      // Shared materials (a small palette) so buildings merge into a handful of draw calls
      const wallMat = this.sharedMat(`bldWall_${idx % WALL_PALETTE.length}`, () => {
        const m = new StandardMaterial(`bldWall_${idx % WALL_PALETTE.length}`, scene);
        m.diffuseTexture = plasterTexture(scene);
        m.diffuseColor = WALL_PALETTE[idx % WALL_PALETTE.length];
        m.specularColor = new Color3(0.03, 0.03, 0.03);
        m.specularPower = 16;
        this.tileSize.set(m.name, 4);
        return m;
      });
      const roofMat = this.sharedMat(`bldRoof_${idx % ROOF_PALETTE.length}`, () => {
        const m = new StandardMaterial(`bldRoof_${idx % ROOF_PALETTE.length}`, scene);
        m.diffuseTexture = roofTileTexture(scene);
        m.diffuseColor = ROOF_PALETTE[idx % ROOF_PALETTE.length];
        m.specularColor = new Color3(0.06, 0.05, 0.04);
        m.specularPower = 24;
        this.tileSize.set(m.name, 2);
        return m;
      });

      // Floor
      add(`${name}_fl`, { width: w, height: t, depth: d }, [x, base + t / 2, z], this.floorMat);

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

      if (pitchInZ) {
        // Ridge along X, panels tilt in Z
        const rfA = MeshBuilder.CreateBox(`${name}_rfA`, { width: ridgeLen + 0.4, height: t, depth: panelLen }, scene);
        rfA.rotation.x = angle;
        rfA.position.set(x, panelCentreY, z + halfShift);
        rfA.material = roofMat; rfA.receiveShadows = true; this.shadowCasters.push(rfA);

        const rfB = MeshBuilder.CreateBox(`${name}_rfB`, { width: ridgeLen + 0.4, height: t, depth: panelLen }, scene);
        rfB.rotation.x = -angle;
        rfB.position.set(x, panelCentreY, z - halfShift);
        rfB.material = roofMat; rfB.receiveShadows = true; this.shadowCasters.push(rfB);

        const ridge = MeshBuilder.CreateBox(`${name}_ridge`, { width: ridgeLen + 0.4, height: t * 1.5, depth: t * 1.5 }, scene);
        ridge.position.set(x, base + h + ridgeH - t * 0.5, z);
        ridge.material = roofMat; this.shadowCasters.push(ridge);
      } else {
        // Ridge along Z, panels tilt in X
        const rfA = MeshBuilder.CreateBox(`${name}_rfA`, { width: panelLen, height: t, depth: ridgeLen + 0.4 }, scene);
        rfA.rotation.z = -angle;
        rfA.position.set(x + halfShift, panelCentreY, z);
        rfA.material = roofMat; rfA.receiveShadows = true; this.shadowCasters.push(rfA);

        const rfB = MeshBuilder.CreateBox(`${name}_rfB`, { width: panelLen, height: t, depth: ridgeLen + 0.4 }, scene);
        rfB.rotation.z = angle;
        rfB.position.set(x - halfShift, panelCentreY, z);
        rfB.material = roofMat; rfB.receiveShadows = true; this.shadowCasters.push(rfB);

        const ridge = MeshBuilder.CreateBox(`${name}_ridge`, { width: t * 1.5, height: t * 1.5, depth: ridgeLen + 0.4 }, scene);
        ridge.position.set(x, base + h + ridgeH - t * 0.5, z);
        ridge.material = roofMat; this.shadowCasters.push(ridge);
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

      // Windows — dark glass panes on the long eave walls only

      const woy = base + h * 0.55;

      if (pitchInZ) {
        // pitchInZ: N and S are the long eave walls (width = w along X)
        const winCountNS = Math.max(1, Math.floor(w / 3));
        for (let wi = 0; wi < winCountNS; wi++) {
          const wox = x - w / 2 + (wi + 0.5) * (w / winCountNS);
          for (const [wz, side] of [[z + d / 2 + 0.01, "N"], [z - d / 2 - 0.01, "S"]] as [number, string][]) {
            const win = MeshBuilder.CreateBox(`${name}_win_${wi}_${side}`,
              { width: 0.7, height: 0.6, depth: 0.05 }, scene);
            win.position.set(wox, woy, wz);
            win.material = winMat;
          }
        }
      } else {
        // !pitchInZ: E and W are the long eave walls (depth = d along Z)
        const winCountEW = Math.max(1, Math.floor(d / 3));
        for (let wi = 0; wi < winCountEW; wi++) {
          const woz = z - d / 2 + (wi + 0.5) * (d / winCountEW);
          for (const [wx, side] of [[x + w / 2 + 0.01, "E"], [x - w / 2 - 0.01, "W"]] as [number, string][]) {
            const win = MeshBuilder.CreateBox(`${name}_win_${wi}_${side}`,
              { width: 0.05, height: 0.6, depth: 0.7 }, scene);
            win.position.set(wx, woy, woz);
            win.material = winMat;
          }
        }
      }

      // Simple furniture
      this.addFurniture(scene, x, z, w, d, base);
    }); // end BUILDINGS.forEach
  }

  private addFurniture(scene: Scene, x: number, z: number, w: number, d: number, base: number) {
    const table = MeshBuilder.CreateBox(`furn_tbl_${x}_${z}`,
      { width: 1.2, height: 0.05, depth: 0.7 }, scene);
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
        onMesh: (m) => { m.receiveShadows = true; m.isPickable = false; },
      });
      if (!inst) return;
      inst.root.position.set(c.x, c.y, c.z);
      inst.root.rotation.y = c.rot;
      inst.root.freezeWorldMatrix();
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
        onMesh: (m) => {
          m.receiveShadows = true;
          onShadowCaster?.(m);
          this.shadowCasters.push(m as Mesh);
        },
      });
      if (!inst) return;
      inst.root.name = `cover_${c.kind}_${i}`;
      inst.root.position.set(c.x, getTerrainHeight(c.x, c.z) + c.base, c.z);
      inst.root.rotation.y = c.rot;
      inst.root.freezeWorldMatrix();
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
        onMesh: (m) => {
          m.receiveShadows = true;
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

    // Positions are shared with the physics so trunks are solid. "base" keeps
    // each model's own trunk origin on the collider instead of its bbox centre.
    await Promise.all(TREE_POSITIONS.map(async (tp, i) => {
      const seed = Math.abs(Math.round(tp.x * 3 + tp.z * 5) + i * 31);
      const file = TREE_FILES[seed % TREE_FILES.length];
      const height = 8 + (seed % 5); // 8–12 m
      const inst = await hub.instantiate(file, {
        fit: { size: height, axis: "y", anchor: "base" },
        onMesh: (m) => { m.receiveShadows = true; onShadowCaster?.(m); },
      });
      if (!inst) return;
      inst.root.name = `tree_${tp.x}_${tp.z}`;
      inst.root.position.set(tp.x, getTerrainHeight(tp.x, tp.z), tp.z);
      inst.root.rotation.y = tp.rot;
      inst.root.freezeWorldMatrix();
    }));
  }
}
