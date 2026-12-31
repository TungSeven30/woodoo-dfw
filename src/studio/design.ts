import {
  COLLECTIONS,
  FINISHES,
  isValidFinishForCollection,
  resolveFinishForCollection,
  type CeilingHeightFt,
  type CollectionSlug,
  type FinishSlug,
  type LayoutId,
} from "@/config/site";
import { ROOM_LAYOUTS } from "@/config/layouts";
import {
  measuredFromParams,
  planWithEdits,
  quotePlanText,
  resolveWalls,
  wallsToParams,
  type PlanEdits,
  type WallSizes,
} from "@/engine/kitchen-planner";

/**
 * One kitchen design, as plain data. The 3D room, the floor plan drawing, the share link, undo
 * and the quote request all read this and nothing else. No three.js here.
 */
export interface StudioDesign {
  layout: LayoutId;
  /** What the visitor measured, exactly. The planner decides what it can draw of it. */
  measured: WallSizes;
  ceiling: CeilingHeightFt;
  door: CollectionSlug;
  /** Base cabinets and tall cabinets. */
  base: FinishSlug;
  /** Wall cabinets. */
  upper: FinishSlug;
  /** Island, when the room has one. */
  island: FinishSlug;
  counter: CounterId;
  splash: SplashId;
  pull: PullId;
  wall: WallId;
  floor: FloorId;
  light: LightId;
  /** Steel, or cabinet doors over the refrigerator and dishwasher. */
  appliances: "steel" | "panel";
  edits: PlanEdits;
}

export type CounterId = "calacatta" | "taj" | "soapstone";
export type SplashId = "slab" | "tile";
export type PullId = "brass" | "black" | "steel" | "none";
export type WallId = "white" | "linen" | "sage" | "clay";
export type FloorId = "pale" | "honey" | "dark";
export type LightId = "morning" | "midday" | "evening";

export interface Swatch<T extends string> {
  id: T;
  name: string;
  hex: string;
  image?: string;
}

const TEX = "/textures/studio";

export const COUNTERS: Swatch<CounterId>[] = [
  { id: "calacatta", name: "White marble", hex: "#eeebe6", image: `${TEX}/stone-calacatta.webp` },
  { id: "taj", name: "Warm quartzite", hex: "#e2d8c8", image: `${TEX}/stone-taj.webp` },
  { id: "soapstone", name: "Dark soapstone", hex: "#3b3e3f", image: `${TEX}/stone-soapstone.webp` },
];
export const SPLASHES: Swatch<SplashId>[] = [
  { id: "slab", name: "Matching slab", hex: "#eeebe6" },
  { id: "tile", name: "Handmade tile", hex: "#ebe6dc", image: `${TEX}/tile.webp` },
];
export const PULLS: Swatch<PullId>[] = [
  { id: "brass", name: "Brass", hex: "#b08d4f" },
  { id: "black", name: "Black", hex: "#1c1b1a" },
  { id: "steel", name: "Steel", hex: "#a9abab" },
  { id: "none", name: "No pulls", hex: "#efece6" },
];
export const WALLS: Swatch<WallId>[] = [
  { id: "white", name: "Warm white", hex: "#f1ede5" },
  { id: "linen", name: "Linen", hex: "#ddd3c4" },
  { id: "sage", name: "Sage", hex: "#b4bba8" },
  { id: "clay", name: "Clay", hex: "#c9a68f" },
];
export const FLOORS: Swatch<FloorId>[] = [
  { id: "pale", name: "Pale oak", hex: "#cdb79a", image: `${TEX}/floor-pale.webp` },
  { id: "honey", name: "Honey oak", hex: "#b78c5e", image: `${TEX}/floor-honey.webp` },
  { id: "dark", name: "Dark oak", hex: "#5a4232", image: `${TEX}/floor-dark.webp` },
];
export const LIGHTS: Array<{ id: LightId; name: string }> = [
  { id: "morning", name: "Morning" },
  { id: "midday", name: "Midday" },
  { id: "evening", name: "Evening" },
];

/** The part of a design a ready-made look sets. The room and its measurements stay the visitor's. */
export type LookStyle = Pick<
  StudioDesign,
  "door" | "base" | "upper" | "island" | "counter" | "splash" | "pull" | "wall" | "floor" | "appliances"
> & { waterfall: boolean };

export interface Look {
  id: string;
  name: string;
  line: string;
  /** Room the thumbnail was photographed in, and the room a first visit opens on. */
  layout: LayoutId;
  style: LookStyle;
}

