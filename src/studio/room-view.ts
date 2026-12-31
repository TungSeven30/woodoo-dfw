import * as THREE from "three";
import { LightProbeGridWebGL } from "three/examples/jsm/lighting/LightProbeGridWebGL.js";
import { planBoxes, type Box3In, type PlannedRoom } from "@/engine/kitchen-planner";
import { SITE_CONFIG } from "@/config/site";
import { buildRoom, type BuiltRoom, type Side } from "./build";
import { planDesign, type StudioDesign } from "./design";
import { IN, type Mat } from "./kit";
import { Lights, MOODS } from "./light";
import { Passes } from "./passes";
import { cameraFor, roomFor, type CameraSpot, type RoomBox } from "./room";
import { Surfaces } from "./surfaces";

/**
 * The studio's 3D room. It draws one light frame while anything moves, then, once the picture is
 * still, keeps adding passes with the lights nudged each time until shadows and edges are clean,
 * and stops. The Photograph button does the same at a larger size with more passes.
 */

export interface Quality {
  /** Phones get fewer passes, smaller shadow maps and a lower moving resolution. */
  phone: boolean;
  /** No camera glide, no cross-fades. Everything else is the same. */
  calm: boolean;
  dpr: number;
  stillPasses?: number;
}

export interface ViewEvents {
  /** First full picture is on screen. */
  onReady?: () => void;
  onLost?: () => void;
  /** Outline of the selected piece in CSS pixels, or null when it is out of view or nothing is picked. */
  onOutline?: (o: { points: Array<[number, number]>; x: number; y: number } | null) => void;
}

export type StudioView = "room" | "close";

const ease = (t: number) => t * t * (3 - 2 * t);
const clamp = THREE.MathUtils.clamp;

interface Pose { yaw: number; pitch: number; zoom: number; tx: number; ty: number; tz: number }

export class RoomView {
  private r: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private bakeScene = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(40, 1, 0.08, 40);
  private lights: Lights;
  private bakeLights: Lights;
  private surf: Surfaces;
  private passes: Passes;
  private rtMsaa: THREE.WebGLRenderTarget;
  private rtOne: THREE.WebGLRenderTarget;
  private ldrMove: THREE.WebGLRenderTarget;
  private ldrStill: THREE.WebGLRenderTarget;
  private ldrPrev: THREE.WebGLRenderTarget;
  private ldrNow: THREE.WebGLRenderTarget;
  private content = new THREE.Group();
  private sides = new Map<Side, THREE.Mesh[]>();
  private grid: LightProbeGridWebGL | null = null;
  private env: THREE.WebGLRenderTarget | null = null;
  private pmrem: THREE.PMREMGenerator;
  private proxyMat = new THREE.MeshLambertMaterial({ vertexColors: true, shadowSide: THREE.DoubleSide });

  private design: StudioDesign | null = null;
  private plan: PlannedRoom | null = null;
  private box: RoomBox | null = null;
  private spot: CameraSpot | null = null;
  private view: StudioView = "room";
  private pose: Pose = { yaw: 0, pitch: 0, zoom: 1, tx: 0, ty: 0, tz: 0 };
  private goal: Pose = { ...this.pose };
  private boxes: Array<Box3In & { slot?: string }> = [];
  private selected: string | null = null;

  private raf = 0;
  private dirty = true;
  private still = 0;
  private quietSince = 0;
  private fade = 1;
  private fadeFrom = 0;
  private ready = false;
  private dead = false;
  private shooting = false;
  private scale: number;
  private css = { w: 2, h: 2 };
  private frameMs: number[] = [];
  private lastFrame = 0;
  private serial = 0;
  private visible = true;

