import assert from "node:assert/strict";
import { LAYOUT_ORDER } from "../src/config/layouts";
import type { CeilingHeightFt } from "../src/config/site";
import {
  WALL_SPECS,
  checkPlan,
  parseWallEntry,
  planRoom,
  planWithEdits,
  quotePlanText,
  summarizePlan,
  tryMove,
  wallsOutOfRange,
  type PlanEdits,
  type PlannedRoom,
  type WallKey,
} from "../src/engine/kitchen-planner";

/**
 * Every layout, at every supported wall length in 1" steps (and the quarter-inch ends),
 * at every ceiling: nothing may overlap, nothing may pass through a wall or the ceiling,
 * the hood must be centred over the range at its width, the range and sink need counter
 * beside them, and pendants hang only over an island.
 */
const ceilings: CeilingHeightFt[] = [8, 9, 10];

/** Total length of the runs along the floor. The parts of a plan must add up to exactly this. */
const CORNER = 24.75;
function floorRunIn(plan: PlannedRoom): number {
  const w = plan.walls;
  switch (plan.layoutId) {
    case "l-shape": return w.back + (w.side - CORNER);
    case "galley": return 2 * w.length;
    case "island": return w.back + w.island;
    case "u-shape": return w.back + 2 * (w.side - CORNER);
    default: return w.back;
  }
}
let plans = 0;
const failures: string[] = [];

function lengths(min: number, max: number) {
  const out: number[] = [];
  for (let v = min; v <= max; v += 1) out.push(v);
  out.push(min + 0.25, max - 0.75, (min + max) / 2 + 0.5);
  return out;
}

for (const layoutId of LAYOUT_ORDER) {
  const specs = WALL_SPECS[layoutId];
  const [a, b] = specs;
  const aVals = lengths(a.minIn, a.maxIn);
  const bVals = b ? lengths(b.minIn, b.maxIn) : [0];
  for (const ceiling of ceilings) {
    for (const av of aVals) {
      // The second wall is swept fully at three values of the first, and sampled otherwise.
      const sweepB = av === a.minIn || av === a.maxIn || av === a.defaultIn;
      for (const bv of sweepB ? bVals : bVals.filter((_, i) => i % 7 === 0)) {
        const walls: Partial<Record<WallKey, number>> = { [a.key]: av };
        if (b) walls[b.key] = bv;
        let issues;
        try {
          const plan = planRoom(layoutId, walls, ceiling);
          issues = checkPlan(plan);
          const sched = summarizePlan(plan);
          const t = plan.totals;
          const parts = t.baseRunIn + t.tallRunIn + t.applianceRunIn + t.cornerRunIn + t.stoneRunIn;
          if (Math.abs(parts - floorRunIn(plan)) > 0.02)
            issues.push({ rule: "lengths-add-up", detail: `parts ${parts}" vs walls ${floorRunIn(plan)}"` });
          const listed = plan.cabinets
            .filter((c) => (c.yIn ?? 0) === 0 && !["counter_span", "tall", "linen_tower"].includes(c.type))
            .reduce((a, c) => a + c.widthIn, 0);
          if (Math.abs(listed - t.baseRunIn) > 0.02)
            issues.push({ rule: "base-run", detail: `${t.baseRunIn}" but the list holds ${listed}"` });
          if (quotePlanText(layoutId, walls, ceiling).length > 400) issues.push({ rule: "quote-text", detail: "over 400 characters" });
          const minCabs = layoutId === "vanity" ? 2 : 3;
          if (sched.cabinetCount < minCabs) issues.push({ rule: "schedule", detail: `fewer than ${minCabs} cabinets` });
          for (const c of plan.cabinets) {
            if (c.type === "filler" && (c.yIn ?? 0) === 0 && (c.widthIn < 1.5 - 1e-6 || c.widthIn > 9 + 1e-6))
              issues.push({ rule: "filler-size", detail: `filler ${c.widthIn}"` });
          }
        } catch (e) {
          issues = [{ rule: "plan", detail: (e as Error).message }];
        }
        plans++;
        for (const i of issues) {
          const key = `${layoutId} ${JSON.stringify(walls)} ${ceiling}ft: [${i.rule}] ${i.detail}`;
          if (failures.length < 40) failures.push(key);
          else if (failures.length === 40) failures.push("…more");
        }
      }
    }
  }
}

if (failures.length) {
  console.error(failures.join("\n"));
}
assert.equal(failures.length, 0, `${failures.length} planner failures`);
console.log(`PASS: ${plans} planned rooms, no overlaps, hood centred over every range, pendants only over islands`);

