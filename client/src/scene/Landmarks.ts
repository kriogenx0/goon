import {
  Scene, Mesh, MeshBuilder, VertexData, VertexBuffer, Material, Matrix, Quaternion, Vector3, Color3, AbstractMesh,
} from "@babylonjs/core";
import { ModelHub, ModelInstance } from "./ModelHub";
import { surface, plainPBR } from "../materials/Surfaces";
import { isHighQuality } from "./Quality";
import {
  STRUCTURE_BOXES, DECOR, POI_PROPS, WOOD_TREES, DIRT_ROADS,
  StructMat, PoiPropKind, Decor, getTerrainHeight,
} from "goon-shared";

/**
 * Draws the points of interest from the shared layout in pois.ts:
 * - every solid box of a material goes into one mesh (a handful of draw
 *   calls for ~1,100 boxes), with world-space UVs and baked weathering;
 * - landmarks that aren't boxes (radio mast, silos, water tower, pitched
 *   roofs, spire) are merged per material the same way;
 * - repeated models (barriers, shelves, cars, rocks, woodland trees) are
 *   thin instances: one draw call per model part however many are placed.
 */
export class Landmarks {
  private mats = new Map<string, Material>();
  private tile = new Map<string, number>();

  constructor(private scene: Scene) {}

  async build(onShadowCaster?: (m: AbstractMesh) => void): Promise<void> {
    const cast = (m: AbstractMesh) => { m.receiveShadows = true; onShadowCaster?.(m); };
    this.buildStructures(cast);
    this.buildDecor(cast);
    this.buildRoads();
    await Promise.all([this.buildProps(cast), this.buildWoods(cast)]);
  }

  // ── Materials ──────────────────────────────────────────────────────────────

  private mat(name: string): Material {
    const hit = this.mats.get(name);
    if (hit) return hit;
    const s = this.scene;
    let m: Material;
    switch (name) {
      case "concrete": m = surface(s, "poiConcrete", { set: "concrete_wall_008", noise: 0.08, noiseSize: 5, macroStrength: 0.45 }); this.tile.set(name, 3); break;
      case "brick":    m = surface(s, "poiBrick",    { set: "red_brick_03", noise: 0.06, noiseSize: 4, macroStrength: 0.35 }); this.tile.set(name, 2.2); break;
      case "plaster":  m = surface(s, "poiPlaster",  { set: "white_stucco", noise: 0.09, noiseSize: 2.5, macroStrength: 0.45, bump: 1.6 }); this.tile.set(name, 3); break;
      case "metal":    m = surface(s, "poiMetal",    { set: "corrugated_iron_02", noise: 0.1, noiseSize: 4, macroStrength: 0.5 }); this.tile.set(name, 2.4); break;
      case "wood":     m = surface(s, "poiWood",     { set: "weathered_planks", noise: 0.06 }); this.tile.set(name, 1.6); break;
      case "paving":   m = surface(s, "poiPaving",   { set: "concrete_pavement", tint: new Color3(0.92, 0.9, 0.86), noise: 0.1, noiseSize: 8, macroStrength: 0.55 }); this.tile.set(name, 3); break;
      case "gravel":   m = surface(s, "poiGravel",   { set: "gravel_road", noise: 0.12, noiseSize: 10, macroStrength: 0.6 }); this.tile.set(name, 3); break;
      case "sandbag":  m = surface(s, "poiSandbag",  { set: "gravel_road", tint: new Color3(1.35, 1.25, 1.0), noise: 0.1, noiseSize: 1.5, roughness: 1 }); this.tile.set(name, 0.9); break;
      case "hay":      m = surface(s, "poiHay",      { set: "weathered_planks", tint: new Color3(2.3, 1.95, 0.95), noise: 0.15, noiseSize: 1 }); this.tile.set(name, 0.8); break;
      case "steel":    m = plainPBR(s, "poiSteel", new Color3(0.55, 0.56, 0.57), 0.5, 0.75); this.tile.set(name, 1); break;
      case "tiles":    m = surface(s, "poiRoofTiles", { set: "clay_roof_tiles_02", tint: new Color3(0.8, 0.7, 0.66), noise: 0.1, noiseSize: 5 }); this.tile.set(name, 2.5); break;
      case "slate":    m = surface(s, "poiSlate",    { set: "grey_roof_tiles", noise: 0.1, noiseSize: 5 }); this.tile.set(name, 2); break;
      case "roofMetal": m = surface(s, "poiRoofMetal", { set: "corrugated_iron_02", tint: new Color3(0.75, 0.72, 0.68), noise: 0.1 }); this.tile.set(name, 2.4); break;
      case "paintWhite": m = plainPBR(s, "poiPaintWhite", new Color3(0.82, 0.82, 0.8), 0.7, 0); this.tile.set(name, 1); break;
      case "paintRed":   m = plainPBR(s, "poiPaintRed", new Color3(0.62, 0.1, 0.08), 0.6, 0.2); this.tile.set(name, 1); break;
      case "tankPaint":  m = plainPBR(s, "poiTankPaint", new Color3(0.62, 0.68, 0.7), 0.55, 0.5); this.tile.set(name, 1); break;
      default: throw new Error(`no material ${name}`);
    }
    this.mats.set(name, m);
    return m;
  }

