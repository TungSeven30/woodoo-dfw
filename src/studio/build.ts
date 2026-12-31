import * as THREE from "three";
import { COLLECTIONS, SITE_CONFIG } from "@/config/site";
import type { CabinetPlacement } from "@/config/layouts";
import { cabinetHeightIn, planBoxes, type PlannedRoom } from "@/engine/kitchen-planner";
import type { StudioDesign } from "./design";
import { boards, fixture, pendant } from "./appliances";
import { box, Bucket, hash, quad, WORLD, type V3 } from "./mesh";
import { IN, Kit, type Mat } from "./kit";
import { COUNTER_TOP_IN as TOP, type Opening, type RoomBox } from "./room";

/** Turns a planned kitchen into meshes. Inches in, meters out. No materials, no lights. */

const D = SITE_CONFIG.PLACEHOLDER_DIMS;
const MM = 1 / 25.4;
const REVEAL = D.confirmedRevealMm * MM;
const TOE = D.toeKickHeightIn;
const DOOR_T = 0.75;
const GAP = 0.06;

interface DoorStyle {
  stile: number;
  recess: number;
  bevel: number;
}

type PullSpot = { at: "x" | "y"; x: number; y: number } | null;

/** One door or drawer front, built at its true size so stiles never stretch. */
function front(k: Kit, m: Mat, st: DoorStyle, x0: number, x1: number, y0: number, y1: number, z: number, seed: string, drawer: boolean, pull: PullSpot): void {
  const r = REVEAL / 2;
  x0 += r; x1 -= r; y0 += r; y1 -= r;
  const zf = z + DOOR_T;
  const bv = st.bevel;
  const u: [number, number] = [hash(seed) * 0.6, hash(`${seed}v`) * 0.6];
  if (st.stile <= 0) {
    k.box(m, x0, y0, z, x1, y1, zf, bv, { uv: u });
  } else {
    const s = st.stile;
    const rail = drawer ? Math.min(s, (y1 - y0) * 0.27) : s;
    const c = 0.35;
    k.box(m, x0, y0, z, x0 + s, y1, zf, [bv, c, bv, bv, 0, bv], { uv: u });
    k.box(m, x1 - s, y0, z, x1, y1, zf, [c, bv, bv, bv, 0, bv], { uv: [u[0] + 0.21, u[1]] });
    k.box(m, x0 + s, y0, z, x1 - s, y0 + rail, zf, [0.1, 0.1, bv, c, 0, bv], { grain: "x", uv: [u[1], u[0]] });
    k.box(m, x0 + s, y1 - rail, z, x1 - s, y1, zf, [0.1, 0.1, c, bv, 0, bv], { grain: "x", uv: [u[1] + 0.3, u[0]] });
    k.box(m, x0 + s, y0 + rail, z + 0.1, x1 - s, y1 - rail, zf - st.recess, 0, { grain: drawer ? "x" : "y", uv: [u[0] + 0.1, u[1] + 0.13], skip: "-z+x-x+y-y" });
  }
  if (pull) pullAt(k, pull, zf, drawer ? Math.min(9, (x1 - x0) * 0.42) : 6.6);
}

function pullAt(k: Kit, p: NonNullable<PullSpot>, z: number, len: number): void {
  const r = 0.2;
  const out = 1.25;
  const L = len / 2;
  if (p.at === "x") {
    k.rodX("pull", r, p.x - L, p.x + L, p.y, z + out, 14);
    for (const s of [-1, 1]) k.rodZ("pull", r * 0.9, p.x + s * (L - 0.7), p.y, z, z + out, 10);
  } else {
    k.rodY("pull", r, p.x, p.y - L, p.y + L, z + out, 14);
    for (const s of [-1, 1]) k.rodZ("pull", r * 0.9, p.x, p.y + s * (L - 0.7), z, z + out, 10);
  }
}

