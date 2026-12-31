import * as THREE from "three";
import { add, box, Bucket, Frame, quad, type BoxOpts, type V3 } from "./mesh";

export const IN = 0.0254;

/** Every surface in the room. One material and one draw call each (shell parts have a few more). */
export type Mat =
  | "base" | "upper" | "island" | "gap"
  | "counter" | "splash"
  | "steel" | "trim" | "glass" | "iron" | "black" | "mirror"
  | "pull" | "lamp"
  | "ceramic" | "leaf" | "soil" | "fruit" | "board" | "linen"
  | "seat" | "bulb" | "strip"
  | "floor" | "wall" | "ceiling" | "white";

/** Writes parts in inches into one buffer per material. */
export class Kit {
  readonly buckets = new Map<Mat, Bucket>();
  f: Frame = new Frame(0, 0, 0, 0);

  at(xIn: number, zIn: number, rotDeg = 0): this {
    this.f = new Frame(xIn * IN, 0, zIn * IN, rotDeg);
    return this;
  }
  b(m: Mat): Bucket {
    let b = this.buckets.get(m);
    if (!b) this.buckets.set(m, (b = new Bucket()));
    return b;
  }
  /** Box between two corners. `bevel` is in millimeters here. */
  box(m: Mat, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, bevelMm: number | [number, number, number, number, number, number] = 1, o: Omit<BoxOpts, "bevel"> = {}): void {
    const bevel = typeof bevelMm === "number" ? bevelMm / 1000 : (bevelMm.map((v) => v / 1000) as [number, number, number, number, number, number]);
    box(this.b(m), this.f, [x0 * IN, y0 * IN, z0 * IN], [x1 * IN, y1 * IN, z1 * IN], { ...o, bevel });
  }
  quad(m: Mat, p: [V3, V3, V3, V3], uv?: [number, number][]): void {
    quad(this.b(m), this.f, p.map((q) => q.map((v) => v * IN)) as [V3, V3, V3, V3], uv);
  }
  /** Any three.js shape already in inches. */
  shape(m: Mat, g: THREE.BufferGeometry): void {
    add(this.b(m), this.f, g.scale(IN, IN, IN));
  }
  cyl(m: Mat, rTop: number, rBot: number, h: number, x: number, y0: number, z: number, seg = 24, open = false): void {
    this.shape(m, new THREE.CylinderGeometry(rTop, rBot, h, seg, 1, open).translate(x, y0 + h / 2, z));
  }
  rodX(m: Mat, r: number, x0: number, x1: number, y: number, z: number, seg = 14): void {
    this.shape(m, new THREE.CylinderGeometry(r, r, x1 - x0, seg).rotateZ(Math.PI / 2).translate((x0 + x1) / 2, y, z));
  }
  rodZ(m: Mat, r: number, x: number, y: number, z0: number, z1: number, seg = 14): void {
    this.shape(m, new THREE.CylinderGeometry(r, r, z1 - z0, seg).rotateX(Math.PI / 2).translate(x, y, (z0 + z1) / 2));
  }
  rodY(m: Mat, r: number, x: number, y0: number, y1: number, z: number, seg = 14): void {
    this.cyl(m, r, r, y1 - y0, x, y0, z, seg);
  }
  lathe(m: Mat, pts: Array<[number, number]>, x: number, y: number, z: number, seg = 36, sx = 1): void {
    const g = new THREE.LatheGeometry(pts.map(([a, b]) => new THREE.Vector2(a, b)), seg);
    g.scale(sx, 1, 1).translate(x, y, z);
    this.shape(m, g);
  }
  tube(m: Mat, pts: V3[], r: number, seg = 28, sides = 12): void {
    const c = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, "centripetal");
    this.shape(m, new THREE.TubeGeometry(c, seg, r, sides));
  }
}