  // ── Solid boxes ────────────────────────────────────────────────────────────

  private buildStructures(cast: (m: AbstractMesh) => void) {
    const groups = new Map<StructMat, Geo>();
    const WEATHER: Partial<Record<StructMat, { vary: number; grime: number }>> = {
      concrete: { vary: 0.06, grime: 0.25 }, brick: { vary: 0.05, grime: 0.2 }, plaster: { vary: 0.05, grime: 0.22 },
      metal: { vary: 0.08, grime: 0.15 }, wood: { vary: 0.08, grime: 0.15 }, sandbag: { vary: 0.1, grime: 0.05 },
      hay: { vary: 0.12, grime: 0.0 }, steel: { vary: 0.04, grime: 0.1 },
    };
    for (const s of STRUCTURE_BOXES) {
      if (s.mat === "hidden") continue;
      if (!groups.has(s.mat)) groups.set(s.mat, new Geo());
      const w = WEATHER[s.mat] ?? { vary: 0.04, grime: 0.1 };
      const k = 1 + (hash2(Math.round(s.x * 3.1), Math.round(s.z * 2.7 + s.y * 5)) - 0.5) * 2 * w.vary;
      const t = s.tint ?? [1, 1, 1];
      const ground = getTerrainHeight(s.x, s.z);
      groups.get(s.mat)!.box(s.x, s.y, s.z, s.w, s.h, s.d, [t[0] * k, t[1] * k, t[2] * k], ground, w.grime);
    }
    for (const [mat, geo] of groups) {
      const m = geo.toMesh(`poi_${mat}`, this.scene, this.mat(mat), this.tile.get(mat) ?? 2);
      cast(m);
    }
  }

  // ── Landmarks that aren't boxes ───────────────────────────────────────────

