#!/usr/bin/env node
/**
 * scripts/lod/build-lods.mjs — game-ready levels of detail for the heavy modelhub
 * models, written to client/public/assets/lod/<modelhub path>.
 *
 * Several Poly Haven scans are film-grade (a 1.6 m boulder is 66k triangles),
 * which is fine for one hero prop and ruinous for 60 of them plus their
 * shadows. For each model listed below this writes:
 *
 *   <name>.glb       "near": the model the game shows up close, with its
 *                    textures. Only written when the source is over its budget;
 *                    otherwise the game keeps using the modelhub original.
 *   <name>.far.glb   "far": a much coarser mesh with no textures; the game
 *                    swaps it in at a distance and reuses the near materials.
 *
 * Simplification is meshoptimizer's (via glTF-Transform), with UV seams
 * preserved, so normal maps keep the surface detail; far meshes that can't
 * reach their budget that way fall back to topology-free ("sloppy")
 * simplification, and trees thin their leaf cards. Also writes
 * client/src/scene/lod-manifest.json, which tells ModelHub what exists.
 *
 * Run after `make models` (sync-models.sh installs this folder's tools and
 * calls it), or: npm install --prefix scripts/lod && node scripts/lod/build-lods.mjs
 * Commit the output.
 */
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { weld, simplifyPrimitive, prune, dedup, compactPrimitive } from "@gltf-transform/functions";
import { MeshoptSimplifier } from "meshoptimizer";
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const SRC = join(ROOT, "client/public/assets/modelhub");
const DEST = join(ROOT, "client/public/assets/lod");
const MANIFEST = join(ROOT, "client/src/scene/lod-manifest.json");

/** Triangle budgets: `near` (0 = keep the original) and `far`. */
const MODELS = {
  "environment/polyhaven/boulder_01.glb":            { near: 9000, far: 900 },
  "environment/polyhaven/rock_moss_set_01.glb":      { near: 14000, far: 1800 },
  "environment/polyhaven/rock_moss_set_02.glb":      { near: 14000, far: 1800 },
  "environment/polyhaven/wooden_military_crate.glb": { near: 6000, far: 700 },
  "environment/polyhaven/old_military_crate.glb":    { near: 4000, far: 600 },
  "environment/polyhaven/metal_trash_can.glb":       { near: 0, far: 900 },
  "environment/polyhaven/barrel_01.glb":             { near: 0, far: 500 },
  "environment/polyhaven/utility_box_02.glb":        { near: 0, far: 700 },
  "environment/polyhaven/wooden_crate_02.glb":       { near: 0, far: 600 },
  "environment/polyhaven/concrete_road_barrier.glb": { near: 0, far: 500 },
  "environment/polyhaven/steel_frame_shelves_01.glb":{ near: 0, far: 900 },
  "environment/polyhaven/old_tyre.glb":              { near: 0, far: 500 },
  "environment/polyhaven/metal_jerrycan_green.glb":  { near: 0, far: 400 },
  "vehicles/abandoned/sedan-abandoned-grey.glb":     { near: 0, far: 4000 },
  "vehicles/abandoned/sedan-wrecked.glb":            { near: 0, far: 4000 },
  "vehicles/abandoned/suv-abandoned-black.glb":      { near: 0, far: 4000 },
  "vehicles/abandoned/suv-burned.glb":               { near: 0, far: 4000 },
  // Trees: the trunk and branches simplify; leaf cards are thinned (LEAF_KEEP).
  "environment/trees/pine_medium.glb":               { near: 0, far: 5500 },
  "environment/trees/pine_large.glb":                { near: 0, far: 5000 },
  "environment/trees/oak_medium.glb":                { near: 0, far: 5000 },
  "environment/trees/ash_large.glb":                 { near: 0, far: 5500 },
};

/** Share of leaf cards distant trees keep. */
const LEAF_KEEP = 0.4;

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
await MeshoptSimplifier.ready;

function triangles(doc) {
  let n = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const p of mesh.listPrimitives()) {
      const idx = p.getIndices();
      n += (idx ? idx.getCount() : p.getAttribute("POSITION").getCount()) / 3;
    }
  }
  return n;
}

/**
 * Merges vertices that are equal within a small tolerance. Several scans
 * store every triangle with its own vertices whose values differ only in the
 * last bits, which gives the simplifier nothing to collapse.
 */
function looseWeld(doc) {
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const idx = prim.getIndices();
      if (!idx) continue;
      const sems = prim.listSemantics();
      const attrs = sems.map(s => prim.getAttribute(s));
      const count = attrs[0].getCount();
      const tol = (s) => s === "POSITION" ? 1e5 : s === "NORMAL" ? 1e2 : 1e4;
      const keyOf = new Map();
      const remap = new Uint32Array(count);
      const keep = [];
      const el = [];
      for (let i = 0; i < count; i++) {
        let key = "";
        sems.forEach((s, a) => { for (const v of attrs[a].getElement(i, el)) key += Math.round(v * tol(s)) + ","; key += "|"; });
        let j = keyOf.get(key);
        if (j === undefined) { j = keep.length; keyOf.set(key, j); keep.push(i); }
        remap[i] = j;
      }
      if (keep.length === count) continue;
      attrs.forEach((acc) => {
        const size = acc.getElementSize();
        const src = acc.getArray();
        const dst = new src.constructor(keep.length * size);
        keep.forEach((i, j) => { for (let k = 0; k < size; k++) dst[j * size + k] = src[i * size + k]; });
        acc.setArray(dst);
      });
      const old = idx.getArray();
      const out = keep.length > 65535 ? new Uint32Array(old.length) : new Uint16Array(old.length);
      for (let i = 0; i < old.length; i++) out[i] = remap[old[i]];
      idx.setArray(out);
    }
  }
}

