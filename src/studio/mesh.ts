import * as THREE from "three";

/**
 * Small mesh writer for the studio. The whole room is written into one buffer per material, so a
 * kitchen of 60 doors draws in about 25 calls. Sizes are in meters. Texture coordinates are in
 * meters too, so wood grain and stone keep one true scale on every part.
 */

export type V3 = [number, number, number];
export type Grain = "x" | "y" | "z";

export class Bucket {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  idx: number[] = [];
  col: number[] | null = null;
  constructor(withColor = false) {
    if (withColor) this.col = [];
  }

  toGeometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.col) g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    return g;
  }
}

/** A frame on the floor plan: origin and quarter turn, both in world space. */
export class Frame {
  readonly c: number;
  readonly s: number;
  constructor(readonly x: number, readonly y: number, readonly z: number, readonly rotDeg: number) {
    const r = (rotDeg * Math.PI) / 180;
    this.c = Math.round(Math.cos(r) * 1e6) / 1e6;
    this.s = Math.round(Math.sin(r) * 1e6) / 1e6;
  }
  point(p: V3): V3 {
    return [this.x + p[0] * this.c + p[2] * this.s, this.y + p[1], this.z - p[0] * this.s + p[2] * this.c];
  }
  dir(p: V3): V3 {
    return [p[0] * this.c + p[2] * this.s, p[1], -p[0] * this.s + p[2] * this.c];
  }
}

export const WORLD = new Frame(0, 0, 0, 0);

export interface BoxOpts {
  /** Edge radius. One number, or [x0, x1, y0, y1, z0, z1] with 0 where two pieces meet. */
  bevel?: number | [number, number, number, number, number, number];
  grain?: Grain;
  /** Shifts the texture so neighbouring doors never show the same piece of wood. */
  uv?: [number, number];
  /** Skip faces nobody can see, as "-z", "+y" and so on. */
  skip?: string;
  color?: V3;
}

/**
 * A box with softly rounded edges: flat faces, and a narrow strip along each edge whose shading
 * rolls from one face to the next. That strip is what catches light on a real door.
 */
export function box(b: Bucket, f: Frame, min: V3, max: V3, o: BoxOpts = {}): void {
  const size = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  if (size[0] <= 0 || size[1] <= 0 || size[2] <= 0) return;
  const lim = Math.min(...size) * 0.45;
  const raw = o.bevel ?? 0;
  const bv = (typeof raw === "number" ? [raw, raw, raw, raw, raw, raw] : raw).map((v) => Math.min(v, lim));
  const grain = o.grain ?? "y";
  const [uo, vo] = o.uv ?? [0, 0];
  const base = b.pos.length / 3;
  const AX = { x: 0, y: 1, z: 2 } as const;
  const g = AX[grain];

  // 24 vertices: for each of 6 faces, its 4 corners pulled in by the bevel of the side they meet.
  const vid = (axis: number, sign: number, s1: number, s2: number) => base + axis * 8 + (sign > 0 ? 4 : 0) + (s1 > 0 ? 2 : 0) + (s2 > 0 ? 1 : 0);
  for (let axis = 0; axis < 3; axis++) {
    const a1 = (axis + 1) % 3;
    const a2 = (axis + 2) % 3;
    // Which face axis the grain runs along. Faces square to the grain show end grain.
    const vAxis = axis === g ? a2 : g;
    const uAxis = 3 - axis - vAxis;
    for (const sign of [-1, 1]) {
      const n: V3 = [0, 0, 0];
      n[axis] = sign;
      const wn = f.dir(n);
      for (const s1 of [-1, 1]) {
        for (const s2 of [-1, 1]) {
          const p: V3 = [0, 0, 0];
          p[axis] = sign > 0 ? max[axis] : min[axis];
          p[a1] = s1 > 0 ? max[a1] - bv[a1 * 2 + 1] : min[a1] + bv[a1 * 2];
          p[a2] = s2 > 0 ? max[a2] - bv[a2 * 2 + 1] : min[a2] + bv[a2 * 2];
          b.pos.push(...f.point(p));
          b.nor.push(...wn);
          b.uv.push(p[uAxis] + uo, p[vAxis] + vo);
          if (b.col) b.col.push(...(o.color ?? [1, 1, 1]));
        }
      }
    }
  }
  const tri = (i: number, j: number, k: number, n: V3) => {
    // Wind each triangle to face outward.
    const P = (q: number): V3 => [b.pos[q * 3], b.pos[q * 3 + 1], b.pos[q * 3 + 2]];
    const [A, B, C] = [P(i), P(j), P(k)];
    const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2];
    const vx = C[0] - A[0], vy = C[1] - A[1], vz = C[2] - A[2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (Math.abs(cx) + Math.abs(cy) + Math.abs(cz) < 1e-14) return;
    if (cx * n[0] + cy * n[1] + cz * n[2] >= 0) b.idx.push(i, j, k);
    else b.idx.push(i, k, j);
  };
  const skip = o.skip ?? "";
  const names = ["x", "y", "z"];
  for (let axis = 0; axis < 3; axis++) {
    for (const sign of [-1, 1]) {
      if (skip.includes((sign > 0 ? "+" : "-") + names[axis])) continue;
      const n: V3 = [0, 0, 0];
      n[axis] = sign;
      const wn = f.dir(n);
      const q = [vid(axis, sign, -1, -1), vid(axis, sign, 1, -1), vid(axis, sign, 1, 1), vid(axis, sign, -1, 1)];
      tri(q[0], q[1], q[2], wn);
      tri(q[0], q[2], q[3], wn);
    }
  }
  if (!bv.some((v) => v > 0)) return;
  // Edge strips between faces, then the corner triangles.
  for (let axis = 0; axis < 3; axis++) {
    const a1 = (axis + 1) % 3; // edge runs along a2
    for (const s of [-1, 1]) {
      for (const t of [-1, 1]) {
        const n: V3 = [0, 0, 0];
        n[axis] = s;
        n[a1] = t;
        const wn = f.dir(n);
        // Face `axis` has (a1, a2) as its corner order; face `a1` has (a2, axis).
        const A0 = vid(axis, s, t, -1), A1 = vid(axis, s, t, 1);
        const B0 = vid(a1, t, -1, s), B1 = vid(a1, t, 1, s);
        tri(A0, A1, B1, wn);
        tri(A0, B1, B0, wn);
      }
    }
  }

  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    tri(vid(0, sx, sy, sz), vid(1, sy, sz, sx), vid(2, sz, sx, sy), f.dir([sx, sy, sz]));
  }
}