  private buildDecor(cast: (m: AbstractMesh) => void) {
    const parts = new Map<string, Mesh[]>();
    const add = (mat: string, m: Mesh, tint: readonly [number, number, number] = [1, 1, 1]) => {
      m.computeWorldMatrix(true);
      m.bakeCurrentTransformIntoVertices();
      paint(m, tint);
      if (!parts.has(mat)) parts.set(mat, []);
      parts.get(mat)!.push(m);
    };
    const flat = new Map<string, Geo>();
    const flatBox = (mat: string, x: number, y: number, z: number, w: number, h: number, d: number, tint: [number, number, number] = [1, 1, 1]) => {
      if (!flat.has(mat)) flat.set(mat, new Geo());
      flat.get(mat)!.box(x, y, z, w, h, d, tint, y - h / 2, 0);
    };
    const s = this.scene;

    for (const d of DECOR) {
      switch (d.kind) {
        case "groundPatch":
          flatBox(d.mat, d.x, d.y, d.z, d.w, 0.02, d.d);
          break;
        case "helipad": {
          flatBox("paving", d.x, d.y, d.z, d.size, 0.02, d.size, [0.8, 0.8, 0.78]);
          const L = d.size * 0.45, lw = 0.6, y = d.y + 0.015;
          flatBox("paintWhite", d.x - L * 0.35, y, d.z, lw, 0.02, L);
          flatBox("paintWhite", d.x + L * 0.35, y, d.z, lw, 0.02, L);
          flatBox("paintWhite", d.x, y, d.z, L * 0.7, 0.02, lw);
          const r = d.size / 2 - 0.6;
          for (const [ox, oz, w, dd] of [[0, r, d.size - 1.2, 0.3], [0, -r, d.size - 1.2, 0.3], [r, 0, 0.3, d.size - 1.2], [-r, 0, 0.3, d.size - 1.2]]) {
            flatBox("paintWhite", d.x + ox, y, d.z + oz, w, 0.02, dd);
          }
          break;
        }
        case "mast": this.mast(d, add); break;
        case "drape": this.drape(d.x, d.z, d.radius); break;
        case "silo": {
          const c = MeshBuilder.CreateCylinder("silo", { diameter: d.radius * 2, height: d.height, tessellation: 28 }, s);
          c.position.set(d.x, d.y + d.height / 2, d.z);
          cylinderUVs(c, d.radius, this.tileFor("metal"));
          add("metal", c, [0.82, 0.84, 0.86]);
          const dome = MeshBuilder.CreateSphere("siloDome", { diameter: d.radius * 2.04, segments: 14, slice: 0.5 }, s);
          dome.position.set(d.x, d.y + d.height, d.z);
          add("tankPaint", dome, [0.95, 0.95, 0.95]);
          const ring = MeshBuilder.CreateCylinder("siloRing", { diameter: d.radius * 2.1, height: 0.25, tessellation: 28 }, s);
          ring.position.set(d.x, d.y + d.height * 0.5, d.z);
          add("steel", ring);
          break;
        }
        case "waterTower": {
          const top = d.y + d.legH;
          for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
            const leg = MeshBuilder.CreateCylinder("wtLeg", { diameter: 0.35, height: d.legH, tessellation: 10 }, s);
            leg.position.set(d.x + sx * d.spread, d.y + d.legH / 2, d.z + sz * d.spread);
            add("tankPaint", leg);
          }
          for (const y of [d.legH * 0.35, d.legH * 0.7]) {
            for (const [ox, oz, w, dd] of [[0, d.spread, d.spread * 2, 0.15], [0, -d.spread, d.spread * 2, 0.15], [d.spread, 0, 0.15, d.spread * 2], [-d.spread, 0, 0.15, d.spread * 2]]) {
              const br = MeshBuilder.CreateBox("wtBrace", { width: w, height: 0.15, depth: dd }, s);
              br.position.set(d.x + ox, d.y + y, d.z + oz);
              add("tankPaint", br);
            }
          }
          const tank = MeshBuilder.CreateCylinder("wtTank", { diameter: d.radius * 2, height: d.tankH, tessellation: 32 }, s);
          tank.position.set(d.x, top + d.tankH / 2, d.z);
          add("tankPaint", tank);
          const roof = MeshBuilder.CreateCylinder("wtRoof", { diameterTop: 0.3, diameterBottom: d.radius * 2.15, height: 1.6, tessellation: 32 }, s);
          roof.position.set(d.x, top + d.tankH + 0.8, d.z);
          add("tankPaint", roof, [0.85, 0.85, 0.85]);
          const deck = MeshBuilder.CreateCylinder("wtDeck", { diameter: d.radius * 2 + 1.2, height: 0.15, tessellation: 32 }, s);
          deck.position.set(d.x, top, d.z);
          add("steel", deck);
          break;
        }
        case "gableRoof": this.gableRoof(d, add); break;
        case "spire": {
          const p = MeshBuilder.CreateCylinder("spire", { diameterTop: 0, diameterBottom: d.w * Math.SQRT2, height: d.h, tessellation: 4 }, s);
          p.rotation.y = Math.PI / 4;
          p.position.set(d.x, d.y + d.h / 2, d.z);
          add("slate", p);
          const cross = MeshBuilder.CreateBox("cross", { width: 0.12, height: 1.6, depth: 0.12 }, s);
          cross.position.set(d.x, d.y + d.h + 0.7, d.z);
          add("steel", cross);
          const arm = MeshBuilder.CreateBox("crossArm", { width: 0.8, height: 0.12, depth: 0.12 }, s);
          arm.position.set(d.x, d.y + d.h + 1.0, d.z);
          add("steel", arm);
          break;
        }
      }
    }

