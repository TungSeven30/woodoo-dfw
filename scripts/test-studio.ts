import { COLLECTIONS, isValidFinishForCollection, type CollectionSlug, type FinishSlug, type LayoutId } from "../src/config/site";
import { LAYOUT_ORDER } from "../src/config/layouts";
import { checkPlan } from "../src/engine/kitchen-planner";
import { describeSlot, listPieces, moveOptions, rangeFits } from "../src/studio/describe";
import { LOOKS, activeLook, applyLook, defaultDesign, designFromParams, designQuoteText, designToParams, planDesign, withDoor, type StudioDesign } from "../src/studio/design";
import { buildRoom } from "../src/studio/build";
import { roomFor } from "../src/studio/room";

/** Every look, link and edit must give a kitchen that can be built, drawn and quoted. */
let bad = 0;
const ok = (cond: unknown, msg: string) => {
  if (cond) return;
  bad++;
  console.error("FAIL", msg);
};
const read = (q: string) => {
  const p = new URLSearchParams(q);
  return designFromParams((k) => p.get(k));
};
const grey: [number, number, number] = [0.5, 0.5, 0.5];
const colors = { base: grey, upper: grey, island: grey, counter: grey, splash: grey, wall: grey, floor: grey, steel: grey, ceiling: grey };

function whole(d: StudioDesign, name: string) {
  const { plan } = planDesign(d);
  ok(checkPlan(plan).length === 0, `${name}: plan has overlaps`);
  for (const f of [d.base, d.upper, d.island]) ok(isValidFinishForCollection(d.door, f), `${name}: ${f} is not made in ${d.door}`);
  const link = designToParams(d).toString();
  ok(designToParams(read(link)).toString() === link, `${name}: link does not bring back the same kitchen`);
  const q = designQuoteText(d);
  ok(q.length < 400, `${name}: quote text is ${q.length} characters`);
  const room = roomFor(plan);
  const b = buildRoom(d, plan, room, colors);
  for (const [m, g] of b.parts) {
    g.computeBoundingBox();
    const { min, max } = g.boundingBox!;
    ok([min.x, min.y, min.z, max.x, max.y, max.z].every(Number.isFinite), `${name}: ${m} has a broken point`);
    // Nothing may poke through the shell of the room.
    const e = 0.02;
    ok(min.x > room.x0 * 0.0254 - e && max.x < room.x1 * 0.0254 + e && min.y > -e && max.y < room.h * 0.0254 + e && min.z > room.z0 * 0.0254 - e && max.z < room.z1 * 0.0254 + e, `${name}: ${m} sticks out of the room`);
    g.dispose();
  }
  ok(b.triangles < 90000, `${name}: ${b.triangles} triangles is too heavy for a phone`);
}

let n = 0;
for (const layout of LAYOUT_ORDER) {
  for (const ceiling of [8, 9, 10] as const) {
    for (const look of LOOKS) {
      const d = applyLook({ ...defaultDesign(), layout, ceiling }, look);
      ok(activeLook(d) === look.id, `${look.id} in ${layout} does not read back as itself`);
      whole(d, `${layout} ${ceiling} ${look.id}`);
      n++;
    }
  }
}
console.log(`looks: ${n} rooms`);

// Links from before this version: one finish, walls, no surfaces.
for (const layout of LAYOUT_ORDER) {
  for (const c of Object.keys(COLLECTIONS) as CollectionSlug[]) {
    for (const f of COLLECTIONS[c].finishes as FinishSlug[]) {
      const d = read(`layout=${layout}&collection=${c}&finish=${f}&ceiling=9&back=140&side=110&length=150`);
      ok(d.door === c && d.base === f && d.upper === f && d.island === f && d.layout === (layout as LayoutId), `old link ${layout} ${c} ${f}`);
      whole(d, `old link ${layout} ${c} ${f}`);
    }
  }
}
for (const q of ["", "layout=nope&collection=x&finish=y&ceiling=99", "fr=<script>~d&mv=LB.sink3~999&range=50&counter=gold", "mv=IB.range5~8_IB.fridge2~-8&layout=island"]) {
  const d = read(q);
  ok(checkPlan(planDesign(d).plan).length === 0, `odd link "${q}"`);
}

