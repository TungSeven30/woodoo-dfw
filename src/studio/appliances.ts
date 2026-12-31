import * as THREE from "three";
import type { FixturePlacement } from "@/config/layouts";
import { hash } from "./mesh";
import { COUNTER_TOP_IN as TOP } from "./room";
import type { Kit, Mat } from "./kit";

/**
 * Appliances and small things at real size, inches. Wall pieces start at the wall line and come
 * toward +z, inside the space the planner reserves for them.
 */

function tubeHandle(k: Kit, m: Mat, dir: "x" | "y", a0: number, a1: number, other: number, z: number, out: number, r = 0.42) {
  const inset = Math.min(2.2, (a1 - a0) * 0.12);
  if (dir === "x") {
    k.rodX(m, r, a0, a1, other, z + out, 18);
    for (const a of [a0 + inset, a1 - inset]) k.rodZ(m, r * 0.72, a, other, z, z + out);
  } else {
    k.rodY(m, r, other, a0, a1, z + out, 18);
    for (const a of [a0 + inset, a1 - inset]) k.rodZ(m, r * 0.72, other, a, z, z + out);
  }
}

export function fridge(k: Kit, w: number): void {
  const h = 70;
  const x = w / 2;
  const split = 30;
  const g = 0.09;
  k.box("trim", -x, 0.8, 0.5, x, h, 24, 1);
  k.box("black", -x + 0.2, 4, 24, x - 0.2, h - 0.2, 24.25, 0);
  k.box("steel", -x, split, 24.35, -g, h, 26.2, 3);
  k.box("steel", g, split, 24.35, x, h, 26.2, 3);
  k.box("steel", -x, 4.2, 24.35, x, split - 2 * g, 26.2, 3);
  for (const s of [-1, 1]) tubeHandle(k, "trim", "y", split + 5, h - 6, s * 2.1, 26.2, 2);
  tubeHandle(k, "trim", "x", -x + 4, x - 4, split - 4, 26.2, 2);
  k.box("black", -x + 0.5, 0.6, 20, x - 0.5, 3.9, 23.2, 0);
  for (let i = 0; i < 5; i++) k.box("trim", -x + 1.5, 1 + i * 0.58, 23.2, x - 1.5, 1.25 + i * 0.58, 23.4, 0);
}