function doors(k: Kit, m: Mat, st: DoorStyle, w: number, y0: number, y1: number, z: number, n: 1 | 2, seed: string, pullEnd: "top" | "bottom" | "middle" | null, slabW?: number): void {
  const x = (slabW ?? w) / 2;
  const L = Math.min(6.6, (y1 - y0) * 0.5);
  const in1 = Math.max(1.2, Math.min(1.7, st.stile / 2 || 1.5));
  const py = pullEnd === "top" ? y1 - 1.8 - L / 2 : pullEnd === "bottom" ? y0 + 1.8 + L / 2 : (y0 + y1) / 2;
  if (n === 2) {
    front(k, m, st, -x, 0, y0, y1, z, `${seed}a`, false, pullEnd && { at: "y", x: -in1, y: py });
    front(k, m, st, 0, x, y0, y1, z, `${seed}b`, false, pullEnd && { at: "y", x: in1, y: py });
  } else front(k, m, st, -x, x, y0, y1, z, seed, false, pullEnd && { at: "y", x: x - in1 - 0.1, y: py });
}

export function zoneOf(c: CabinetPlacement): "base" | "upper" | "island" {
  if (c.run === "IS") return "island";
  if (c.type === "wall" && (c.depthIn ?? 12) <= D.wallDepthIn) return "upper";
  if (c.type === "filler" && (c.yIn ?? 0) > 0) return "upper";
  return "base";
}

function cabinet(k: Kit, d: StudioDesign, plan: PlannedRoom, c: CabinetPlacement, st: DoorStyle): void {
  const m: Mat = zoneOf(c);
  const w = c.widthIn;
  const x = w / 2;
  const dep = c.depthIn ?? (c.type === "wall" ? D.wallDepthIn : D.baseDepthIn);
  const zb = -dep / 2;
  const zf = dep / 2;
  const h = cabinetHeightIn(c, plan.ceiling);
  const y0 = c.yIn ?? 0;
  const y1 = y0 + h;
  const pulls = d.pull !== "none";
  const flat = st.stile <= 0;
  const u: [number, number] = [hash(c.id) * 0.6, hash(`${c.id}s`) * 0.6];
  k.at(c.xIn, c.zIn, c.rotYDeg);

  const carcass = (a: number, b: number) => {
    k.box(m, -x, a, zb, x, b, zf, 0.4, { uv: u, skip: "+z" });
    k.box("gap", -x + 0.05, a + 0.05, zf - 0.3, x - 0.05, b - 0.05, zf, 0, { skip: "-z+x-x+y-y" });
  };
  const toe = () => k.box(m, -x, 0, zb, x, TOE, zf - D.toeKickRecessIn, 0, { grain: "x", uv: u, skip: "-y+y" });
  /** Trim that closes the gap to the ceiling. */
  const crown = (top: number) => {
    if (plan.ceilingIn - top < 0.5 || plan.ceilingIn - top > 6) return;
    if (d.door === "traditional-shaker") {
      k.box(m, -x, top, zb, x, plan.ceilingIn - 1.5, zf + DOOR_T + 0.25, [0, 0, 0.5, 0.5, 0, 1], { grain: "x", uv: u });
      k.box(m, -x, plan.ceilingIn - 1.5, zb, x, plan.ceilingIn, zf + DOOR_T + 1.1, [0, 0, 2, 0.5, 0, 3], { grain: "x", uv: u });
    } else k.box(m, -x, top, zb, x, plan.ceilingIn, zf + DOOR_T - 0.1, [0, 0, 0.8, 0, 0, 0.8], { grain: "x", uv: u });
  };
  const z = zf + GAP;

  switch (c.type) {
    case "drawer_base": {
      carcass(TOE, h); toe();
      const top = 6.6;
      const rest = (h - TOE - top) / 2;
      const ys = [TOE, TOE + rest, TOE + rest * 2, h];
      for (let i = 0; i < 3; i++) {
        const cy = i === 2 ? (ys[2] + ys[3]) / 2 : flat ? ys[i + 1] - 2.1 : (ys[i] + ys[i + 1]) / 2 + rest * 0.18;
        front(k, m, st, -x, x, ys[i], ys[i + 1], z, flat ? c.id : `${c.id}${i}`, true, pulls ? { at: "x", x: 0, y: flat && i < 2 ? cy : cy } : null);
      }
      break;
    }
    case "base":
    case "sink_base":
    case "vanity": {
      carcass(TOE, c.type === "sink_base" ? h - 11.5 : h); toe();
      const split = c.type === "vanity" && flat ? h : h - 6.6;
      if (split < h) front(k, m, st, -x, x, split, h, z, `${c.id}t`, true, pulls && c.type === "base" ? { at: "x", x: 0, y: (split + h) / 2 } : null);
      doors(k, m, st, w, TOE, split, z, c.doors ?? 1, c.id, pulls ? "top" : null);
      break;
    }
    case "wall": {
      carcass(y0, y1);
      const ws = D.wallHeightsByCeilingIn[plan.ceiling];
      const mid = c.stackable && ws.stackedUpperIn > 0 ? y0 + ws.mainWallIn : y1;
      if (w < 7) k.box(m, -x, y0, z, x, y1, z + DOOR_T, 0.5, { uv: u });
      else {
        doors(k, m, st, w, y0, mid, z, c.doors ?? 1, c.id, pulls ? "bottom" : null);
        if (mid < y1) doors(k, m, st, w, mid, y1, z, c.doors ?? 1, `${c.id}u`, null);
      }
      crown(y1);
      break;
    }
    case "tall":
    case "linen_tower": {
      carcass(TOE, y1); toe();
      const split = Math.min(72, y1 - 12);
      const n = w >= 22 ? 2 : 1;
      doors(k, m, st, w, TOE, split, z, n, c.id, pulls ? "middle" : null);
      doors(k, m, st, w, split, y1, z, n, `${c.id}u`, pulls ? "bottom" : null);
      crown(y1);
      break;
    }
    case "filler":
      if (y0 > 0 && tallFillers(plan).has(c.slot ?? "")) break;
      if (tallFillers(plan).has(c.slot ?? "")) {
        const top = plan.ceilingIn - D.confirmedMoldingInches;
        k.box(m, -x, TOE, zf - 1, x, top, z + DOOR_T, 0.4, { uv: u });
        toe();
        crown(top);
        break;
      }
      k.box(m, -x, y0 > 0 ? y0 : TOE, y0 > 0 ? zb : zf - 1, x, y1, z + DOOR_T, 0.4, { uv: u });
      if (y0 > 0) crown(y1);
      else toe();
      break;
    case "end_panel": {
      const back = c.counterBackExtraIn && c.stone ? c.counterBackExtraIn : 0;
      if (c.stone) k.box("counter", -x, 0, zb - back, x, TOP - D.countertopThicknessIn, zf + DOOR_T + 1, [1.2, 1.2, 1, 0, 1.2, 1.2], { uv: [u[0], 0] });
      else k.box(m, -x, 0, zb, x, h, zf + DOOR_T + GAP, 1, { uv: u });
      break;
    }
    case "counter_span":
      break;
  }
  // Finished back for the seating side of an island.
  if (c.run === "IS" && (c.type === "drawer_base" || c.type === "base" || c.type === "sink_base" || c.type === "counter_span")) {
    k.at(c.xIn, c.zIn, c.rotYDeg + 180);
    const n = w >= 22 ? 2 : 1;
    if (c.type === "counter_span") k.box(m, -x, 0, zf - 0.75, x, h, zf, 0, { uv: u });
    doors(k, m, st, w, TOE - 0.5, h, zf - DOOR_T + 0.15, n, `${c.id}k`, null);
    k.box(m, -x, 0, zf - 1, x, TOE - 0.5, zf + 0.15, 0.5, { grain: "x", uv: u });
  }
}