// Tap every piece: it has a name, and every change offered works.
let taps = 0;
for (const layout of LAYOUT_ORDER) {
  const d = { ...defaultDesign(), layout };
  const { plan } = planDesign(d);
  for (const slot of new Set([...plan.cabinets, ...plan.fixtures].map((x) => x.slot).filter(Boolean) as string[])) {
    const p = describeSlot(plan, d, slot);
    ok(p, `${layout} ${slot} has no description`);
    taps++;
    if (!p) continue;
    if (p.front) {
      const e = { ...d, edits: { ...d.edits, fronts: { [slot]: p.front === "door" ? "drawer" : "door" } as const } };
      ok(describeSlot(planDesign(e).plan, e, slot)?.front !== p.front, `${layout} ${slot} front did not change`);
      whole(e as StudioDesign, `${layout} ${slot} front`);
    }
    if (p.movable) for (const e of Object.values(moveOptions(plan, d, slot))) if (e) whole({ ...d, edits: e }, `${layout} ${slot} move`);
  }
}

// Range widths: what is offered holds, and nothing else the visitor did is lost.
let refused = 0;
for (const layout of LAYOUT_ORDER) {
  if (layout === "vanity") continue;
  for (const v of [90, 93, 96, 100, 108, 120, 132, 144, 168]) {
    const d = read(`layout=${layout}&back=${v}&side=${v}&length=${v}&island=96`);
    ok(listPieces(planDesign(d).plan, d).length > 3, `${layout} ${v} has no piece list`);
    for (const w of [30, 36] as const) {
      const { plan, dropped } = planDesign({ ...d, edits: { ...d.edits, rangeIn: w } });
      if (!rangeFits(d, w)) { refused++; continue; }
      const r = plan.fixtures.find((f) => f.kind === "range");
      ok(!dropped && r && Math.round(r.widthIn ?? 0) === w, `${layout} ${v}: ${w} inch range was offered but is not there`);
    }
  }
}
// A move that a shorter wall already ruled out must not block the other width.
let stale = 0;
for (const layout of LAYOUT_ORDER) {
  if (layout === "vanity") continue;
  const wide = read(`layout=${layout}&back=216&side=156&length=216&island=132`);
  const { plan } = planDesign(wide);
  for (const slot of new Set(plan.fixtures.map((f) => f.slot).filter(Boolean) as string[])) {
    for (const e of Object.values(moveOptions(plan, wide, slot))) {
      if (!e) continue;
      for (const v of [96, 108, 120, 144]) {
        const d = { ...read(`layout=${layout}&back=${v}&side=${v}&length=${v}&island=84`), edits: e };
        if (!planDesign(d).dropped) continue;
        stale++;
        for (const w of [30, 36] as const) {
          const plain = rangeFits({ ...d, edits: { ...e, moves: undefined } }, w);
          ok(rangeFits(d, w) === plain, `${layout} ${v} ${slot}: a dropped move changes whether a ${w} inch range is offered`);
        }
      }
    }
  }
}
ok(stale > 0, "no move was dropped by a shorter wall, so that case is untested");
ok(refused > 0, "no wall was too short for a range, so the refusal is untested");
console.log(`taps: ${taps} pieces`);
for (const c of Object.keys(COLLECTIONS) as CollectionSlug[]) for (const l of LOOKS) whole(withDoor(applyLook(defaultDesign(), l), c), `${l.id} with ${c}`);

if (bad) {
  console.error(`${bad} failures`);
  process.exit(1);
}
console.log("PASS studio designs");