export function range(k: Kit, w: number): void {
  const x = w / 2;
  const top = 35.6;
  k.box("trim", -x, 5, 0.2, x, top, 24.6, 1);
  k.box("black", -x + 1, 0.5, 2, x - 1, 5, 21.5, 0);
  for (const s of [-1, 1]) for (const z of [4, 22.6]) k.cyl("trim", 0.8, 0.95, 5, s * (x - 2), 0, z, 18);
  k.box("steel", -x + 0.2, 1.6, 22.6, x - 0.2, 4.8, 23.4, 1);
  // Oven door: steel frame, dark window, tube handle.
  k.box("steel", -x + 0.12, 5.2, 24.7, x - 0.12, 27, 26.2, 3);
  k.box("black", -x + 4.4, 9.6, 26.15, x - 4.4, 20.8, 26.26, 0);
  k.box("glass", -x + 4.7, 9.9, 26.2, x - 4.7, 20.5, 26.34, 1);
  tubeHandle(k, "trim", "x", -x + 1.6, x - 1.6, 24.4, 26.2, 2.1, 0.5);
  // Control panel leans back a little, as on a pro range.
  k.quad("steel", [[-x, 27.4, 27], [x, 27.4, 27], [x, 34.6, 26.1], [-x, 34.6, 26.1]]);
  k.quad("steel", [[-x, 27.4, 24.6], [x, 27.4, 24.6], [x, 27.4, 27], [-x, 27.4, 27]].reverse() as [[number, number, number], [number, number, number], [number, number, number], [number, number, number]]);
  for (const s of [-1, 1]) {
    const q: [[number, number, number], [number, number, number], [number, number, number], [number, number, number]] = [[s * x, 27.4, 24.6], [s * x, 27.4, 27], [s * x, 34.6, 26.1], [s * x, 34.6, 24.6]];
    k.quad("steel", s < 0 ? q : (q.reverse() as typeof q));
  }
  const cols = w >= 34 ? 3 : 2;
  const knobs = cols * 2 + 1;
  for (let i = 0; i < knobs; i++) {
    const kx = -x + 3.4 + (i * (w - 6.8)) / (knobs - 1);
    k.rodZ("trim", 1.2, kx, 31, 26.4, 26.85, 28);
    k.rodZ("black", 0.98, kx, 31, 26.8, 28.05, 28);
    k.box("trim", kx - 0.07, 31.1, 28.03, kx + 0.07, 31.85, 28.09, 0);
  }
  // Bullnose, cooktop tray, burners and cast-iron grates.
  k.rodX("steel", 0.75, -x, x, 34.9, 26, 20);
  k.box("steel", -x, 34.6, 0.2, x, top, 26, 1);
  k.box("black", -x + 0.8, top - 0.05, 2.4, x - 0.8, top + 0.06, 24, 0);
  k.box("steel", -x, top, 0.2, x, top + 2.6, 1.6, 1.5);
  const cw = (w - 1.2) / cols;
  for (let c = 0; c < cols; c++) {
    const cx = -x + 0.6 + cw * (c + 0.5);
    for (const cz of [7.6, 18.6]) {
      k.cyl("trim", 2.2, 2.5, 0.45, cx, top + 0.05, cz, 28);
      k.cyl("iron", 1.7, 1.75, 0.4, cx, top + 0.5, cz, 28);
      for (let a = 0; a < 4; a++) {
        const r = (a * Math.PI) / 2 + Math.PI / 4;
        const dx = Math.cos(r), dz = Math.sin(r);
        k.tube("iron", [[cx + dx * 1.2, top + 1.35, cz + dz * 1.2], [cx + dx * 4.6, top + 1.35, cz + dz * 4.6]], 0.2, 1, 6);
      }
      k.box("iron", cx - cw / 2 + 0.2, top + 1.1, cz - 0.2, cx - 1.5, top + 1.55, cz + 0.2, 0.8);
      k.box("iron", cx + 1.5, top + 1.1, cz - 0.2, cx + cw / 2 - 0.2, top + 1.55, cz + 0.2, 0.8);
      k.box("iron", cx - 0.2, top + 1.1, cz - 5.3, cx + 0.2, top + 1.55, cz - 1.5, 0.8);
      k.box("iron", cx - 0.2, top + 1.1, cz + 1.5, cx + 0.2, top + 1.55, cz + 5.3, 0.8);
    }
    const a = cx - cw / 2 + 0.12, b = cx + cw / 2 - 0.12;
    for (const z of [2.3, 13.1, 23.7]) k.box("iron", a, top + 0.35, z - 0.24, b, top + 1.55, z + 0.24, 0.8);
    k.box("iron", a, top + 0.35, 2.3, a + 0.45, top + 1.55, 23.7, 0.8);
    k.box("iron", b - 0.45, top + 0.35, 2.3, b, top + 1.55, 23.7, 0.8);
  }
}

export function hood(k: Kit, w: number, ceiling: number): void {
  const x = w / 2;
  const y = 66.4;
  const d = 19.6;
  k.box("steel", -x, y, 0.6, x, y + 2.6, d, 1.5);
  k.box("black", -x + 1.4, y - 0.06, 2.4, x - 1.4, y + 0.02, d - 1.6, 0);
  const n = Math.round((w - 4) / 1.6);
  for (let i = 0; i < n; i++) {
    const a = -x + 2 + ((w - 4) * (i + 0.5)) / n;
    k.box("trim", a - 0.4, y - 0.12, 3, a + 0.2, y - 0.02, d - 5, 0);
  }
  for (const s of [-1, 1]) k.cyl("bulb", 1, 1, 0.08, s * w * 0.28, y - 0.14, d - 3.2, 20);
  // The canopy: a straight-sided taper into a chimney that runs to the ceiling.
  const cx = Math.max(6, w * 0.2);
  const cz = 11.6;
  const y1 = y + 2.6;
  const y2 = Math.min(ceiling - 4, y1 + 10.5);
  k.quad("steel", [[-x, y1, d], [x, y1, d], [cx, y2, cz], [-cx, y2, cz]]);
  k.quad("steel", [[x, y1, d], [x, y1, 0.6], [cx, y2, 0.6], [cx, y2, cz]]);
  k.quad("steel", [[-x, y1, 0.6], [-x, y1, d], [-cx, y2, cz], [-cx, y2, 0.6]]);
  k.box("steel", -cx, y2, 0.6, cx, ceiling - 0.02, cz, 1);
}

