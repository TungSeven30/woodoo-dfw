import * as THREE from "three";
import type { LightId } from "./design";
import { IN } from "./kit";
import type { RoomBox, Opening } from "./room";

/**
 * Daylight and lamps, in one consistent scale. The windows are real area lights: while the
 * picture is still, each pass lights the room from a different point on the glass, and the
 * average of the passes is a true soft shadow. Moving, one point near the middle stands in.
 */

export interface LightMood {
  sun: { color: string; power: number; up: number; along: number };
  sky: { color: string; radiance: number };
  /** How bright the view outside looks. Lower than the light it gives, as a camera would show it. */
  view: { color: string; level: number };
  lamp: { color: string; power: number };
  bulb: number;
  strip: number;
  exposure: number;
}

export const MOODS: Record<LightId, LightMood> = {
  morning: {
    sun: { color: "#ffd2a0", power: 15, up: 0.42, along: 0.42 },
    sky: { color: "#dfe9f7", radiance: 5.6 },
    view: { color: "#fff3e2", level: 2.6 },
    lamp: { color: "#ffd3a1", power: 1.2 },
    bulb: 4, strip: 1.1, exposure: 0.95,
  },
  midday: {
    sun: { color: "#fff0da", power: 15, up: 0.95, along: 0.3 },
    sky: { color: "#e9f0fb", radiance: 6.6 },
    view: { color: "#ffffff", level: 3 },
    lamp: { color: "#ffe2c2", power: 2.6 },
    bulb: 5, strip: 1.1, exposure: 1.16,
  },
  evening: {
    sun: { color: "#ffc998", power: 0.3, up: 0.16, along: 0.5 },
    sky: { color: "#93a6cc", radiance: 0.55 },
    view: { color: "#7f93c4", level: 0.32 },
    lamp: { color: "#fff0dc", power: 14 },
    bulb: 7, strip: 2, exposure: 1.3,
  },
};

interface Pane {
  center: THREE.Vector3;
  /** Half extents along the wall and up. */
  a: THREE.Vector3;
  b: THREE.Vector3;
  inward: THREE.Vector3;
  area: number;
}

function panesOf(r: RoomBox): Pane[] {
  const out: Pane[] = [];
  const add = (list: Opening[], at: (s: number, y: number) => THREE.Vector3, along: THREE.Vector3, inward: THREE.Vector3) => {
    for (const o of list) {
      const w = (o.a1 - o.a0) * IN, h = (o.y1 - o.y0) * IN;
      out.push({ center: at((o.a0 + o.a1) / 2, (o.y0 + o.y1) / 2), a: along.clone().multiplyScalar(w / 2), b: new THREE.Vector3(0, h / 2, 0), inward, area: w * h });
    }
  };
  const Z = new THREE.Vector3(0, 0, 1), X = new THREE.Vector3(1, 0, 0);
  add(r.left, (s, y) => new THREE.Vector3(r.x0 * IN + 0.01, y * IN, (r.z0 + s) * IN), Z, X.clone());
  add(r.right, (s, y) => new THREE.Vector3(r.x1 * IN - 0.01, y * IN, (r.z0 + s) * IN), Z, X.clone().negate());
  add(r.front, (s, y) => new THREE.Vector3((r.x0 + s) * IN, y * IN, r.z1 * IN - 0.01), X, Z.clone().negate());
  return out;
}

const halton = (i: number, b: number) => {
  let f = 1, r = 0;
  for (; i > 0; i = Math.floor(i / b)) {
    f /= b;
    r += f * (i % b);
  }
  return r;
};

const COS_FALLOFF = 1.36;

export class Lights {
  readonly group = new THREE.Group();
  private sun: THREE.DirectionalLight;
  private sky: [THREE.SpotLight, THREE.SpotLight];
  private lamp: THREE.SpotLight;
  private groups: [Pane[], Pane[]] = [[], []];
  private lamps: THREE.Vector3[] = [];
  private sunDir = new THREE.Vector3();
  private mid = new THREE.Vector3();
  mood: LightMood = MOODS.midday;

  constructor(size: number) {
    this.sun = new THREE.DirectionalLight();
    const spot = () => {
      const s = new THREE.SpotLight("#fff", 1, 0, 1.36, 1, 2);
      s.shadow.camera.near = 0.03;
      s.shadow.bias = -0.0006;
      s.shadow.normalBias = 0.012;
      return s;
    };
    this.sky = [spot(), spot()];
    this.lamp = spot();
    this.lamp.angle = 1.15;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.01;
    for (const l of this.all()) {
      l.castShadow = true;
      l.shadow.mapSize.setScalar(size);
      l.shadow.autoUpdate = false;
      l.shadow.radius = 2.4;
      this.group.add(l, l.target);
    }
  }
  private all() {
    return [this.sun, ...this.sky, this.lamp];
  }