    for (const [mat, geo] of flat) {
      const m = geo.toMesh(`poiFlat_${mat}`, this.scene, this.mat(mat), this.tile.get(mat) ?? 2);
      m.receiveShadows = true;
    }
    for (const [mat, meshes] of parts) {
      const merged = meshes.length === 1 ? meshes[0] : Mesh.MergeMeshes(meshes, true, true);
      if (!merged) continue;
      merged.name = `poiDecor_${mat}`;
      merged.material = this.mat(mat);
      merged.freezeWorldMatrix();
      cast(merged);
    }
  }

  private tileFor(mat: string) { this.mat(mat); return this.tile.get(mat) ?? 2; }

  /** Lattice radio mast in red and white aviation bands. */
  private mast(d: Extract<Decor, { kind: "mast" }>, add: (mat: string, m: Mesh) => void) {
    const s = this.scene, half = d.width / 2, seg = 3, legW = 0.14;
    for (let y = 0, i = 0; y < d.height; y += seg, i++) {
      const band = Math.floor(y / 6) % 2 === 0 ? "paintRed" : "paintWhite";
      const h = Math.min(seg, d.height - y);
      // Taper slightly towards the top.
      const k = 1 - (y / d.height) * 0.45;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const leg = MeshBuilder.CreateBox("mastLeg", { width: legW, height: h, depth: legW }, s);
        leg.position.set(d.x + sx * half * k, d.y + y + h / 2, d.z + sz * half * k);
        add(band, leg);
      }
      // Horizontal ring and one diagonal per face.
      for (const [ax, face] of [["x", 1], ["x", -1], ["z", 1], ["z", -1]] as const) {
        const len = d.width * k;
        const ring = MeshBuilder.CreateBox("mastRing", { width: ax === "x" ? len : 0.07, height: 0.07, depth: ax === "z" ? len : 0.07 }, s);
        ring.position.set(d.x + (ax === "z" ? face * half * k : 0), d.y + y, d.z + (ax === "x" ? face * half * k : 0));
        add(band, ring);
        const diagLen = Math.hypot(len, h);
        const diag = MeshBuilder.CreateBox("mastDiag", { width: ax === "x" ? diagLen : 0.06, height: 0.06, depth: ax === "z" ? diagLen : 0.06 }, s);
        const ang = Math.atan2(h, len) * (i % 2 === 0 ? 1 : -1);
        if (ax === "x") diag.rotation.z = ang; else diag.rotation.x = -ang;
        diag.position.set(d.x + (ax === "z" ? face * half * k : 0), d.y + y + h / 2, d.z + (ax === "x" ? face * half * k : 0));
        add(band, diag);
      }
    }
    // Dish antennas and a warning beacon.
    for (const [y, side] of [[d.height * 0.55, 1], [d.height * 0.7, -1]] as const) {
      const dish = MeshBuilder.CreateCylinder("dish", { diameterTop: 1.6, diameterBottom: 0.5, height: 0.4, tessellation: 18 }, s);
      dish.rotation.z = (Math.PI / 2) * side;
      dish.position.set(d.x + side * (half + 0.4), d.y + y, d.z);
      add("paintWhite", dish);
    }
    const beacon = MeshBuilder.CreateSphere("beacon", { diameter: 0.5, segments: 8 }, s);
    beacon.position.set(d.x, d.y + d.height + 0.3, d.z);
    add("paintRed", beacon);
  }

  /** Pitched roof: two sloping panels plus the triangular gable ends. */
  private gableRoof(d: Extract<Decor, { kind: "gableRoof" }>, add: (mat: string, m: Mesh, tint?: readonly [number, number, number]) => void) {
    const s = this.scene;
    const alongZ = d.ridge === "z";
    const span = alongZ ? d.w : d.d, len = alongZ ? d.d : d.w;
    const halfSpan = span / 2;
    const slope = Math.hypot(halfSpan, d.rise), ang = Math.atan2(d.rise, halfSpan);
    const roofMat = d.mat === "tiles" ? "tiles" : "roofMetal";
    for (const side of [-1, 1]) {
      const p = MeshBuilder.CreateBox("roofPanel", alongZ
        ? { width: slope + 0.1, height: 0.14, depth: len }
        : { width: len, height: 0.14, depth: slope + 0.1 }, s);
      if (alongZ) { p.rotation.z = -side * ang; p.position.set(d.x + side * halfSpan / 2, d.y + d.rise / 2, d.z); }
      else { p.rotation.x = side * ang; p.position.set(d.x, d.y + d.rise / 2, d.z + side * halfSpan / 2); }
      planarUVs(p, this.tileFor(roofMat));
      add(roofMat, p);
    }
    // Gable triangles sit on the wall line (the roof overhangs by 0.3 m).
    const wallSpan = span - 0.6, wallLen = len - 0.6, rise = d.rise * (wallSpan / span), t = 0.3;
    for (const end of [-1, 1]) {
      const tri = trianglePrism(s, wallSpan, rise, t);
      if (alongZ) tri.position.set(d.x, d.y, d.z + end * (wallLen / 2 - t / 2));
      else { tri.rotation.y = Math.PI / 2; tri.position.set(d.x + end * (wallLen / 2 - t / 2), d.y, d.z); }
      tri.computeWorldMatrix(true);
      tri.bakeCurrentTransformIntoVertices();
      planarUVs(tri, this.tileFor(d.gable));
      add(d.gable, tri, d.tint ?? [1, 1, 1]);
    }
  }

  /** Gravel draped over the terrain in a disc (rings × segments, so the edge is round). */
  private drape(cx: number, cz: number, radius: number) {
    const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
    const SEG = 72, STEP = 1.5;
    const rings = Math.ceil(radius / STEP);
    pos.push(cx, getTerrainHeight(cx, cz) + 0.1, cz); uv.push(cx / 3, cz / 3); col.push(1, 1, 1, 1);
    for (let r = 1; r <= rings; r++) {
      for (let s = 0; s < SEG; s++) {
        const a = (s / SEG) * Math.PI * 2, rr = r * STEP;
        const x = cx + Math.cos(a) * rr, z = cz + Math.sin(a) * rr;
        pos.push(x, getTerrainHeight(x, z) + 0.1, z); uv.push(x / 3, z / 3);
        // Fade the outer ring into the grass with darker, dustier vertex colour.
        const edge = r === rings ? 0.75 : 1;
        col.push(edge, edge, edge, 1);
      }
    }
    const v = (r: number, s: number) => (r === 0 ? 0 : 1 + (r - 1) * SEG + (s % SEG));
    for (let s = 0; s < SEG; s++) idx.push(0, v(1, s + 1), v(1, s));
    for (let r = 1; r < rings; r++) for (let s = 0; s < SEG; s++) {
      idx.push(v(r, s), v(r, s + 1), v(r + 1, s + 1), v(r, s), v(r + 1, s + 1), v(r + 1, s));
    }
    const normals: number[] = [];
    VertexData.ComputeNormals(pos, idx, normals);
    for (let i = 1; i < normals.length; i += 3) if (normals[i] < 0) { normals[i - 1] *= -1; normals[i] *= -1; normals[i + 1] *= -1; }
    const vd = new VertexData();
    vd.positions = pos; vd.indices = idx; vd.uvs = uv; vd.colors = col; vd.normals = normals;
    const mesh = new Mesh("poiDrape", this.scene);
    vd.applyToMesh(mesh);
    const mat = surface(this.scene, "poiDrapeGravel", { set: "gravel_road", tint: new Color3(0.9, 0.86, 0.8), noise: 0.15, noiseSize: 12, macroStrength: 0.7 });
    mat.zOffset = -2;
    mat.backFaceCulling = false;
    mesh.material = mat;
    mesh.receiveShadows = true;
    mesh.freezeWorldMatrix();
  }

  // ── Country roads ──────────────────────────────────────────────────────────

  /** Gravel strips draped over the terrain, joining the town to each landmark. */
  private buildRoads() {
    const geo: { pos: number[]; uv: number[]; idx: number[]; col: number[] } = { pos: [], uv: [], idx: [], col: [] };
    for (const r of DIRT_ROADS) {
      // Resample the polyline every ~1.5 m
      const pts: Array<[number, number]> = [];
      for (let i = 0; i + 1 < r.points.length; i++) {
        const [ax, az] = r.points[i], [bx, bz] = r.points[i + 1];
        const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 1.5));
        for (let k = 0; k < n; k++) pts.push([ax + (bx - ax) * (k / n), az + (bz - az) * (k / n)]);
      }
      pts.push([...r.points[r.points.length - 1]] as [number, number]);
      const base = geo.pos.length / 3;
      for (let i = 0; i < pts.length; i++) {
        const [px, pz] = pts[i];
        const [qx, qz] = pts[Math.min(pts.length - 1, i + 1)], [ox, oz] = pts[Math.max(0, i - 1)];
        let tx = qx - ox, tz = qz - oz;
        const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
        for (const side of [-1, 1]) {
          const x = px - tz * side * r.width / 2, z = pz + tx * side * r.width / 2;
          geo.pos.push(x, getTerrainHeight(x, z) + 0.09, z);
          geo.uv.push(x / 3, z / 3);
          geo.col.push(1, 1, 1, 1);
        }
        if (i + 1 < pts.length) {
          const a = base + i * 2;
          geo.idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
        }
      }
    }
    if (geo.idx.length === 0) return;
    const vd = new VertexData();
    vd.positions = geo.pos; vd.indices = geo.idx; vd.uvs = geo.uv; vd.colors = geo.col;
    const normals: number[] = [];
    VertexData.ComputeNormals(geo.pos, geo.idx, normals);
    // Face the road upward whichever way the strip was wound.
    for (let i = 1; i < normals.length; i += 3) if (normals[i] < 0) { normals[i - 1] *= -1; normals[i] *= -1; normals[i + 1] *= -1; }
    vd.normals = normals;
    const mesh = new Mesh("poiRoads", this.scene);
    vd.applyToMesh(mesh);
    const mat = surface(this.scene, "poiRoad", { set: "gravel_road", tint: new Color3(0.82, 0.8, 0.78), noise: 0.12, noiseSize: 10, macroStrength: 0.6 });
    mat.zOffset = -2;
    mat.backFaceCulling = false;
    mesh.material = mat;
    mesh.receiveShadows = true;
    mesh.isPickable = false;
    mesh.freezeWorldMatrix();
  }

  // ── Model props (thin instances) ──────────────────────────────────────────

  private async buildProps(cast: (m: AbstractMesh) => void) {
    const CARS = [
      "vehicles/abandoned/sedan-abandoned-grey.glb", "vehicles/abandoned/suv-abandoned-black.glb",
      "vehicles/abandoned/sedan-wrecked.glb", "vehicles/abandoned/suv-burned.glb",
    ];
    // File, fit axis and default size (m) per kind; each instance scales a 1 m template.
    const SPEC: Record<PoiPropKind, { file: string; axis: "x" | "y" | "z" | "max"; size: number }> = {
      barrier:       { file: "environment/polyhaven/concrete_road_barrier.glb", axis: "x", size: 1.55 },
      shelves:       { file: "environment/polyhaven/steel_frame_shelves_01.glb", axis: "y", size: 2.0 },
      tyre:          { file: "environment/polyhaven/old_tyre.glb", axis: "max", size: 0.9 },
      jerrycan:      { file: "environment/polyhaven/metal_jerrycan_green.glb", axis: "y", size: 0.47 },
      barrel:        { file: "environment/polyhaven/barrel_01.glb", axis: "y", size: 0.9 },
      crate:         { file: "environment/polyhaven/wooden_crate_02.glb", axis: "y", size: 0.8 },
      militaryCrate: { file: "environment/polyhaven/wooden_military_crate.glb", axis: "max", size: 1.0 },
      ammoBox:       { file: "environment/polyhaven/ammo_box.glb", axis: "max", size: 0.6 },
      car:           { file: CARS[0], axis: "z", size: 4.7 },
      rock:          { file: "environment/polyhaven/rock_moss_set_02.glb", axis: "max", size: 3 },
      boulder:       { file: "environment/polyhaven/boulder_01.glb", axis: "max", size: 2 },
    };
    const byFile = new Map<string, { axis: "x" | "y" | "z" | "max"; mats: Matrix[] }>();
    for (const p of POI_PROPS) {
      const spec = SPEC[p.kind];
      const file = p.kind === "car" ? CARS[(p.variant ?? 0) % CARS.length] : spec.file;
      if (!byFile.has(file)) byFile.set(file, { axis: spec.axis, mats: [] });
      const size = p.size ?? spec.size;
      byFile.get(file)!.mats.push(Matrix.Compose(
        new Vector3(size, size, size), Quaternion.FromEulerAngles(0, p.rot, 0), new Vector3(p.x, p.y, p.z),
      ));
    }
    const hub = ModelHub.get(this.scene);
    await Promise.all([...byFile].map(async ([file, { axis, mats }]) => {
      const inst = await hub.instantiate(file, { fit: { size: 1, axis, anchor: "ground" } });
      if (!inst) return;
      addThinInstances(inst, mats, cast);
    }));
  }

  /** Groves around the cabins and between landmarks; trunks have colliders (pois.ts). */
  private async buildWoods(cast: (m: AbstractMesh) => void) {
    const FILES = [
      "environment/trees/pine_medium.glb", "environment/trees/pine_large.glb",
      "environment/trees/oak_medium.glb", "environment/trees/ash_large.glb",
    ];
    const placements: Matrix[][] = FILES.map(() => []);
    const trees = isHighQuality ? WOOD_TREES : WOOD_TREES.filter((_, i) => i % 3 !== 2);
    for (const t of trees) {
      // Mostly pines in the groves
      const v = t.variant < 3 ? t.variant % 2 : 2 + (t.variant % 2);
      placements[v].push(Matrix.Compose(
        new Vector3(t.height, t.height, t.height), Quaternion.FromEulerAngles(0, t.rot, 0),
        new Vector3(t.x, getTerrainHeight(t.x, t.z) - 0.15, t.z),
      ));
    }
    const hub = ModelHub.get(this.scene);
    await Promise.all(FILES.map(async (file, i) => {
      if (placements[i].length === 0) return;
      const inst = await hub.instantiate(file, { fit: { size: 1, axis: "y", anchor: "base" } });
      if (!inst) return;
      for (const m of (await hub.load(file))?.materials ?? []) {
        const pm = m as Material & { alphaCutOff?: number; twoSidedLighting?: boolean };
        if (pm.alphaCutOff !== undefined) { pm.alphaCutOff = 0.22; pm.twoSidedLighting = true; }
      }
      addThinInstances(inst, placements[i], cast);
    }));
  }
}