/**
 * Leaf cards (alpha-tested quads, four vertices each) can't be simplified
 * without stripping the canopy. For distant trees, keep a share of the cards
 * instead and enlarge each about its centre so the crown stays as dense.
 */
function thinCards(prim, keep) {
  const idx = prim.getIndices();
  const pos = prim.getAttribute("POSITION");
  if (!idx || !pos || pos.getCount() % 4 !== 0 || idx.getCount() !== pos.getCount() * 1.5) return;
  const cards = pos.getCount() / 4;
  const grow = 1 / Math.sqrt(keep);
  const src = idx.getArray();
  const out = [];
  const p = pos.getArray();
  let acc = 0;
  for (let c = 0; c < cards; c++) {
    acc += keep;
    if (acc < 1) continue;
    acc -= 1;
    const v0 = c * 4;
    for (let a = 0; a < 3; a++) {
      const centre = (p[v0 * 3 + a] + p[(v0 + 1) * 3 + a] + p[(v0 + 2) * 3 + a] + p[(v0 + 3) * 3 + a]) / 4;
      for (let k = 0; k < 4; k++) p[(v0 + k) * 3 + a] = centre + (p[(v0 + k) * 3 + a] - centre) * grow;
    }
    for (let k = 0; k < 6; k++) out.push(src[c * 6 + k]);
  }
  pos.setArray(p);
  idx.setArray(pos.getCount() > 65535 ? Uint32Array.from(out) : Uint16Array.from(out));
  compactPrimitive(prim);
}

/**
 * Simplifies every primitive towards a total triangle budget. Alpha-tested
 * primitives (leaf cards) are left to `thinCards`.
 */
async function reduce(doc, budget, maxError, sloppy = false) {
  if (sloppy) {
    for (const mesh of doc.getRoot().listMeshes()) {
      for (const prim of mesh.listPrimitives()) {
        if (prim.getMaterial()?.getAlphaMode() === "MASK") thinCards(prim, LEAF_KEEP);
      }
    }
  }
  const before = triangles(doc);
  if (before <= budget) return before;
  looseWeld(doc);
  await doc.transform(weld());
  const prims = [];
  let locked = 0, free = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const n = primTriangles(prim);
      if (prim.getMaterial()?.getAlphaMode() === "MASK") locked += n;
      else { free += n; prims.push(prim); }
    }
  }
  if (free === 0) return before;
  const ratio = Math.max(0.01, Math.min(1, (budget - locked) / free));
  const wanted = new Map(prims.map(p => [p, Math.max(1, Math.floor(primTriangles(p) * ratio))]));
  for (const prim of prims) {
    simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio, error: maxError, lockBorder: false });
  }
  // Scans with many UV islands lock their seams; for far meshes, where the
  // texture is barely resolved anyway, ignore topology to hit the budget.
  for (const prim of prims) {
    const idx = prim.getIndices();
    const pos = prim.getAttribute("POSITION");
    if (!sloppy || !idx || !pos) continue;
    const want = wanted.get(prim);
    const have = idx.getCount() / 3;
    if (have <= want * 1.3) continue;
    const indices = Uint32Array.from(idx.getArray());
    const [out] = MeshoptSimplifier.simplifySloppy(indices, Float32Array.from(pos.getArray()), 3, null, Math.floor(indices.length * want / have / 3) * 3, 0.05);
    idx.setArray(pos.getCount() > 65535 ? out : Uint16Array.from(out));
    compactPrimitive(prim);
  }
  return triangles(doc);
}

function primTriangles(prim) {
  const idx = prim.getIndices();
  return (idx ? idx.getCount() : prim.getAttribute("POSITION").getCount()) / 3;
}

const manifest = {};
for (const [path, cfg] of Object.entries(MODELS)) {
  const src = join(SRC, path);
  if (!existsSync(src)) { console.warn(`  ✗ missing ${path}`); continue; }
  const out = join(DEST, path);
  mkdirSync(dirname(out), { recursive: true });
  const entry = { near: false, far: false };

  const original = triangles(await io.read(src));
  let nearTris = original;
  if (cfg.near > 0 && original > cfg.near) {
    const doc = await io.read(src);
    nearTris = await reduce(doc, cfg.near, 0.008);
    await doc.transform(prune(), dedup());
    await io.write(out, doc);
    entry.near = true;
  }

  const far = await io.read(src);
  const farTris = await reduce(far, cfg.far, 0.05, true);
  // Textures come from the near model's materials at runtime.
  for (const tex of far.getRoot().listTextures()) tex.dispose();
  await far.transform(prune({ keepAttributes: true }), dedup());
  await io.write(out.replace(/\.glb$/, ".far.glb"), far);
  entry.far = true;

  manifest[path] = entry;
  console.log(`  ✓ ${path}: ${original} → near ${nearTris}, far ${farTris} triangles`);
}

writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + "\n");
console.log(`✓ LODs written to ${DEST}`);