export const LOOKS: Look[] = [
  {
    id: "oak-frost",
    name: "Oak and Frost",
    line: "Oak below, white above",
    layout: "island",
    style: { door: "slim-shaker", base: "premium-oak", upper: "frosty-white", island: "premium-oak", counter: "calacatta", splash: "slab", pull: "black", wall: "white", floor: "pale", appliances: "steel", waterfall: true },
  },
  {
    id: "walnut-snow",
    name: "Walnut and Snow",
    line: "Walnut with white uppers",
    layout: "island",
    style: { door: "flat", base: "classic-walnut", upper: "frosty-white", island: "classic-walnut", counter: "calacatta", splash: "slab", pull: "black", wall: "white", floor: "honey", appliances: "steel", waterfall: true },
  },
  {
    id: "iron-brass",
    name: "Iron and Brass",
    line: "Black doors, warm metal",
    layout: "l-shape",
    style: { door: "slim-shaker", base: "iron-black", upper: "iron-black", island: "premium-oak", counter: "taj", splash: "slab", pull: "brass", wall: "white", floor: "pale", appliances: "steel", waterfall: false },
  },
  {
    id: "white-shaker",
    name: "White Shaker",
    line: "White, brass and an oak island",
    layout: "island",
    style: { door: "traditional-shaker", base: "frosty-white", upper: "frosty-white", island: "premium-oak", counter: "calacatta", splash: "slab", pull: "brass", wall: "white", floor: "pale", appliances: "steel", waterfall: false },
  },
  {
    id: "all-oak",
    name: "All Oak",
    line: "One wood, floor to ceiling",
    layout: "l-shape",
    style: { door: "traditional-shaker", base: "premium-oak", upper: "premium-oak", island: "premium-oak", counter: "calacatta", splash: "tile", pull: "brass", wall: "white", floor: "dark", appliances: "steel", waterfall: false },
  },
  {
    id: "ivory-quiet",
    name: "Quiet Ivory",
    line: "Pale oak, no pulls",
    layout: "u-shape",
    style: { door: "flat", base: "ivory-oak", upper: "ivory-oak", island: "ivory-oak", counter: "taj", splash: "slab", pull: "none", wall: "white", floor: "pale", appliances: "panel", waterfall: false },
  },
];

export function defaultDesign(): StudioDesign {
  return applyLook(
    {
      layout: "island",
      measured: {},
      ceiling: 9,
      door: "slim-shaker",
      base: "premium-oak",
      upper: "frosty-white",
      island: "premium-oak",
      counter: "calacatta",
      splash: "slab",
      pull: "black",
      wall: "white",
      floor: "pale",
      light: "midday",
      appliances: "steel",
      edits: {},
    },
    LOOKS[0]
  );
}

/** Dress the visitor's own room in a look. Their measurements and cabinet changes are kept. */
export function applyLook(d: StudioDesign, look: Look): StudioDesign {
  const { waterfall, ...style } = look.style;
  return { ...d, ...style, edits: { ...d.edits, waterfall } };
}

export function activeLook(d: StudioDesign): string | null {
  const hit = LOOKS.find((l) => {
    const { waterfall, ...style } = l.style;
    return (Object.keys(style) as Array<keyof typeof style>).every((k) => (k === "island" && d.layout !== "island") || d[k] === style[k]) &&
      (d.layout !== "island" || Boolean(d.edits.waterfall) === waterfall);
  });
  return hit?.id ?? null;
}

/** Change the door style and move any finish that door does not come in to one it does. */
export function withDoor(d: StudioDesign, door: CollectionSlug): StudioDesign {
  return {
    ...d,
    door,
    base: resolveFinishForCollection(door, d.base),
    upper: resolveFinishForCollection(door, d.upper),
    island: resolveFinishForCollection(door, d.island),
  };
}

/* ------------------------------------------------------------------ link */

const pick = <T extends string>(raw: string | null, list: ReadonlyArray<{ id: T }>, fallback: T): T =>
  list.some((x) => x.id === raw) ? (raw as T) : fallback;

/**
 * A design as short URL parameters. `layout`, `collection`, `finish`, `ceiling` and the wall
 * lengths keep the names they have always had, so links shared before this version still open.
 */