export function dishwasher(k: Kit, w: number, panel: boolean): void {
  const x = w / 2;
  k.box("black", -x + 0.2, panel ? 4.6 : 0.4, 2, x - 0.2, 34.3, 24, 0);
  if (panel) return;
  k.box("steel", -x + 0.05, 4.6, 24.1, x - 0.05, 34.1, 25.4, 2.5);
  tubeHandle(k, "trim", "x", -x + 2, x - 2, 31.2, 25.4, 1.7);
  k.box("black", -x, 0.4, 20, x, 4.4, 20.8, 0);
}

function faucet(k: Kit, m: Mat, x: number, y: number, z: number, h: number, reach: number): void {
  k.cyl(m, 1.05, 1.1, 0.35, x, y, z, 24);
  const r = reach / 2;
  const pts: Array<[number, number, number]> = [[x, y, z], [x, y + h * 0.35, z], [x, y + h - r, z]];
  for (let i = 1; i <= 8; i++) {
    const a = Math.PI - (i * Math.PI) / 8;
    pts.push([x, y + h - r + Math.sin(a) * r, z + r + Math.cos(a) * r]);
  }
  pts.push([x, y + h - r - 1.8, z + reach]);
  k.tube(m, pts, 0.5, 44, 14);
  k.cyl(m, 0.62, 0.7, 3.4, x, y + h - r - 4.8, z + reach, 18);
  k.rodX(m, 0.42, x + 0.4, x + 1.9, y + 3, z, 14);
  k.tube(m, [[x + 1.7, y + 3, z], [x + 2.1, y + 4.4, z - 0.3], [x + 2.3, y + 6, z - 0.7]], 0.2, 8, 8);
}

/** The bowl hangs under the hole the counter leaves for it. */
export function sink(k: Kit, w: number, metal: Mat): void {
  const x = w / 2;
  const z0 = 4.6, z1 = 20.4;
  const y = TOP - 1.45;
  const b = y - 9.2;
  k.quad("trim", [[-x, b, z1], [x, b, z1], [x, b, z0], [-x, b, z0]]);
  k.quad("trim", [[-x, b, z0], [x, b, z0], [x, y, z0], [-x, y, z0]]);
  k.quad("trim", [[x, b, z1], [-x, b, z1], [-x, y, z1], [x, y, z1]]);
  k.quad("trim", [[-x, b, z1], [-x, b, z0], [-x, y, z0], [-x, y, z1]]);
  k.quad("trim", [[x, b, z0], [x, b, z1], [x, y, z1], [x, y, z0]]);
  k.cyl("black", 1.6, 1.6, 0.06, 0, b, 9.6, 24);
  faucet(k, metal, 0, TOP, 2.9, 15.6, 8);
}

export function basin(k: Kit, metal: Mat): void {
  k.lathe("ceramic", [[0, 0.02], [4.4, 0.02], [5.6, 0.6], [7, 2.4], [7.8, 4.9], [7.62, 5], [7.5, 4.85], [6.6, 2.7], [5, 1.2], [0, 0.9]], 0, TOP, 9.8, 56, 1.2);
  k.cyl("trim", 0.9, 0.9, 0.05, 0, TOP + 0.92, 9.8, 20);
  faucet(k, metal, 0, TOP, 2.4, 12, 6);
}

export function mirror(k: Kit, w: number, metal: Mat): void {
  const x = w / 2;
  k.box(metal, -x, 44, 0.02, x, 76, 0.9, 2);
  k.box("mirror", -x + 0.5, 44.5, 0.8, x - 0.5, 75.5, 1, 0);
  // A slim light over the glass.
  k.box(metal, -x * 0.7, 79, 0, x * 0.7, 80, 2.4, 1);
  k.box("bulb", -x * 0.7, 78.7, 0.6, x * 0.7, 79, 2.2, 0);
}