/** Fillers that stand beside a tall cabinet run full height, with no scrap of counter on top. */
const tallCache = new WeakMap<PlannedRoom, Set<string>>();
function tallFillers(plan: PlannedRoom): Set<string> {
  let out = tallCache.get(plan);
  if (out) return out;
  out = new Set<string>();
  const near = (a: CabinetPlacement, b: CabinetPlacement) => Math.abs(Math.hypot(a.xIn - b.xIn, a.zIn - b.zIn) - (a.widthIn + b.widthIn) / 2) < 0.1;
  const floor = plan.cabinets.filter((c) => !(c.yIn ?? 0));
  for (const c of floor) {
    if (c.type !== "filler" || !c.slot) continue;
    const next = floor.filter((o) => o !== c && o.run === c.run && near(c, o));
    if (next.length === 1 && next[0].type === "tall") out.add(c.slot);
  }
  tallCache.set(plan, out);
  return out;
}

interface Along {
  c: CabinetPlacement;
  a0: number;
  a1: number;
}

/** Group cabinets by run, measured along the run from its own low end. */
function runs(plan: PlannedRoom): Array<{ rot: number; x: number; z: number; list: Along[] }> {
  const by = new Map<string, CabinetPlacement[]>();
  for (const c of plan.cabinets) if (c.hasCounter && c.run && !(c.type === "filler" && tallFillers(plan).has(c.slot ?? ""))) by.set(c.run, [...(by.get(c.run) ?? []), c]);
  return [...by.values()].map((cs) => {
    const f = cs[0];
    const r = (f.rotYDeg * Math.PI) / 180;
    const dx = Math.round(Math.cos(r)), dz = Math.round(-Math.sin(r));
    const list = cs
      .map((c) => {
        const a = (c.xIn - f.xIn) * dx + (c.zIn - f.zIn) * dz;
        return { c, a0: a - c.widthIn / 2, a1: a + c.widthIn / 2 };
      })
      .sort((p, q) => p.a0 - q.a0);
    return { rot: f.rotYDeg, x: f.xIn, z: f.zIn, list };
  });
}