  constructor(private canvas: HTMLCanvasElement, private q: Quality, private ev: ViewEvents = {}) {
    this.r = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: "high-performance", stencil: false, depth: false });
    this.r.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.r.toneMapping = THREE.NoToneMapping;
    this.r.shadowMap.enabled = true;
    this.r.shadowMap.type = THREE.PCFShadowMap;
    this.r.autoClear = false;
    this.r.info.autoReset = true;
    this.scale = q.phone ? Math.min(q.dpr, 1.5) : Math.min(q.dpr, 1.5);
    this.lights = new Lights(q.phone ? 1024 : 2048);
    this.bakeLights = new Lights(1024);
    this.surf = new Surfaces(Math.min(8, this.r.capabilities.getMaxAnisotropy()));
    this.passes = new Passes(this.r, q.phone ? 8 : 12);
    this.pmrem = new THREE.PMREMGenerator(this.r);
    this.scene.background = new THREE.Color("#e9e6e0");
    this.scene.add(this.lights.group, this.content);
    this.bakeScene.background = new THREE.Color("#000");
    this.bakeScene.add(this.bakeLights.group);
    const hdr = (samples: number) => {
      const t = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter });
      t.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
      return t;
    };
    this.rtMsaa = hdr(4);
    this.rtOne = hdr(0);
    const ldr = () => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
    this.ldrMove = ldr();
    this.ldrStill = ldr();
    this.ldrPrev = ldr();
    this.ldrNow = ldr();
    canvas.addEventListener("webglcontextlost", this.lost);
    this.raf = requestAnimationFrame(this.tick);
  }

  private lost = (e: Event) => {
    e.preventDefault();
    this.dead = true;
    this.ev.onLost?.();
  };

  /* ---------------------------------------------------------------- content */

  /**
   * Show a design. Resolves when its light has settled too. A later call wins over an earlier one.
   * In the same layout the change shows at once under the old bounce light, which is then measured
   * again; a new layout waits for its own light.
   */
  async setDesign(d: StudioDesign): Promise<void> {
    const id = ++this.serial;
    const { plan } = planDesign(d);
    const put = await this.surf.prepare(d);
    if (id !== this.serial || this.dead) return;
    const box = roomFor(plan);
    const colors = Surfaces.colors(d);
    const built = buildRoom(d, plan, box, colors);
    const lamps: Array<[number, number, number]> = [
      ...built.cans.map(([x, z]) => [x, box.h - 1.2, z] as [number, number, number]),
      ...plan.pendants.map((p) => [p.xIn, p.yIn - 3.6, p.zIn] as [number, number, number]),
    ];
    const mood = MOODS[d.light];
    const early = this.ready && this.design?.layout === d.layout && this.design.light === d.light;

    const show = () => {
      const newRoom = !this.design || this.design.layout !== d.layout || JSON.stringify(this.plan?.walls) !== JSON.stringify(plan.walls) || this.design.ceiling !== d.ceiling;
      if (this.ready && !this.q.calm) this.startFade();
      put();
      this.surf.outside.color.set(mood.view.color).multiplyScalar(mood.view.level);
      (this.surf.mats.bulb as THREE.MeshBasicMaterial).color.set(mood.lamp.color).multiplyScalar(mood.bulb);
      (this.surf.mats.strip as THREE.MeshBasicMaterial).color.set("#ffe0b6").multiplyScalar(2.2 * (0.5 + mood.strip));
      this.lights.setRoom(box, lamps);
      this.lights.setMood(mood);
      this.swap(built, plan, d, mood.strip);
      this.design = d;
      this.plan = plan;
      this.box = box;
      const slots = new Map<string, string | undefined>();
      plan.cabinets.forEach((c) => slots.set(c.id, c.slot));
      plan.fixtures.forEach((f, i) => slots.set(`fx${i}`, f.slot));
      this.boxes = planBoxes(plan).map((b) => ({ ...b, slot: slots.get(b.id) }));
      this.spot = cameraFor(plan, this.view);
      if (newRoom) this.aim(!this.ready || this.q.calm);
      this.touch();
    };

    if (early) show();
    this.baking++;
    let grid: LightProbeGridWebGL | null = null;
    try {
      this.bakeLights.setRoom(box, lamps);
      this.bakeLights.setMood(mood);
      grid = await this.bake(built, box, id);
    } finally {
      this.baking--;
      built.proxy.dispose();
    }
    if (!grid || id !== this.serial || this.dead) {
      grid?.dispose();
      if (!early) disposeBuilt(built);
      return;
    }
    if (early) {
      if (!this.q.calm) this.startFade();
    } else show();
    if (this.grid) {
      this.scene.remove(this.grid);
      this.grid.dispose();
    }
    this.grid = grid;
    this.scene.add(grid);
    this.capture();
    this.meter();
    this.updateCamera();
    this.touch();
    if (!this.ready) {
      this.ready = true;
      this.renderMoving(performance.now());
      this.ev.onReady?.();
    }
  }
  private baking = 0;

  private swap(built: BuiltRoom, plan: PlannedRoom, d: StudioDesign, strip: number): void {
    for (const c of [...this.content.children]) {
      this.content.remove(c);
      (c as THREE.Mesh).geometry.dispose();
    }
    this.sides.clear();
    const noShadow = new Set<Mat>(["bulb", "strip", "gap", "floor", "mirror"]);
    for (const [m, geo] of built.parts) {
      const mesh = new THREE.Mesh(geo, this.surf.mats[m]);
      mesh.name = m;
      mesh.castShadow = !noShadow.has(m);
      mesh.receiveShadow = true;
      this.content.add(mesh);
    }
    this.surf.wall.shadowSide = THREE.DoubleSide;
    this.surf.mats.ceiling.shadowSide = THREE.DoubleSide;
    for (const p of built.shell) {
      const mat = p.mat === "wall" ? this.surf.wall : p.mat === "white" ? this.surf.mats.white : p.mat === "frame" ? this.surf.frame : this.surf.outside;
      const mesh = new THREE.Mesh(p.geo, mat);
      mesh.name = `${p.mat}-${p.side}`;
      mesh.castShadow = p.mat === "wall" || p.mat === "frame";
      mesh.receiveShadow = p.mat !== "outside";
      this.content.add(mesh);
      this.sides.set(p.side, [...(this.sides.get(p.side) ?? []), mesh]);
    }
    const wash = washGeometry(plan, Surfaces.colors(d), strip);
    if (wash) {
      const m = new THREE.Mesh(wash, this.surf.wash);
      m.name = "wash";
      this.content.add(m);
    }
  }

  /** Bounce light: a grid of small light meters, each looking around a plain copy of the room. */
  private async bake(built: BuiltRoom, box: RoomBox, id: number): Promise<LightProbeGridWebGL | null> {
    const W = (box.x1 - box.x0) * IN, H = box.h * IN, D = (box.z1 - box.z0) * IN;
    const step = this.q.phone ? 0.72 : 0.58;
    const n = (v: number) => Math.max(3, Math.round(v / step));
    const grid = new LightProbeGridWebGL(W, H, D, n(W), n(H), n(D));
    grid.position.set(((box.x0 + box.x1) / 2) * IN, H / 2, ((box.z0 + box.z1) / 2) * IN);
    const mesh = new THREE.Mesh(built.proxy, this.proxyMat);
    mesh.castShadow = mesh.receiveShadow = true;
    this.bakeScene.add(mesh, grid);
    grid.updateMatrixWorld();
    const total = grid.resolution.x * grid.resolution.y * grid.resolution.z;
    const bounces = this.q.phone ? 2 : 3;
    this.bakeLights.rest();
    try {
      for (let pass = 0; pass < bounces; pass++) {
        let at = 0;
        let count = this.ready ? 12 : 32;
        while (at < total) {
          if (id !== this.serial || this.dead) return null;
          const c = Math.min(count, total - at);
          const t0 = performance.now();
          grid.bake(this.r, this.bakeScene, { cubemapSize: 16, near: 0.03, far: 30, start: at, count: c, pass });
          at += c;
          const ms = performance.now() - t0;
          count = clamp(Math.round((count * 7) / Math.max(1, ms)), 4, 96);
          await nextFrame();
        }
      }
    } finally {
      this.bakeScene.remove(mesh, grid);
    }
    // The bounces past the last one measured, as a small lift.
    grid.intensity = this.q.phone ? 1.1 : 1;
    return grid;
  }

  /** What shiny things reflect: this room, seen from the middle of it. */
  private capture(): void {
    if (!this.box) return;
    const cube = new THREE.WebGLCubeRenderTarget(this.q.phone ? 128 : 256, { type: THREE.HalfFloatType });
    const cc = new THREE.CubeCamera(0.05, 40, cube);
    const isl = this.plan?.island;
    cc.position.set(((this.box.x0 + this.box.x1) / 2) * IN, 1.35, (isl ? isl.z0 - 20 : (this.box.z0 + this.box.z1) / 2) * IN);
    for (const list of this.sides.values()) for (const m of list) m.visible = true;
    this.lights.rest();
    this.scene.environment = null;
    this.surf.setRoomBox(new THREE.Vector3(this.box.x0, 0, this.box.z0).multiplyScalar(IN), new THREE.Vector3(this.box.x1, this.box.h, this.box.z1).multiplyScalar(IN), cc.position);
    // Trees outside would tint every white door green in the reflections.
    const view = this.surf.outside.map;
    this.surf.outside.map = null;
    this.surf.outside.needsUpdate = true;
    this.r.autoClear = true;
    cc.update(this.r, this.scene);
    this.r.autoClear = false;
    this.surf.outside.map = view;
    this.surf.outside.needsUpdate = true;
    const next = this.pmrem.fromCubemap(cube.texture);
    cube.dispose();
    this.env?.dispose();
    this.env = next;
    this.scene.environment = next.texture;
  }

  /** Set the exposure from the home view, as a camera does, but only half way: black stays black. */
  private meter(): void {
    const keep = { ...this.pose };
    const spot = this.spot;
    if (!spot || !this.plan) return;
    const s = (this.spot = cameraFor(this.plan, "room"));
    const css = this.css;
    this.css = { w: 48, h: 27 };
    this.pose = { yaw: s.yaw, pitch: s.pitch, zoom: 1, tx: s.target[0] * IN, ty: s.target[1] * IN, tz: s.target[2] * IN };
    this.updateCamera();
    const t = new THREE.WebGLRenderTarget(48, 27, { type: THREE.FloatType });
    this.r.setRenderTarget(t);
    this.r.clear();
    this.r.render(this.scene, this.cam);
    const px = new Float32Array(48 * 27 * 4);
    try {
      this.r.readRenderTargetPixels(t, 0, 0, 48, 27, px);
      let sum = 0;
      for (let i = 0; i < px.length; i += 4) sum += Math.log(0.02 + Math.min(1.2, px[i] * 0.3 + px[i + 1] * 0.6 + px[i + 2] * 0.1));
      const avg = Math.exp(sum / (px.length / 4));
      this.metered = Number.isFinite(avg) ? clamp(Math.pow(0.42 / avg, 0.55), 0.95, 1.4) : 1;
    } catch {
      this.metered = 1;
    }
    t.dispose();
    this.spot = spot;
    this.css = css;
    this.pose = keep;
  }
  private metered = 1;

  /* ---------------------------------------------------------------- camera */

  setView(v: StudioView): void {
    this.view = v;
    if (!this.plan) return;
    this.spot = cameraFor(this.plan, v);
    this.aim(this.q.calm);
  }

  private aim(now: boolean): void {
    const s = this.spot;
    if (!s) return;
    this.goal = { yaw: s.yaw, pitch: s.pitch, zoom: 1, tx: s.target[0] * IN, ty: s.target[1] * IN, tz: s.target[2] * IN };
    if (now) this.pose = { ...this.goal };
    this.touch();
  }

  orbit(dx: number, dy: number): void {
    const s = this.spot;
    if (!s) return;
    this.goal.yaw = clamp(this.goal.yaw - dx * 0.0042, s.yawRange[0], s.yawRange[1]);
    this.goal.pitch = clamp(this.goal.pitch + dy * 0.0034, -0.12, 0.62);
    if (this.q.calm) this.pose = { ...this.goal };
    this.touch();
  }
  zoom(f: number): void {
    this.goal.zoom = clamp(this.goal.zoom * f, 0.82, 3.2);
    if (this.q.calm) this.pose = { ...this.goal };
    this.touch();
  }
  resetCamera(): void {
    this.aim(this.q.calm);
  }

  private updateCamera(): void {
    const s = this.spot, b = this.box;
    if (!s || !b) return;
    const p = this.pose;
    const aspect = this.css.w / this.css.h;
    const dir = new THREE.Vector3(Math.sin(p.yaw) * Math.cos(p.pitch), Math.sin(p.pitch), Math.cos(p.yaw) * Math.cos(p.pitch));
    const target = new THREE.Vector3(p.tx, p.ty, p.tz);
    // Stand inside the room, and choose the lens to suit, the way an interior is photographed.
    const lens = 46 * (Math.PI / 180);
    const want = Math.max((s.fitH * IN) / 2 / Math.tan(lens / 2), (s.fitW * IN) / 2 / (Math.tan(lens / 2) * aspect));
    const m = 7 * IN;
    let room = 99;
    const lim = (o: number, d: number, lo: number, hi: number) => {
      if (d > 1e-4) room = Math.min(room, (hi - m - o) / d);
      if (d < -1e-4) room = Math.min(room, (lo + m - o) / d);
    };
    lim(target.x, dir.x, b.x0 * IN, b.x1 * IN);
    lim(target.y, dir.y, 0.3, b.h * IN);
    lim(target.z, dir.z, b.z0 * IN, b.z1 * IN);
    const dist = Math.max(0.7, Math.min(want, room) / Math.pow(Math.max(1, p.zoom), 0.45));
    const fitV = 2 * Math.atan(Math.max((s.fitH * IN) / 2 / dist, (s.fitW * IN) / 2 / dist / aspect) / Math.pow(p.zoom, p.zoom > 1 ? 0.55 : 1) / Math.pow(Math.max(1, p.zoom), 0.45));
    this.cam.fov = clamp((fitV * 180) / Math.PI, 16, aspect < 1 ? 74 : 60);
    this.cam.aspect = aspect;
    this.cam.position.copy(target).addScaledVector(dir, dist);
    // Up to a small tilt, keep the camera level and slide the picture instead, as an architectural
    // photographer does with a shift lens. Cabinet edges stay upright.
    const level = clamp(p.pitch, -0.12, 0.13);
    const flat = Math.cos(p.pitch) * dist;
    const drop = Math.tan(level) * flat;
    this.cam.lookAt(target.x, target.y + drop, target.z);
    this.shift = -drop / flat / Math.cos(Math.atan2(this.cam.position.y - target.y - drop, flat)) / Math.tan((this.cam.fov * Math.PI) / 360);
    this.project(0, 0, 1, 1);
    this.cam.updateMatrixWorld();
    const c = this.cam.position;
    const out: Record<Side, boolean> = { left: c.x < b.x0 * IN, right: c.x > b.x1 * IN, front: c.z > b.z1 * IN, back: false };
    for (const [side, list] of this.sides) for (const o of list) o.visible = !out[side];
  }

  private shift = 0;
  /** Projection with the vertical shift, plus an offset in pixels for smoothing edges. */
  private project(ox: number, oy: number, w: number, h: number): void {
    this.cam.clearViewOffset();
    this.cam.updateProjectionMatrix();
    const e = this.cam.projectionMatrix.elements;
    e[8] += (2 * ox) / w;
    e[9] += this.shift + (2 * oy) / h;
    this.cam.projectionMatrixInverse.copy(this.cam.projectionMatrix).invert();
  }

  resize(w: number, h: number): void {
    if (w < 2 || h < 2) return;
    this.css = { w, h };
    this.updateCamera();
    this.touch();
  }

  /** Pause when the picture is scrolled away. */
  setVisible(v: boolean): void {
    this.visible = v;
    if (v) this.touch();
  }

  /* ---------------------------------------------------------------- picking */

  pick(x: number, y: number): string | null {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2((x / this.css.w) * 2 - 1, 1 - (y / this.css.h) * 2), this.cam);
    let best: { d: number; slot: string | null } = { d: Infinity, slot: null };
    const hit = new THREE.Vector3();
    for (const b of this.boxes) {
      const bb = new THREE.Box3(new THREE.Vector3(b.x0 * IN, b.y0 * IN, b.z0 * IN), new THREE.Vector3(b.x1 * IN, b.y1 * IN, b.z1 * IN));
      if (!ray.ray.intersectBox(bb, hit)) continue;
      const d = hit.distanceTo(this.cam.position);
      if (d < best.d) best = { d, slot: b.slot ?? null };
    }
    return best.slot;
  }
  select(slot: string | null): void {
    this.selected = slot;
    this.outline();
  }

  private outline(): void {
    if (!this.ev.onOutline) return;
    const bs = this.selected ? this.boxes.filter((b) => b.slot === this.selected) : [];
    // Outline the piece itself: the lowest box of the slot, not the wall cabinet above it.
    const low = bs.sort((a, b) => a.y0 - b.y0)[0];
    if (!low) return this.ev.onOutline(null);
    const pts: Array<[number, number]> = [];
    for (const x of [low.x0, low.x1]) for (const y of [low.y0, low.y1]) for (const z of [low.z0, low.z1]) {
      const v = new THREE.Vector3(x * IN, y * IN, z * IN).project(this.cam);
      if (v.z > 1) return this.ev.onOutline(null);
      pts.push([((v.x + 1) / 2) * this.css.w, ((1 - v.y) / 2) * this.css.h]);
    }
    const hull = convexHull(pts);
    this.ev.onOutline({ points: hull, x: (Math.min(...hull.map((p) => p[0])) + Math.max(...hull.map((p) => p[0]))) / 2, y: Math.min(...hull.map((p) => p[1])) });
  }

  /* ---------------------------------------------------------------- frames */

  private touch(): void {
    this.dirty = true;
    this.still = 0;
  }

  private startFade(): void {
    this.fit(this.ldrPrev, this.ldrNow.width, this.ldrNow.height);
    this.passes.mixTo(this.ldrNow, this.ldrNow, 0, this.ldrPrev);
    this.fade = 0;
    this.fadeFrom = performance.now();
  }

  private fit(t: THREE.WebGLRenderTarget, w: number, h: number): void {
    if (t.width !== w || t.height !== h) t.setSize(w, h);
  }

  private get stillScale(): number {
    return Math.min(this.q.dpr, this.q.phone ? 2 : 2);
  }
  private get stillPasses(): number {
    return this.q.stillPasses ?? (this.q.phone ? 28 : 56);
  }

  private tick = (now: number) => {
    if (this.dead) return;
    this.raf = requestAnimationFrame(this.tick);
    if (!this.ready || this.shooting || !this.visible) return;
    let moving = this.dirty;
    const p = this.pose, g = this.goal;
    const dt = Math.min(0.05, (now - this.lastFrame) / 1000 || 0.016);
    const k = 1 - Math.exp(-dt * 11);
    let far = 0;
    for (const key of ["yaw", "pitch", "zoom", "tx", "ty", "tz"] as const) {
      const d = g[key] - p[key];
      far = Math.max(far, Math.abs(d));
      p[key] += Math.abs(d) < 0.0004 ? d : d * k;
    }
    if (far > 0) moving = true;
    if (this.fade < 1) {
      this.fade = Math.min(1, (now - this.fadeFrom) / 420);
      if (!moving && this.still > 0) this.present(now);
      else moving = true;
    }
    if (moving) {
      this.adapt(now);
      this.renderMoving(now);
      this.dirty = false;
      this.still = 0;
      this.quietSince = now;
    } else if (now - this.quietSince > 140 && !this.baking && this.still < this.stillPasses) {
      this.renderStill(Math.round(this.css.w * this.stillScale), Math.round(this.css.h * this.stillScale));
      this.present(now);
    }
    this.lastFrame = now;
  };

  /** Lower or raise the moving resolution to hold a smooth frame rate. */
  private adapt(now: number): void {
    const ms = now - this.lastFrame;
    if (ms > 0 && ms < 200) this.frameMs.push(ms);
    if (this.frameMs.length < 24) return;
    const avg = this.frameMs.reduce((a, b) => a + b, 0) / this.frameMs.length;
    this.frameMs = [];
    const top = Math.min(this.q.dpr, 1.5);
    if (avg > 24) this.scale = Math.max(0.6, this.scale * 0.85);
    else if (avg < 17.5) this.scale = Math.min(top, this.scale * 1.05);
  }

  private renderMoving(now: number): void {
    const w = Math.max(2, Math.round(this.css.w * this.scale)), h = Math.max(2, Math.round(this.css.h * this.scale));
    this.updateCamera();
    if (this.placed !== -1) {
      this.lights.rest();
      this.placed = -1;
    }
    this.fit(this.rtMsaa, w, h);
    this.fit(this.ldrMove, w, h);
    this.r.setRenderTarget(this.rtMsaa);
    this.r.clear();
    this.r.render(this.scene, this.cam);
    this.passes.toneTo(this.rtMsaa, this.ldrMove, this.cam, this.lights.mood.exposure * this.metered, 0, 1);
    this.still = 0;
    this.present(now);
    this.outline();
  }
  private placed = -2;

  private renderStill(w: number, h: number): void {
    const n = this.still;
    this.updateCamera();
    this.lights.place(n);
    this.placed = n;
    this.fit(this.rtOne, w, h);
    this.fit(this.ldrStill, w, h);
    this.project(jitter(n, 2) - 0.5, jitter(n, 3) - 0.5, w, h);
    this.r.setRenderTarget(this.rtOne);
    this.r.clear();
    this.r.render(this.scene, this.cam);
    this.passes.toneTo(this.rtOne, this.ldrStill, this.cam, this.lights.mood.exposure * this.metered, n + 1, 1 / (n + 1));
    this.project(0, 0, 1, 1);
    this.still = n + 1;
  }

  /** Compose what is on screen: moving picture, blending into the still one, and any cross-fade. */
  private present(now: number, w = Math.round(this.css.w * this.stillScale), h = Math.round(this.css.h * this.stillScale)): void {
    if (this.canvas.width !== w || this.canvas.height !== h) this.r.setSize(w, h, false);
    this.fit(this.ldrNow, w, h);
    const s = this.still ? ease(Math.min(1, this.still / Math.min(12, this.stillPasses))) : 0;
    const f = ease(this.fade);
    if (this.still) this.passes.mixTo(this.ldrMove, this.ldrStill, s, this.ldrNow);
    else this.passes.mixTo(this.ldrMove, this.ldrMove, 0, this.ldrNow);
    if (f < 1) this.passes.mixTo(this.ldrPrev, this.ldrNow, f, null, now % 10);
    else this.passes.mixTo(this.ldrNow, this.ldrNow, 0, null, 0);
  }

  /** True once the picture has finished sharpening. */
  get settled(): boolean {
    return this.ready && !this.dirty && this.still >= this.stillPasses && this.fade >= 1;
  }

  /* ---------------------------------------------------------------- output */

  /** Take the picture: this camera, large, with every pass it needs. */
  async photograph(o: { width: number; height: number; passes: number; onProgress?: (f: number) => void; signal?: AbortSignal }): Promise<Blob | null> {
    if (!this.ready || this.dead) return null;
    this.shooting = true;
    const css = this.css;
    try {
      this.css = { w: o.width, h: o.height };
      this.still = 0;
      this.fade = 1;
      for (let i = 0; i < o.passes; i++) {
        if (o.signal?.aborted || this.dead) return null;
        this.renderStill(o.width, o.height);
        o.onProgress?.((i + 1) / o.passes);
        await nextFrame();
      }
      this.r.setSize(o.width, o.height, false);
      this.passes.mixTo(this.ldrStill, this.ldrStill, 0, null, 0);
      return await new Promise((done) => this.canvas.toBlob(done, "image/jpeg", 0.93));
    } finally {
      this.css = css;
      this.shooting = false;
      this.updateCamera();
      this.touch();
    }
  }

  /** The cabinets, counters and appliances as a .glb file, without the room around them. */
  async exportGlb(): Promise<Blob> {
    const { GLTFExporter } = await import("three/examples/jsm/exporters/GLTFExporter.js");
    const out = new THREE.Group();
    out.name = `${SITE_CONFIG.BRAND_NAME.replace(/[^A-Za-z0-9]+/g, "_")}_${this.design?.layout ?? "kitchen"}`;
    const skip = new Set(["wash", "ceiling", "bulb", "strip", "lamp"]);
    for (const c of this.content.children) {
      const m = c as THREE.Mesh;
      if (skip.has(m.name) || /-(left|right|front|back)$/.test(m.name)) continue;
      const copy = new THREE.Mesh(m.geometry, m.material);
      copy.name = m.name;
      out.add(copy);
    }
    const data = (await new GLTFExporter().parseAsync(out, { binary: true, maxTextureSize: 1024 })) as ArrayBuffer;
    return new Blob([data], { type: "model/gltf-binary" });
  }

  get stats() {
    let triangles = 0;
    for (const c of this.content.children) triangles += ((c as THREE.Mesh).geometry.index?.count ?? 0) / 3;
    return { triangles, meshes: this.content.children.length, scale: this.scale, metered: this.metered, still: this.still, fov: this.cam.fov, programs: this.r.info.programs?.length ?? 0 };
  }

  dispose(): void {
    this.dead = true;
    this.serial++;
    cancelAnimationFrame(this.raf);
    this.canvas.removeEventListener("webglcontextlost", this.lost);
    for (const c of this.content.children) (c as THREE.Mesh).geometry.dispose();
    this.grid?.dispose();
    this.env?.dispose();
    this.pmrem.dispose();
    this.surf.dispose();
    this.passes.dispose();
    this.lights.dispose();
    this.bakeLights.dispose();
    this.proxyMat.dispose();
    for (const t of [this.rtMsaa, this.rtOne, this.ldrMove, this.ldrStill, this.ldrPrev, this.ldrNow]) {
      t.depthTexture?.dispose();
      t.dispose();
    }
    this.r.dispose();
  }
}