export function stool(k: Kit, metal: Mat): void {
  const s = 25.5;
  k.shape("seat", saddle(s));
  const legs: Array<[number, number]> = [[-6.2, -5.4], [6.2, -5.4], [6.2, 5.4], [-6.2, 5.4]];
  for (const [x, z] of legs) k.tube(metal, [[x * 0.86, s - 0.6, z * 0.86], [x, 0, z]], 0.38, 1, 10);
  for (let i = 0; i < 4; i++) {
    const [a, b] = [legs[i], legs[(i + 1) % 4]];
    k.tube(metal, [[a[0] * 0.97, 8, a[1] * 0.97], [b[0] * 0.97, 8, b[1] * 0.97]], 0.28, 1, 8);
    k.tube(metal, [[a[0] * 0.86, s - 0.8, a[1] * 0.86], [b[0] * 0.86, s - 0.8, b[1] * 0.86]], 0.28, 1, 8);
  }
}

/** An upholstered pad: a rounded slab that dips in the middle. */
function saddle(y: number): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 40, 20);
  const p = g.attributes.position;
  const sq = (v: number, e: number) => Math.sign(v) * Math.pow(Math.abs(v), e);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), yy = p.getY(i), z = p.getZ(i);
    const nx = sq(x, 0.42) * 8, nz = sq(z, 0.42) * 7;
    const dip = 0.5 * (nx / 8) ** 2;
    p.setXYZ(i, nx, y + sq(yy, 0.5) * 1.15 + 0.4 + dip, nz);
  }
  g.computeVertexNormals();
  return g;
}

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Olive branches in a stoneware jug. */
export function plant(k: Kit, seed: number): void {
  const r = rng(Math.floor(hash(`plant${seed}`) * 1e9));
  k.lathe("ceramic", [[0, 0], [2, 0], [2.9, 0.7], [3.3, 2.6], [2.9, 4.6], [1.7, 6], [1.55, 6.9], [1.8, 7.3], [1.6, 7.3], [1.35, 6.9], [1.4, 5.8]], 0, TOP, 0, 40);
  const up = new THREE.Vector3(0, 1, 0);
  for (let b = 0; b < 9; b++) {
    const a = (b / 9) * Math.PI * 2 + r() * 0.6;
    const lean = 1.2 + r() * 3.6;
    const h = 6.5 + r() * 2.3 - lean * 0.35;
    const p0: [number, number, number] = [0, TOP + 6, 0];
    const p1: [number, number, number] = [Math.cos(a) * lean * 0.45, TOP + 7 + h * 0.55, Math.sin(a) * lean * 0.45];
    const p2: [number, number, number] = [Math.cos(a) * lean, TOP + 7 + h, Math.sin(a) * lean];
    k.tube("soil", [p0, p1, p2], 0.07, 6, 5);
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(...p0), new THREE.Vector3(...p1), new THREE.Vector3(...p2));
    for (let i = 0; i < 14; i++) {
      const t = 0.3 + (i / 14) * 0.7;
      const p = curve.getPoint(t);
      const side = i % 2 ? 1 : -1;
      const g = new THREE.SphereGeometry(1, 6, 4).scale(0.24, 0.045, 0.92).translate(0, 0, 0.9);
      const dir = new THREE.Vector3(Math.cos(a + side * (1 + r() * 0.8)), 0.35 + r() * 0.7, Math.sin(a + side * (1 + r() * 0.8))).normalize();
      const m = new THREE.Matrix4().lookAt(dir, new THREE.Vector3(), up);
      const s = 0.75 + r() * 0.5;
      g.scale(s, s, s).applyMatrix4(m).translate(p.x, p.y, p.z);
      k.shape("leaf", g);
    }
  }
}