/** A flat four-sided panel. Corners go around the edge, seen from the front. */
export function quad(b: Bucket, f: Frame, p: [V3, V3, V3, V3], uv?: [number, number][], color?: V3): void {
  const base = b.pos.length / 3;
  const w = p.map((q) => f.point(q));
  const e1 = [w[1][0] - w[0][0], w[1][1] - w[0][1], w[1][2] - w[0][2]];
  const e2 = [w[3][0] - w[0][0], w[3][1] - w[0][1], w[3][2] - w[0][2]];
  const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  const l = Math.hypot(n[0], n[1], n[2]) || 1;
  const L1 = Math.hypot(e1[0], e1[1], e1[2]);
  const L2 = Math.hypot(e2[0], e2[1], e2[2]);
  const UV = uv ?? [[0, 0], [L1, 0], [L1, L2], [0, L2]];
  for (let i = 0; i < 4; i++) {
    b.pos.push(...w[i]);
    b.nor.push(n[0] / l, n[1] / l, n[2] / l);
    b.uv.push(UV[i][0], UV[i][1]);
    if (b.col) b.col.push(...(color ?? [1, 1, 1]));
  }
  b.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

/** Copy a three.js shape (a tube, a turned bowl) into the bucket. */
export function add(b: Bucket, f: Frame, g: THREE.BufferGeometry, m?: THREE.Matrix4): void {
  const geo = m ? g.clone().applyMatrix4(m) : g;
  const P = geo.attributes.position;
  const N = geo.attributes.normal;
  const U = geo.attributes.uv;
  const base = b.pos.length / 3;
  for (let i = 0; i < P.count; i++) {
    b.pos.push(...f.point([P.getX(i), P.getY(i), P.getZ(i)]));
    b.nor.push(...f.dir([N.getX(i), N.getY(i), N.getZ(i)]));
    b.uv.push(U ? U.getX(i) : 0, U ? U.getY(i) : 0);
  }
  if (geo.index) for (let i = 0; i < geo.index.count; i++) b.idx.push(base + geo.index.getX(i));
  else for (let i = 0; i < P.count; i++) b.idx.push(base + i);
  if (m) geo.dispose();
  g.dispose();
}

/** Same number for the same name, so a cabinet keeps its own piece of wood between rebuilds. */
export function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}