// ── Helpers ─────────────────────────────────────────────────────────────────

/** Accumulates axis-aligned boxes into one mesh with world UVs and vertex colours. */
class Geo {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; col: number[] = []; idx: number[] = [];
  private faces: Array<{ n: [number, number, number]; c: number[][] }> = [];

  box(x: number, y: number, z: number, w: number, h: number, d: number, tint: readonly number[], groundY: number, grime: number) {
    const x0 = x - w / 2, x1 = x + w / 2, y0 = y - h / 2, y1 = y + h / 2, z0 = z - d / 2, z1 = z + d / 2;
    const F: Array<[[number, number, number], number[][]]> = [
      [[0, 1, 0],  [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]]],
      [[0, -1, 0], [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]],
      [[1, 0, 0],  [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]]],
      [[-1, 0, 0], [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]]],
      [[0, 0, 1],  [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]],
      [[0, 0, -1], [[x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]]],
    ];
    for (const [n, c] of F) {
      const b = this.pos.length / 3;
      for (const v of c) {
        this.pos.push(v[0], v[1], v[2]);
        this.nor.push(n[0], n[1], n[2]);
        const g = 1 - grime * (1 - smooth((v[1] - groundY) / 1.6));
        this.col.push(tint[0] * g, tint[1] * g, tint[2] * g, 1);
      }
      // Babylon is left-handed: wind clockwise seen from outside.
      this.idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
    }
  }

  toMesh(name: string, scene: Scene, mat: Material, tile: number): Mesh {
    for (let i = 0; i < this.pos.length; i += 3) {
      const nx = Math.abs(this.nor[i]), ny = Math.abs(this.nor[i + 1]);
      const [px, py, pz] = [this.pos[i], this.pos[i + 1], this.pos[i + 2]];
      if (ny > 0.5) this.uv.push(px / tile, pz / tile);
      else if (nx > 0.5) this.uv.push(pz / tile, py / tile);
      else this.uv.push(px / tile, py / tile);
    }
    const vd = new VertexData();
    vd.positions = this.pos; vd.normals = this.nor; vd.uvs = this.uv; vd.colors = this.col; vd.indices = this.idx;
    const m = new Mesh(name, scene);
    vd.applyToMesh(m, false);
    m.material = mat;
    m.freezeWorldMatrix();
    m.doNotSyncBoundingInfo = true;
    return m;
  }
}