function counters(k: Kit, plan: PlannedRoom): void {
  const y0 = D.baseHeightIn;
  const E = 1.6;
  for (const run of runs(plan)) {
    k.at(run.x, run.z, run.rot);
    // Join neighbours that share a depth into one slab.
    const slabs: Array<{ a0: number; a1: number; back: number; front: number; sinks: Array<[number, number]> }> = [];
    for (const s of run.list) {
      const dep = s.c.depthIn ?? D.baseDepthIn;
      const back = -dep / 2 - (s.c.counterBackExtraIn ?? 0);
      const frontZ = dep / 2 + DOOR_T + (s.c.counterOverhangIn ?? 1);
      const last = slabs[slabs.length - 1];
      const hole: Array<[number, number]> = [];
      if (s.c.type === "sink_base") {
        const f = plan.fixtures.find((q) => q.kind === "sink" && q.slot === s.c.slot);
        const hw = (f?.widthIn ?? 30) / 2;
        const m = (s.a0 + s.a1) / 2;
        hole.push([m - hw, m + hw]);
      }
      if (last && Math.abs(last.a1 - s.a0) < 0.02 && last.back === back && last.front === frontZ) {
        last.a1 = s.a1;
        last.sinks.push(...hole);
      } else slabs.push({ a0: s.a0, a1: s.a1, back, front: frontZ, sinks: hole });
    }
    slabs.forEach((s, i) => {
      const jl = i > 0 && Math.abs(slabs[i - 1].a1 - s.a0) < 0.02 ? 0 : E;
      const jr = i < slabs.length - 1 && Math.abs(slabs[i + 1].a0 - s.a1) < 0.02 ? 0 : E;
      const o = { grain: "x" as const };
      const dep = 24; // the bowl is placed from the back of the box
      let a = s.a0;
      for (const [h0, h1] of s.sinks) {
        const z0 = -dep / 2 + 4.6, z1 = -dep / 2 + 20.4;
        k.box("counter", a, y0, s.back, h0, TOP, s.front, [a === s.a0 ? jl : 0, 0, E, E, E, E], o);
        k.box("counter", h0, y0, s.back, h1, TOP, z0, [0, 0, E, E, E, 0.6], o);
        k.box("counter", h0, y0, z1, h1, TOP, s.front, [0, 0, E, E, 0.6, E], o);
        a = h1;
      }
      k.box("counter", a, y0, s.back, s.a1, TOP, s.front, [a === s.a0 ? jl : 0, jr, E, E, E, E], o);
    });
  }
}

/** Stone or tile from the counter to the wall cabinets, and on up behind the hood. */
function splash(k: Kit, plan: PlannedRoom): void {
  for (const s of plan.backsplash) {
    k.at(s.xIn, s.zIn, s.rotYDeg);
    k.box("splash", -s.widthIn / 2, s.y0, 0, s.widthIn / 2, s.y1, 0.45, 0.3, { uv: [0.35, 0.2] });
  }
  for (const h of plan.fixtures) {
    if (h.kind !== "hood") continue;
    const w = h.widthIn ?? 30;
    const strip = plan.backsplash.find((s) => s.rotYDeg === (h.rotYDeg ?? 0));
    if (!strip) continue;
    // Same frame as the strip, so veins and tile joints carry on without a break.
    k.at(strip.xIn, strip.zIn, strip.rotYDeg);
    const r = ((h.rotYDeg ?? 0) * Math.PI) / 180;
    const a = (h.xIn - strip.xIn) * Math.round(Math.cos(r)) + (h.zIn - strip.zIn) * Math.round(-Math.sin(r));
    k.box("splash", a - w / 2, 54, 0, a + w / 2, plan.ceilingIn, 0.45, 0, { uv: [0.35, 0.2], skip: "-y" });
  }
}