/* ------------------------------------------------------------------ helpers */

const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

function jitter(i: number, b: number): number {
  let f = 1, r = 0;
  for (let n = i + 1; n > 0; n = Math.floor(n / b)) {
    f /= b;
    r += f * (n % b);
  }
  return r;
}

function disposeBuilt(b: BuiltRoom): void {
  for (const g of b.parts.values()) g.dispose();
  for (const s of b.shell) s.geo.dispose();
  b.proxy.dispose();
}

function convexHull(pts: Array<[number, number]>): Array<[number, number]> {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: Array<[number, number]>) => {
    const h: Array<[number, number]> = [];
    for (const q of list) {
      while (h.length > 1 && cross(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop();
      h.push(q);
    }
    h.pop();
    return h;
  };
  return [...half(p), ...half([...p].reverse())];
}

/** Under-cabinet light on the stone: the falloff of a thin bright strip 10" off the wall. */
function washGeometry(plan: PlannedRoom, c: { splash: [number, number, number]; counter: [number, number, number] }, power: number): THREE.BufferGeometry | null {
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const warm = new THREE.Color("#ffd3a0");
  const ROWS = 14, COLS = 24, SP = 13;
  for (const s of plan.lightStrips) {
    const r = (s.rotYDeg * Math.PI) / 180;
    const co = Math.round(Math.cos(r)), si = Math.round(Math.sin(r));
    const L = s.widthIn / 2;
    const sheet = (at: (v: number) => [number, number], e: (v: number) => number, base: [number, number, number]) => {
      const b0 = pos.length / 3;
      for (let i = 0; i <= ROWS; i++) {
        const [y, z] = at(i / ROWS);
        for (let j = 0; j <= COLS; j++) {
          const x = -L - SP + (2 * (L + SP) * j) / COLS;
          pos.push((s.xIn + x * co + z * si) * IN, y * IN, (s.zIn - x * si + z * co) * IN);
          const q = clamp((L + SP - Math.abs(x)) / (2 * SP), 0, 1);
          const edge = q * q * (3 - 2 * q);
          const k = e(i / ROWS) * power * edge;
          col.push(base[0] * warm.r * k, base[1] * warm.g * k, base[2] * warm.b * k);
        }
      }
      for (let i = 0; i < ROWS; i++) for (let j = 0; j < COLS; j++) {
        const a = b0 + i * (COLS + 1) + j, b = a + 1, d = a + COLS + 1, f = d + 1;
        idx.push(a, d, b, b, d, f, a, b, d, b, f, d);
      }
    };
    const Z = 9.9;
    sheet((v) => [54 - v * 18, 0.5], (v) => { const y = 1 + v * 18; return (260 * Z * y) / Math.pow(y * y + Z * Z, 2); }, c.splash);
    sheet((v) => [36.03, 0.5 + v * 24], (v) => { const dz = 0.5 + v * 24 - Z; return (150 * 18 * 18) / Math.pow(18 * 18 + dz * dz, 2); }, c.counter);
  }
  if (!pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}