function addThinInstances(inst: ModelInstance, placements: Matrix[], cast: (m: AbstractMesh) => void) {
  for (const mesh of inst.meshes) {
    if (!(mesh instanceof Mesh) || mesh.getTotalVertices() === 0) continue;
    const w = mesh.computeWorldMatrix(true).clone();
    const wInv = w.clone().invert();
    // Thin-instance matrices apply before the mesh's own world matrix:
    // v·W·P (fit, then place) == v·(W·P·W⁻¹)·W
    mesh.thinInstanceAdd(placements.map(p => w.multiply(p).multiply(wInv)), true);
    mesh.thinInstanceRefreshBoundingInfo(false);
    mesh.isPickable = false;
    cast(mesh);
  }
}

/** Gives every vertex the same colour so merged decor keeps its tint. */
function paint(m: Mesh, tint: readonly [number, number, number]) {
  const n = m.getTotalVertices();
  const cols = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { cols[i * 4] = tint[0]; cols[i * 4 + 1] = tint[1]; cols[i * 4 + 2] = tint[2]; cols[i * 4 + 3] = 1; }
  m.setVerticesData(VertexBuffer.ColorKind, cols, false);
}

/** World-scale UVs wrapped round a vertical cylinder. */
function cylinderUVs(m: Mesh, r: number, tile: number) {
  const pos = m.getVerticesData(VertexBuffer.PositionKind)!;
  const uv = new Float32Array((pos.length / 3) * 2);
  for (let i = 0, j = 0; i < pos.length; i += 3, j += 2) {
    uv[j] = (Math.atan2(pos[i + 2], pos[i]) * r) / tile;
    uv[j + 1] = pos[i + 1] / tile;
  }
  m.setVerticesData(VertexBuffer.UVKind, uv, false);
}