// Tape entries are read exactly or refused, never guessed.
const good: Array<[string, string, number]> = [
  ["12", "7.25", 151.25], ["12", "7 1/4", 151.25], ["12", "7¼", 151.25], ["10", "0", 120], ["10", "", 120],
  ["", "151.25", 151.25], ["0", "138", 138], ["20", "0", 240], ["12", "7.13", 151.25], ["9", "11.75", 119.75],
];
for (const [ft, inch, want] of good) assert.deepEqual(parseWallEntry(ft, inch), { ok: true, inches: want }, `${ft} ft ${inch} in`);
const bad: Array<[string, string]> = [
  ["", ""], ["1412", "0"], ["12", "18"], ["12", "-6"], ["abc", ""], ["1", "0"], ["12", "1/0"], ["1e2", "0"], ["61", "0"],
];
for (const [ft, inch] of bad) assert.equal(parseWallEntry(ft, inch).ok, false, `${ft} ft ${inch} in should be refused`);

// A 10 x 10 kitchen draws at its real size, with a 30" sink base.
assert.deepEqual(wallsOutOfRange("l-shape", { back: 120, side: 120 }), []);
assert.ok(planRoom("l-shape", { back: 120, side: 120 }, 9).cabinets.some((c) => c.skuPrefix === "SB30"));
// A wall below the range is kept as measured and reported as such.
const small = { back: 114, side: 120 };
assert.deepEqual(wallsOutOfRange("l-shape", small).map((o) => [o.measuredIn, o.drawnIn]), [[114, 120]]);
const smallText = quotePlanText("l-shape", small, 9);
assert.match(smallText, /Measured: back wall 9′ 6″, side wall 10′ 0″/);
assert.match(smallText, /back wall drawn at 10′ 0″/);
assert.equal(planRoom("l-shape", { back: 151.25, side: 112.5 }, 9).totals.baseRunIn, 124.25);
for (const id of LAYOUT_ORDER) {
  const huge = Object.fromEntries(WALL_SPECS[id].map((s) => [s.key, 719.75]));
  assert.ok(quotePlanText(id, huge, 10).length <= 400, `${id} quote text fits`);
}
console.log("PASS: base, tall, appliance and corner lengths add up to the walls; measurements are kept or refused, never changed");

// Edits: every offered move gives a buildable room, and a plan never fails because of old edits.
let moved = 0;
for (const layoutId of LAYOUT_ORDER) {
  const specs = WALL_SPECS[layoutId];
  for (const f of [0, 0.2, 0.45, 0.7, 1]) {
    const walls = Object.fromEntries(specs.map((s) => [s.key, Math.round(s.minIn + (s.maxIn - s.minIn) * f)]));
    for (const rangeIn of [30, 36] as const) {
      for (const waterfall of [false, true]) {
        const start = planWithEdits(layoutId, walls, 9, { rangeIn, waterfall });
        assert.equal(checkPlan(start.plan).length, 0);
        const slots = new Set([...start.plan.fixtures, ...start.plan.cabinets].map((x) => x.slot).filter((k): k is string => /\.(range|sink|fridge|tall)/.test(k ?? "")));
        for (const slot of slots) {
          for (const dir of [-1, 1] as const) {
            let e: PlanEdits = start.dropped ? { waterfall } : { rangeIn, waterfall };
            for (let n = 0; n < 3; n++) {
              const next = tryMove(layoutId, walls, 9, e, slot, dir);
              if (!next) break;
              const { plan, dropped } = planWithEdits(layoutId, walls, 9, next);
              assert.ok(!dropped, `${layoutId} ${slot} offered a move that does not hold`);
              const t = plan.totals;
              assert.ok(Math.abs(t.baseRunIn + t.tallRunIn + t.applianceRunIn + t.cornerRunIn + t.stoneRunIn - floorRunIn(plan)) < 0.02);
              // The same edits on every other wall length must still draw a clean room.
              for (const g of [0, 0.5, 1]) {
                const w2 = Object.fromEntries(specs.map((s) => [s.key, Math.round(s.minIn + (s.maxIn - s.minIn) * g)]));
                assert.equal(checkPlan(planWithEdits(layoutId, w2, 9, next).plan).length, 0);
              }
              e = next;
              moved++;
            }
          }
        }
      }
    }
  }
}
assert.ok(moved > 100);
console.log(`PASS: ${moved} moves along the wall, all buildable, and safe to carry to other wall lengths`);