  setRoom(r: RoomBox, lamps: Array<[number, number, number]>): void {
    const side = [...r.left, ...r.right].length;
    const all = panesOf(r);
    this.groups = [all.slice(0, side), all.slice(side)];
    this.lamps = lamps.map(([x, y, z]) => new THREE.Vector3(x * IN, y * IN, z * IN));
    this.mid.set(((r.x0 + r.x1) / 2) * IN, 0.8, ((r.z0 + r.z1) / 2) * IN);
    const R = 0.5 * Math.hypot(r.x1 - r.x0, r.z1 - r.z0, r.h) * IN + 0.4;
    const c = this.sun.shadow.camera;
    c.left = c.bottom = -R;
    c.right = c.top = R;
    c.near = 0.1;
    c.far = R * 2 + 12;
    c.updateProjectionMatrix();
    this.from = r.sunFrom;
    this.setMood(this.mood);
  }
  private from: RoomBox["sunFrom"] = "left";

  setMood(m: LightMood): void {
    this.mood = m;
    const { up, along } = m.sun;
    if (this.from === "left") this.sunDir.set(-1, up, along);
    else if (this.from === "right") this.sunDir.set(1, up, along);
    else this.sunDir.set(-along, up, 1);
    this.sunDir.normalize();
    this.sun.color.set(m.sun.color);
    this.sun.intensity = m.sun.power;
    for (const s of this.sky) s.color.set(m.sky.color);
    this.lamp.color.set(m.lamp.color);
    this.rest();
  }

  /** One fixed set of lights, for moving and for measuring the bounce light. */
  rest(): void {
    this.place(-1);
  }

  /** Move every light to its next point. n counts passes from 0. */
  place(n: number): void {
    const moving = n < 0;
    const d = this.sunDir.clone();
    if (!moving) {
      // The sun is a small disc, so its shadows soften with distance.
      const a = halton(n + 1, 2) * Math.PI * 2, q = Math.sqrt(halton(n + 1, 3)) * 0.011;
      d.x += Math.cos(a) * q;
      d.y += Math.sin(a) * q;
      d.z -= Math.cos(a) * q * 0.5;
    }
    this.sun.position.copy(this.mid).addScaledVector(d.normalize(), this.sun.shadow.camera.right + 6);
    this.sun.target.position.copy(this.mid);
    this.sky.forEach((s, gi) => {
      const g = this.groups[gi];
      if (!g.length) {
        s.intensity = 0;
        s.position.set(0, 1, 0);
        s.target.position.set(0, 0, 0);
        return;
      }
      const total = g.reduce((t, p) => t + p.area, 0);
      let p = g[0];
      let u = 0, v = 0.12;
      if (moving) {
        // Stand in the middle of all the glass on this side.
        const c = g.reduce((t, q) => t.addScaledVector(q.center, q.area / total), new THREE.Vector3());
        p = { ...g[0], center: c };
      } else {
        let pick = halton(n + 1, 5 + gi * 2) * total;
        for (const q of g) {
          p = q;
          if ((pick -= q.area) <= 0) break;
        }
        u = halton(n + 1 + gi * 7, 2) * 2 - 1;
        v = halton(n + 1 + gi * 7, 3) * 2 - 1;
      }
      s.position.copy(p.center).addScaledVector(p.a, u * 0.96).addScaledVector(p.b, v * 0.96);
      s.target.position.copy(s.position).add(p.inward);
      s.intensity = (this.mood.sky.radiance * total) / COS_FALLOFF;
    });
    const L = this.lamps;
    if (L.length) {
      if (moving) {
        const c = L.reduce((t, q) => t.addScaledVector(q, 1 / L.length), new THREE.Vector3());
        this.lamp.position.copy(c);
      } else {
        this.lamp.position.copy(L[n % L.length]);
        this.lamp.position.x += (halton(n + 1, 2) - 0.5) * 0.09;
        this.lamp.position.z += (halton(n + 1, 3) - 0.5) * 0.09;
      }
      this.lamp.target.position.copy(this.lamp.position).add(new THREE.Vector3(0, -1, 0.0001));
    }
    this.lamp.intensity = this.mood.lamp.power;
    for (const l of this.all()) {
      l.updateMatrixWorld();
      l.target.updateMatrixWorld();
      l.shadow.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const l of this.all()) l.dispose();
  }
}