/** Planar UVs from local position along each face's dominant axis. */
function planarUVs(m: Mesh, tile: number) {
  const pos = m.getVerticesData(VertexBuffer.PositionKind), nor = m.getVerticesData(VertexBuffer.NormalKind);
  if (!pos || !nor) return;
  const uv = new Float32Array((pos.length / 3) * 2);
  for (let i = 0, j = 0; i < pos.length; i += 3, j += 2) {
    const ax = Math.abs(nor[i]), ay = Math.abs(nor[i + 1]), az = Math.abs(nor[i + 2]);
    if (ay >= ax && ay >= az) { uv[j] = pos[i] / tile; uv[j + 1] = pos[i + 2] / tile; }
    else if (ax >= az) { uv[j] = pos[i + 2] / tile; uv[j + 1] = pos[i + 1] / tile; }
    else { uv[j] = pos[i] / tile; uv[j + 1] = pos[i + 1] / tile; }
  }
  m.setVerticesData(VertexBuffer.UVKind, uv, false);
}

/** Triangle (base `w`, height `h`) in the XY plane, extruded `t` along Z, base on y = 0. */
function trianglePrism(scene: Scene, w: number, h: number, t: number): Mesh {
  const a = [-w / 2, 0], b = [w / 2, 0], c = [0, h];
  const pos: number[] = [], idx: number[] = [];
  const tri = (p: number[][]) => { const s = pos.length / 3; for (const v of p) pos.push(v[0], v[1], v[2]); idx.push(s, s + 1, s + 2); };
  const quad = (p: number[][]) => { const s = pos.length / 3; for (const v of p) pos.push(v[0], v[1], v[2]); idx.push(s, s + 1, s + 2, s, s + 2, s + 3); };
  const f = t / 2;
  tri([[a[0], a[1], -f], [c[0], c[1], -f], [b[0], b[1], -f]]);
  tri([[a[0], a[1], f], [b[0], b[1], f], [c[0], c[1], f]]);
  quad([[a[0], a[1], -f], [a[0], a[1], f], [c[0], c[1], f], [c[0], c[1], -f]]);
  quad([[c[0], c[1], -f], [c[0], c[1], f], [b[0], b[1], f], [b[0], b[1], -f]]);
  const vd = new VertexData();
  vd.positions = pos; vd.indices = idx;
  const nor: number[] = [];
  VertexData.ComputeNormals(pos, idx, nor);
  vd.normals = nor;
  vd.uvs = new Array((pos.length / 3) * 2).fill(0);
  const m = new Mesh("gable", scene);
  vd.applyToMesh(m, true);
  return m;
}

function hash2(a: number, b: number): number {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function smooth(t: number): number {
  t = Math.min(1, Math.max(0, t));
  return t * t * (3 - 2 * t);
}
