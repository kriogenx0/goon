/**
 * Bevelled boxes: a drop-in replacement for MeshBuilder.CreateBox whose
 * edges are chamfered and shaded as a smooth radius instead of a razor-sharp
 * 90° corner. Each edge is a narrow strip whose vertices carry the normals of
 * the two faces it joins, so lighting rolls around the corner the way it does
 * on real plaster, timber or concrete.
 *
 * 96 vertices / 44 triangles per box; geometry is merged per material later,
 * so draw calls don't change.
 */
import { Mesh, Scene, Vector3, VertexData } from "@babylonjs/core";

export interface BevelBoxOptions {
  width: number;
  height: number;
  depth: number;
  /** Edge radius in metres (clamped to 45% of the smallest side). */
  bevel?: number;
}

export function createBevelBox(name: string, o: BevelBoxOptions, scene: Scene): Mesh {
  const h = [o.width / 2, o.height / 2, o.depth / 2];
  const b = Math.min(o.bevel ?? 0.025, Math.min(...h) * 0.9);
  const a = h.map(v => v - b);

  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];

  /** Point on face (axis, sign), at the inner corner given by signs of the other axes. */
  const vert = (axis: number, sign: number, others: Record<number, number>) => {
    const p = [0, 0, 0];
    const n = [0, 0, 0];
    p[axis] = sign * h[axis];
    n[axis] = sign;
    for (let k = 0; k < 3; k++) if (k !== axis) p[k] = others[k] * a[k];
    return { p, n };
  };

  const poly = (vs: Array<{ p: number[]; n: number[] }>, outward: number[]) => {
    const base = positions.length / 3;
    for (const v of vs) { positions.push(...v.p); normals.push(...v.n); }
    // Fix winding so the polygon faces outward (Babylon: clockwise front faces).
    const [p0, p1, p2] = vs.map(v => Vector3.FromArray(v.p));
    const cr = Vector3.Cross(p1.subtract(p0), p2.subtract(p0));
    const flip = Vector3.Dot(cr, Vector3.FromArray(outward)) > 0;
    for (let i = 1; i < vs.length - 1; i++) {
      if (flip) indices.push(base, base + i + 1, base + i);
      else indices.push(base, base + i, base + i + 1);
    }
  };

  const S = [-1, 1];
  // 6 main faces
  for (let i = 0; i < 3; i++) for (const s of S) {
    const [j, k] = [0, 1, 2].filter(x => x !== i);
    const out = [0, 0, 0]; out[i] = s;
    poly([
      vert(i, s, { [j]: -1, [k]: -1 }), vert(i, s, { [j]: 1, [k]: -1 }),
      vert(i, s, { [j]: 1, [k]: 1 }),   vert(i, s, { [j]: -1, [k]: 1 }),
    ], out);
  }
  // 12 edge strips
  for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) {
    const k = 3 - i - j;
    for (const si of S) for (const sj of S) {
      const out = [0, 0, 0]; out[i] = si; out[j] = sj;
      poly([
        vert(i, si, { [j]: sj, [k]: -1 }), vert(i, si, { [j]: sj, [k]: 1 }),
        vert(j, sj, { [i]: si, [k]: 1 }),  vert(j, sj, { [i]: si, [k]: -1 }),
      ], out);
    }
  }
  // 8 corner triangles
  for (const sx of S) for (const sy of S) for (const sz of S) {
    poly([
      vert(0, sx, { 1: sy, 2: sz }), vert(1, sy, { 0: sx, 2: sz }), vert(2, sz, { 0: sx, 1: sy }),
    ], [sx, sy, sz]);
  }

  const vd = new VertexData();
  vd.positions = positions;
  vd.normals = normals;
  vd.indices = indices;
  vd.uvs = new Array((positions.length / 3) * 2).fill(0);
  const mesh = new Mesh(name, scene);
  vd.applyToMesh(mesh, false);
  return mesh;
}