/** A refrigerator behind cabinet doors. */
function panelFridge(k: Kit, plan: PlannedRoom, st: DoorStyle, pulls: boolean): void {
  for (const f of plan.fixtures) {
    if (f.kind === "fridge") {
      const w = f.widthIn ?? 36;
      k.at(f.xIn, f.zIn, f.rotYDeg ?? 0);
      k.box("base", -w / 2, TOE, 0.5, w / 2, 71.9, 24, 0.4, { skip: "+z" });
      k.box("gap", -w / 2, TOE, 23.8, w / 2, 71.9, 24, 0, { skip: "-z" });
      k.box("base", -w / 2, 0, 1, w / 2, TOE, 24 - D.toeKickRecessIn, 0, { grain: "x" });
      doors(k, "base", st, w, 30, 72, 24 + GAP, 2, "pf", pulls ? "middle" : null);
      front(k, "base", st, -w / 2, w / 2, TOE, 30, 24 + GAP, "pfd", true, pulls ? { at: "x", x: 0, y: 26.4 } : null);
    } else if (f.kind === "dishwasher") {
      const w = (f.widthIn ?? 24) + 0.3;
      k.at(f.xIn, f.zIn, f.rotYDeg ?? 0);
      const m: Mat = f.slot?.startsWith("IS") ? "island" : "base";
      front(k, m, st, -w / 2, w / 2, TOE, 34.5, 24 + GAP, "pdw", false, pulls ? { at: "x", x: 0, y: 31.6 } : null);
      k.box(m, -w / 2, 0, 1, w / 2, TOE, 24 - D.toeKickRecessIn, 0, { grain: "x" });
    }
  }
}

/* ------------------------------------------------------------------ room shell */

export type Side = "left" | "right" | "front" | "back";

export interface ShellPart {
  side: Side;
  mat: "wall" | "white" | "outside" | "frame";
  geo: THREE.BufferGeometry;
}

/** Where each wall starts, which way it runs and which way is outdoors. Meters. */
function wallAxes(r: RoomBox, side: Side): { o: V3; a: V3; out: V3; len: number } {
  switch (side) {
    case "left": return { o: [r.x0 * IN, 0, r.z0 * IN], a: [0, 0, 1], out: [-1, 0, 0], len: r.z1 - r.z0 };
    case "right": return { o: [r.x1 * IN, 0, r.z0 * IN], a: [0, 0, 1], out: [1, 0, 0], len: r.z1 - r.z0 };
    case "front": return { o: [r.x0 * IN, 0, r.z1 * IN], a: [1, 0, 0], out: [0, 0, 1], len: r.x1 - r.x0 };
    default: return { o: [r.x0 * IN, 0, r.z0 * IN], a: [1, 0, 0], out: [0, 0, -1], len: r.x1 - r.x0 };
  }
}

const REVEAL_DEPTH = 5.5;