export function designToParams(d: StudioDesign): URLSearchParams {
  const p = new URLSearchParams({
    layout: d.layout,
    collection: d.door,
    finish: d.base,
    ceiling: String(d.ceiling),
    ...wallsToParams(d.layout, { ...resolveWalls(d.layout, d.measured), ...d.measured }),
  });
  p.set("upper", d.upper);
  if (d.layout === "island") p.set("isl", d.island);
  p.set("counter", d.counter);
  p.set("splash", d.splash);
  p.set("pull", d.pull);
  p.set("wall", d.wall);
  p.set("floor", d.floor);
  if (d.light !== "midday") p.set("light", d.light);
  if (d.appliances !== "steel") p.set("app", d.appliances);
  const e = d.edits;
  if (e.rangeIn) p.set("range", String(e.rangeIn));
  if (e.waterfall) p.set("wf", "1");
  const fronts = Object.entries(e.fronts ?? {}).map(([k, v]) => `${k}~${v === "door" ? "d" : "w"}`);
  if (fronts.length) p.set("fr", fronts.join("_"));
  const moves = Object.entries(e.moves ?? {}).filter(([, n]) => n).map(([k, n]) => `${k}~${n}`);
  if (moves.length) p.set("mv", moves.join("_"));
  return p;
}

const SLOT = /^[A-Z]{2}\.[a-z]+\d{1,2}(\+\d)?$/;

export function designFromParams(get: (k: string) => string | null): StudioDesign {
  const d = defaultDesign();
  const layoutRaw = get("layout");
  const layout = layoutRaw && layoutRaw in ROOM_LAYOUTS ? (layoutRaw as LayoutId) : d.layout;
  const colRaw = get("collection");
  const finRaw = get("finish");
  const styled = Boolean(colRaw || finRaw);
  const door = colRaw && colRaw in COLLECTIONS ? (colRaw as CollectionSlug) : styled ? "traditional-shaker" : d.door;
  const fin = (raw: string | null, fallback: FinishSlug): FinishSlug =>
    raw && raw in FINISHES && isValidFinishForCollection(door, raw as FinishSlug) ? (raw as FinishSlug) : resolveFinishForCollection(door, fallback);
  const base = fin(finRaw, styled ? COLLECTIONS[door].defaultFinish : d.base);
  const ceil = Number(get("ceiling"));
  const edits: PlanEdits = {};
  const range = Number(get("range"));
  if (range === 30 || range === 36) edits.rangeIn = range;
  if (get("wf") === "1" || !styled) edits.waterfall = true;
  const list = (raw: string | null) =>
    (raw ?? "").replace(/ /g, "+").split("_").slice(0, 40).map((s) => s.split("~")).filter((x) => x.length === 2 && SLOT.test(x[0]));
  const fronts = list(get("fr"));
  if (fronts.length) edits.fronts = Object.fromEntries(fronts.map(([k, v]) => [k, v === "d" ? "door" : "drawer"]));
  const moves = list(get("mv")).map(([k, v]) => [k, Math.trunc(Number(v))] as const).filter(([, n]) => n && Math.abs(n) <= 8);
  if (moves.length) edits.moves = Object.fromEntries(moves);
  return {
    layout,
    measured: measuredFromParams(layout, get),
    ceiling: ceil === 8 || ceil === 9 || ceil === 10 ? ceil : 9,
    door,
    base,
    // An older link named one finish for the whole kitchen.
    upper: fin(get("upper"), styled ? base : d.upper),
    island: fin(get("isl"), styled ? base : d.island),
    counter: pick(get("counter"), COUNTERS, d.counter),
    splash: pick(get("splash"), SPLASHES, d.splash),
    pull: pick(get("pull"), PULLS, d.pull),
    wall: pick(get("wall"), WALLS, d.wall),
    floor: pick(get("floor"), FLOORS, d.floor),
    light: pick(get("light"), LIGHTS, "midday"),
    appliances: get("app") === "panel" ? "panel" : "steel",
    edits,
  };
}

/* ------------------------------------------------------------------ words */

export function finishLine(d: StudioDesign): string {
  const base = FINISHES[d.base].name;
  const parts = [base];
  if (d.layout !== "vanity" && d.upper !== d.base) parts.push(`${FINISHES[d.upper].name} above`);
  if (d.layout === "island" && d.island !== d.base) parts.push(`${FINISHES[d.island].name} island`);
  return parts.join(", ");
}

/** Everything the person quoting needs, in one line. The lead form allows 400 characters. */
export function designQuoteText(d: StudioDesign): string {
  const pull = PULLS.find((p) => p.id === d.pull)!.name.toLowerCase();
  const style = `Finish: ${finishLine(d)}. Pulls: ${d.pull === "none" ? "none" : pull}.${d.appliances === "panel" ? " Panel-ready appliances." : ""}`;
  return `${quotePlanText(d.layout, d.measured, d.ceiling, d.edits)} ${style}`.slice(0, 400);
}

export function planDesign(d: StudioDesign) {
  return planWithEdits(d.layout, d.measured, d.ceiling, d.edits);
}
