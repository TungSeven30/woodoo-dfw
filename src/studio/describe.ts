import type { StudioDesign } from "./design";
import { planWithEdits, tryMove, type PlannedRoom } from "@/engine/kitchen-planner";

/** What the visitor tapped, in words, and what they can do with it. */
export interface Picked {
  slot: string;
  title: string;
  size: string;
  note?: string;
  front?: "drawer" | "door";
  range?: 30 | 36;
  movable: boolean;
}

const inch = (n: number) => `${Math.round(n * 4) / 4}″`;

export function describeSlot(plan: PlannedRoom, d: StudioDesign, slot: string | null): Picked | null {
  if (!slot) return null;
  const cabs = plan.cabinets.filter((c) => c.slot === slot);
  const base = cabs.find((c) => !(c.yIn ?? 0));
  const fx = plan.fixtures.filter((f) => f.slot === slot);
  const has = (k: string) => fx.find((f) => f.kind === k);
  const w = base?.widthIn ?? fx[0]?.widthIn ?? cabs[0]?.widthIn;
  if (!w) return null;
  const common = { slot, movable: false };
  if (has("range")) return { ...common, title: "Range and hood", size: `${d.edits.rangeIn ?? Math.round(w)}″ wide`, range: Math.round(w) >= 34 ? 36 : 30, movable: true };
  if (has("fridge")) return { ...common, title: "Refrigerator", size: `${Math.round(w)}″ opening, 70″ tall`, note: "Counter-depth, with a cabinet over it.", movable: true };
  if (has("sink")) return { ...common, title: "Sink cabinet", size: `${inch(w)} wide, 24″ deep`, note: "The dishwasher moves with it.", movable: true };
  if (has("dishwasher")) return { ...common, title: "Dishwasher", size: "24″ opening", note: "It stays beside the sink. Move the sink to move both." };
  if (base?.type === "drawer_base" || base?.type === "base") {
    const front = base.type === "drawer_base" ? "drawer" : "door";
    const editable = /\.flex/.test(slot);
    return { ...common, title: front === "drawer" ? "Drawer base" : "Door base", size: `${inch(w)} wide, ${inch(base.depthIn ?? 24)} deep`, front: editable ? front : undefined, note: cabs.length > 1 ? `Wall cabinet above, ${inch(w)} wide.` : undefined };
  }
  if (base?.type === "tall") return { ...common, title: "Tall pantry", size: `${inch(w)} wide, 24″ deep`, movable: true };
  if (base?.type === "linen_tower") return { ...common, title: "Linen tower", size: `${inch(w)} wide, ${inch(base.depthIn ?? 21)} deep` };
  if (base?.type === "vanity") return { ...common, title: "Vanity base", size: `${inch(w)} wide, ${inch(base.depthIn ?? 21)} deep` };
  if (base?.type === "filler") return { ...common, title: "Filler", size: `${inch(w)} wide`, note: "It takes up what standard cabinet sizes leave, so doors clear the wall." };
  if (base?.type === "end_panel") return { ...common, title: base.stone ? "Stone waterfall end" : "End panel", size: `${inch(w)} thick` };
  if (cabs[0]) return { ...common, title: "Corner", size: `${inch(w)} along the wall`, note: "The corner cabinet is chosen with you." };
  return null;
}

/** Which way along the run is right, for someone facing it. The island is faced from the stools. */
export function rightStep(plan: PlannedRoom, slot: string): 1 | -1 {
  const c = plan.cabinets.find((q) => q.slot === slot) ?? plan.fixtures.find((q) => q.slot === slot);
  const rot = c?.rotYDeg ?? 0;
  if (slot.startsWith("IS")) return 1;
  return rot === 0 || rot === -90 ? 1 : -1;
}

/** Whether this range width fits here without undoing any of the visitor's other edits. */
export function rangeFits(d: StudioDesign, rangeIn: 30 | 36): boolean {
  const next = planWithEdits(d.layout, d.measured, d.ceiling, { ...d.edits, rangeIn });
  const drawn = next.plan.fixtures.find((f) => f.kind === "range")?.widthIn ?? 0;
  if (Math.round(drawn) !== rangeIn) return false;
  // A move the walls already ruled out is not something this width would undo.
  return !next.dropped || planWithEdits(d.layout, d.measured, d.ceiling, d.edits).dropped;
}

/** Every piece that can be selected, by name, in plan order. The same choices as tapping the room. */
export function listPieces(plan: PlannedRoom, d: StudioDesign): Array<{ slot: string; name: string }> {
  const slots = new Set([...plan.cabinets, ...plan.fixtures].flatMap((x) => (x.slot ? [x.slot] : [])));
  return [...slots].flatMap((slot, i) => {
    const p = describeSlot(plan, d, slot);
    return p ? [{ slot, name: `${i + 1}. ${p.title}, ${p.size}` }] : [];
  });
}

export function moveOptions(plan: PlannedRoom, d: StudioDesign, slot: string) {
  const r = rightStep(plan, slot);
  return {
    left: tryMove(d.layout, d.measured, d.ceiling, d.edits, slot, r === 1 ? -1 : 1),
    right: tryMove(d.layout, d.measured, d.ceiling, d.edits, slot, r),
  };
}