export function buildShell(r: RoomBox): ShellPart[] {
  const parts: ShellPart[] = [];
  for (const side of ["left", "right", "front", "back"] as const) {
    const { o, a, out, len } = wallAxes(r, side);
    const P = (s: number, y: number, d: number): V3 => [o[0] + (a[0] * s + out[0] * d) * IN, y * IN, o[2] + (a[2] * s + out[2] * d) * IN];
    const wall = new Bucket();
    const white = new Bucket();
    const frame = new Bucket();
    const outside = new Bucket();
    /** A panel that faces into the room whatever wall it is on. */
    const face = (b: Bucket, p: V3[], n: V3, uv?: [number, number][]) => {
      const e1 = p[1].map((v, i) => v - p[0][i]);
      const e2 = p[3].map((v, i) => v - p[0][i]);
      const c = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const ok = c[0] * n[0] + c[1] * n[1] + c[2] * n[2] >= 0;
      quad(b, WORLD, (ok ? p : [p[1], p[0], p[3], p[2]]) as [V3, V3, V3, V3], uv && !ok ? [uv[1], uv[0], uv[3], uv[2]] : uv);
    };
    const inn: V3 = [-out[0], 0, -out[2]];
    const rect = (b: Bucket, s0: number, s1: number, y0: number, y1: number, dd = 0) => {
      if (s1 - s0 > 0.01 && y1 - y0 > 0.01) face(b, [P(s0, y0, dd), P(s1, y0, dd), P(s1, y1, dd), P(s0, y1, dd)], inn);
    };
    const holes: Opening[] = side === "back" ? [] : r[side];
    let at = 0;
    for (const h of holes) {
      rect(wall, at, h.a0, 0, r.h);
      rect(wall, h.a0, h.a1, 0, h.y0);
      rect(wall, h.a0, h.a1, h.y1, r.h);
      at = h.a1;
      const D0 = REVEAL_DEPTH;
      const back: V3 = [-a[0], 0, -a[2]];
      face(white, [P(h.a0, h.y0, 0), P(h.a0, h.y0, D0), P(h.a0, h.y1, D0), P(h.a0, h.y1, 0)], a);
      face(white, [P(h.a1, h.y0, 0), P(h.a1, h.y0, D0), P(h.a1, h.y1, D0), P(h.a1, h.y1, 0)], back);
      face(white, [P(h.a0, h.y0, -0.6), P(h.a1, h.y0, -0.6), P(h.a1, h.y0, D0), P(h.a0, h.y0, D0)], [0, 1, 0]);
      face(white, [P(h.a0, h.y1, 0), P(h.a1, h.y1, 0), P(h.a1, h.y1, D0), P(h.a0, h.y1, D0)], [0, -1, 0]);
      const bar = (s0: number, s1: number, y0: number, y1: number) => {
        const p = P(s0, y0, D0 - 1.8), q = P(s1, y1, D0 - 0.1);
        box(frame, WORLD, [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.min(p[2], q[2])], [Math.max(p[0], q[0]), Math.max(p[1], q[1]), Math.max(p[2], q[2])], { bevel: 0.002 });
      };
      const t = 1.7;
      bar(h.a0, h.a0 + t, h.y0, h.y1);
      bar(h.a1 - t, h.a1, h.y0, h.y1);
      bar(h.a0, h.a1, h.y0, h.y0 + t);
      bar(h.a0, h.a1, h.y1 - t, h.y1);
      for (let i = 1; i < h.panes; i++) {
        const m = h.a0 + ((h.a1 - h.a0) * i) / h.panes;
        bar(m - 0.9, m + 0.9, h.y0, h.y1);
      }
    }
    rect(wall, at, len, 0, r.h);
    if (holes.length) {
      const far = 90;
      face(outside, [P(-150, -30, far), P(len + 150, -30, far), P(len + 150, r.h + 80, far), P(-150, r.h + 80, far)], inn, [[0, 0], [1.6, 0], [1.6, 1], [0, 1]]);
    }
    // Baseboard, broken at doors that reach the floor.
    let b0 = 0;
    for (const h of [...holes.filter((q) => q.y0 < 5), null]) {
      const b1 = h ? h.a0 : len;
      if (b1 - b0 > 1) {
        rect(white, b0, b1, 0, 5, -0.6);
        face(white, [P(b0, 5, -0.6), P(b1, 5, -0.6), P(b1, 5, 0), P(b0, 5, 0)], [0, 1, 0]);
      }
      b0 = h ? h.a1 : len;
    }
    for (const [mat, b] of [["wall", wall], ["white", white], ["frame", frame], ["outside", outside]] as const) {
      if (b.idx.length) parts.push({ side, mat, geo: b.toGeometry() });
    }
  }
  return parts;
}

/** Spots in the ceiling: one row over the counters, one across the open floor. */
export function canSpots(r: RoomBox): Array<[number, number]> {
  const w = r.x1 - r.x0;
  const d = r.z1 - r.z0;
  const nx = Math.max(2, Math.round(w / 52));
  const nz = Math.max(2, Math.round(d / 62));
  const out: Array<[number, number]> = [];
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) out.push([r.x0 + (w * (i + 0.5)) / nx, r.z0 + 38 + ((d - 66) * j) / Math.max(1, nz - 1)]);
  return out;
}