export function fruitBowl(k: Kit, seed: number): void {
  const r = rng(77 + seed);
  k.lathe("ceramic", [[0, 0], [2, 0], [2.1, 0.4], [4.4, 1.7], [5.5, 3.3], [5.35, 3.35], [4.2, 1.95], [1.9, 0.8], [0, 0.7]], 0, TOP, 0, 44);
  const spots: Array<[number, number, number]> = [[2, 2.6, 0.6], [-1, 2.6, 2], [-1.7, 2.6, -1.2], [1, 2.7, -2], [0.1, 4.2, 0]];
  for (const [x, y, z] of spots) {
    const s = 1.3 + r() * 0.12;
    k.shape("fruit", new THREE.SphereGeometry(s, 20, 14).scale(1.08, 0.96, 1).rotateY(r() * 6).translate(x, TOP + y, z));
  }
}

/** Two cutting boards leaning on the backsplash, and a crock of spoons. */
export function boards(k: Kit): void {
  const lean = 0.2;
  const board = (x: number, w: number, h: number, z: number) => {
    const s = new THREE.Shape();
    const r = 1.2;
    s.moveTo(-w / 2 + r, 0).lineTo(w / 2 - r, 0).quadraticCurveTo(w / 2, 0, w / 2, r).lineTo(w / 2, h - r).quadraticCurveTo(w / 2, h, w / 2 - r, h).lineTo(-w / 2 + r, h).quadraticCurveTo(-w / 2, h, -w / 2, h - r).lineTo(-w / 2, r).quadraticCurveTo(-w / 2, 0, -w / 2 + r, 0);
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.7, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.08, bevelSegments: 2, curveSegments: 6 });
    g.rotateX(-lean).translate(x, TOP + 0.1, z);
    k.shape("board", g);
  };
  board(-1.5, 10, 14.5, 3.4);
  board(2.6, 7.5, 10.5, 4.5);
  k.lathe("ceramic", [[0, 0], [2.4, 0], [2.6, 0.4], [2.6, 6], [2.45, 6.1], [2.35, 5.9], [2.3, 0.6]], 10.5, TOP, 5.4, 36);
  for (const [dx, dz, h] of [[-0.9, 0.3, 11.5], [0.7, -0.6, 12.6], [0.9, 0.9, 10.8]] as const) {
    k.tube("board", [[10.5 + dx * 0.5, TOP + 1, 5.4 + dz * 0.5], [10.5 + dx * 1.9, TOP + h, 5.4 + dz * 1.4]], 0.2, 2, 8);
    k.shape("board", new THREE.SphereGeometry(1, 14, 10).scale(0.95, 1.4, 0.35).translate(10.5 + dx * 2.05, TOP + h + 0.9, 5.4 + dz * 1.5));
  }
}

/** A shallow spun-metal dome on a thin cord. */
export function pendant(k: Kit, yCenter: number, ceiling: number): void {
  const y = yCenter - 3.4;
  k.lathe("pull", [[6.6, 0], [6.5, 0.9], [5.6, 2.8], [3.8, 4.5], [1.6, 5.5], [0.9, 5.8], [0.9, 7]], 0, y, 0, 48);
  k.lathe("white", [[0.8, 5.5], [1.5, 5.3], [3.7, 4.35], [5.45, 2.7], [6.35, 0.85], [6.6, 0]], 0, y, 0, 48);
  k.shape("bulb", new THREE.SphereGeometry(1.5, 24, 16).translate(0, y + 2.9, 0));
  k.rodY("black", 0.1, 0, y + 7, ceiling, 0, 8);
  k.cyl("pull", 2.3, 2.3, 0.9, 0, ceiling - 0.9, 0, 32);
}

export function fixture(k: Kit, f: FixturePlacement, i: number, ceiling: number, opts: { panel: boolean; metal: Mat }): void {
  const w = f.widthIn ?? 30;
  k.at(f.xIn, f.zIn, f.rotYDeg ?? 0);
  switch (f.kind) {
    case "fridge": if (!opts.panel) fridge(k, w); break;
    case "range": range(k, w); break;
    case "hood": hood(k, w, ceiling); break;
    case "dishwasher": dishwasher(k, w, opts.panel); break;
    case "sink": sink(k, w, opts.metal); break;
    case "vessel-basin": basin(k, opts.metal); break;
    case "mirror": mirror(k, w, opts.metal); break;
    case "stool": stool(k, opts.metal === "trim" ? "black" : opts.metal); break;
    case "plant-counter": plant(k, i); break;
    case "fruit-bowl": fruitBowl(k, i); break;
  }
}