export interface BuiltRoom {
  parts: Map<Mat, THREE.BufferGeometry>;
  shell: ShellPart[];
  /** Low-detail copy of the room, colored per corner, that the bounce light is measured from. */
  proxy: THREE.BufferGeometry;
  cans: Array<[number, number]>;
  triangles: number;
}

export interface ProxyColors {
  base: V3; upper: V3; island: V3; counter: V3; splash: V3; wall: V3; floor: V3; steel: V3; ceiling: V3;
}

export function buildRoom(d: StudioDesign, plan: PlannedRoom, r: RoomBox, colors: ProxyColors): BuiltRoom {
  const k = new Kit();
  const prof = COLLECTIONS[d.door].profileDimsMm;
  const st: DoorStyle = { stile: prof.stileWidth * MM, recess: prof.recessDepth * MM, bevel: prof.bevelMm };
  for (const c of plan.cabinets) cabinet(k, d, plan, c, st);
  counters(k, plan);
  splash(k, plan);
  const metal: Mat = d.pull === "none" || d.pull === "steel" ? "trim" : "pull";
  plan.fixtures.forEach((f, i) => fixture(k, f, i, plan.ceilingIn, { panel: d.appliances === "panel", metal }));
  if (d.appliances === "panel") panelFridge(k, plan, st, d.pull !== "none");
  for (const p of plan.pendants) {
    k.at(p.xIn, p.zIn);
    pendant(k, p.yIn, plan.ceilingIn);
  }
  // Boards lean beside the range, on its wider side.
  const rg = plan.fixtures.find((f) => f.kind === "range");
  if (rg) {
    const rr = ((rg.rotYDeg ?? 0) * Math.PI) / 180;
    const decor = plan.fixtures.filter((f) => f.kind === "plant-counter" || f.kind === "fruit-bowl" || f.kind === "sink");
    const a = (rg.widthIn ?? 30) / 2 + 7.5;
    const at = (along: number): [number, number] => [rg.xIn + Math.cos(rr) * along, rg.zIn - Math.sin(rr) * along];
    const [x, z] = at(a);
    // Only where there is counter under the whole group.
    const held = [a - 6, a + 14].every((along) => {
      const [px, pz] = at(along);
      return planBoxes(plan).some((b) => b.y0 < 6 && b.y1 > 30 && b.y1 < 40 && px >= b.x0 && px <= b.x1 && pz >= b.z0 && pz <= b.z1);
    });
    if (held && decor.every((f) => Math.hypot(f.xIn - x, f.zIn - z) > 16)) {
      k.at(x, z, rg.rotYDeg ?? 0);
      boards(k);
    }
  }
  // Light strips under the wall cabinets, near the front edge.
  for (const s of plan.lightStrips) {
    k.at(s.xIn, s.zIn, s.rotYDeg);
    k.box("strip", -s.widthIn / 2 + 0.6, 53.75, 9.6, s.widthIn / 2 - 0.6, 53.98, 10.2, 0);
  }
  // Floor and ceiling.
  k.at(0, 0);
  k.quad("floor", [[r.x0, 0, r.z1], [r.x1, 0, r.z1], [r.x1, 0, r.z0], [r.x0, 0, r.z0]]);
  k.quad("ceiling", [[r.x0, r.h, r.z0], [r.x1, r.h, r.z0], [r.x1, r.h, r.z1], [r.x0, r.h, r.z1]]);
  const cans = canSpots(r).filter(([x, z]) => plan.pendants.every((p) => Math.hypot(p.xIn - x, p.zIn - z) > 14) && planBoxes(plan).every((b) => b.y1 < r.h - 8 || x < b.x0 - 4 || x > b.x1 + 4 || z < b.z0 - 4 || z > b.z1 + 4));
  for (const [x, z] of cans) {
    k.shape("white", new THREE.RingGeometry(1.9, 2.7, 32).rotateX(Math.PI / 2).translate(x, r.h - 0.04, z));
    k.shape("bulb", new THREE.CircleGeometry(1.9, 28).rotateX(Math.PI / 2).translate(x, r.h - 0.03, z));
  }

  const parts = new Map<Mat, THREE.BufferGeometry>();
  let triangles = 0;
  for (const [m, b] of k.buckets) {
    if (!b.idx.length) continue;
    parts.set(m, b.toGeometry());
    triangles += b.idx.length / 3;
  }
  return { parts, shell: buildShell(r), proxy: buildProxy(d, plan, r, colors), cans, triangles };
}

function buildProxy(d: StudioDesign, plan: PlannedRoom, r: RoomBox, c: ProxyColors): THREE.BufferGeometry {
  const b = new Bucket(true);
  const put = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: V3) =>
    box(b, WORLD, [x0 * IN, y0 * IN, z0 * IN], [x1 * IN, y1 * IN, z1 * IN], { color });
  const cabs = new Map(plan.cabinets.map((q) => [q.id, q]));
  const steel = d.appliances === "panel" ? c.base : c.steel;
  for (const q of planBoxes(plan)) {
    const cab = cabs.get(q.id);
    if (cab) {
      const col = cab.stone ? c.counter : c[zoneOf(cab)];
      put(q.x0, q.y0, q.z0, q.x1, q.y1 > r.h - 5 ? r.h : q.y1, q.z1, col);
      continue;
    }
    if (q.label === "fridge" || q.label === "dishwasher") put(q.x0, q.y0, q.z0, q.x1, q.y1, q.z1, steel);
    else if (q.label === "range") put(q.x0, q.y0, q.z0, q.x1, 36, q.z1, c.steel);
    else if (q.label === "hood") put(q.x0, q.y0, q.z0, q.x1, q.y0 + 8, q.z1, c.steel);
  }
  for (const q of plan.cabinets) {
    if (!q.hasCounter) continue;
    const rr = (q.rotYDeg * Math.PI) / 180;
    const co = Math.round(Math.cos(rr)), si = Math.round(Math.sin(rr));
    const dep = q.depthIn ?? D.baseDepthIn;
    const zs = [-dep / 2 - (q.counterBackExtraIn ?? 0), dep / 2 + 1.75];
    const p = [-q.widthIn / 2, q.widthIn / 2].flatMap((x) => zs.map((z) => [q.xIn + x * co + z * si, q.zIn - x * si + z * co]));
    const X = p.map((v) => v[0]), Z = p.map((v) => v[1]);
    put(Math.min(...X), 34.5, Math.min(...Z), Math.max(...X), 36, Math.max(...Z), c.counter);
  }
  for (const s of plan.backsplash) {
    const rr = (s.rotYDeg * Math.PI) / 180;
    const nx = Math.round(Math.sin(rr)), nz = Math.round(Math.cos(rr));
    const hx = nz ? s.widthIn / 2 : 0.3, hz = nz ? 0.3 : s.widthIn / 2;
    put(s.xIn + nx * 0.3 - hx, s.y0, s.zIn + nz * 0.3 - hz, s.xIn + nx * 0.3 + hx, s.y1, s.zIn + nz * 0.3 + hz, c.splash);
  }
  const Q = (p: [V3, V3, V3, V3], col: V3) => quad(b, WORLD, p.map((q) => q.map((v) => v * IN)) as [V3, V3, V3, V3], undefined, col);
  Q([[r.x0, 0, r.z1], [r.x1, 0, r.z1], [r.x1, 0, r.z0], [r.x0, 0, r.z0]], c.floor);
  Q([[r.x0, r.h, r.z0], [r.x1, r.h, r.z0], [r.x1, r.h, r.z1], [r.x0, r.h, r.z1]], c.ceiling);
  const g = b.toGeometry();
  // Walls keep their window openings: light must leave and enter where the real room lets it.
  const walls = buildShell(r).filter((p) => p.mat === "wall");
  const wb = new Bucket(true);
  for (const w of walls) {
    const base = wb.pos.length / 3;
    wb.pos.push(...(w.geo.attributes.position.array as unknown as number[]));
    wb.nor.push(...(w.geo.attributes.normal.array as unknown as number[]));
    wb.uv.push(...(w.geo.attributes.uv.array as unknown as number[]));
    for (let i = 0; i < w.geo.attributes.position.count; i++) wb.col!.push(...c.wall);
    for (let i = 0; i < w.geo.index!.count; i++) wb.idx.push(base + w.geo.index!.getX(i));
    w.geo.dispose();
  }
  const n = b.pos.length / 3;
  b.pos.push(...wb.pos); b.nor.push(...wb.nor); b.uv.push(...wb.uv); b.col!.push(...wb.col!);
  b.idx.push(...wb.idx.map((i) => i + n));
  g.dispose();
  return b.toGeometry();
}
