import React from "react";
import { BACK_WALL_Z, WALL_SPECS, fixtureExtents, formatFeetInches, type PlannedRoom, type WallKey } from "@/engine/kitchen-planner";
import { roomFor } from "../room";

/**
 * The kitchen as a floor plan, drawn like a cabinet shop drawing. It is the Plan view, and it is
 * what a browser without 3D shows. Sizes are inches.
 */
export function PlanDrawing({ plan, measured, selected, onPick }: { plan: PlannedRoom; measured: Partial<Record<WallKey, number>>; selected: string | null; onPick?: (slot: string | null) => void }) {
  const r = roomFor(plan);
  const pad = 34;
  const depth = Math.min(r.z1, Math.max(...plan.cabinets.map((c) => c.zIn), ...plan.fixtures.map((f) => f.zIn)) + 44);
  const vb = `${r.x0 - pad} ${r.z0 - pad} ${r.x1 - r.x0 + pad * 2} ${depth - r.z0 + pad + 14}`;
  const at = (x: number, z: number, rot = 0) => `translate(${x} ${z}) rotate(${-rot})`;
  const base = plan.cabinets.filter((c) => !(c.yIn ?? 0));
  const upper = plan.cabinets.filter((c) => (c.yIn ?? 0) > 0);
  // Outside what a layout can draw, the line is shorter or longer than the wall, so it says so.
  const label = (k: WallKey, drawn: number) => ((measured[k] ?? drawn) === drawn ? formatFeetInches(drawn) : `${formatFeetInches(drawn)} drawn`);

  const dims: Array<{ x1: number; y1: number; x2: number; y2: number; text: string }> = [];
  for (const s of WALL_SPECS[plan.layoutId]) {
    const v = plan.walls[s.key];
    if (s.key === "back" || s.key === "length") dims.push({ x1: -v / 2, y1: BACK_WALL_Z - 18, x2: v / 2, y2: BACK_WALL_Z - 18, text: label(s.key, v) });
    else if (s.key === "side") dims.push({ x1: r.x1 + 18, y1: BACK_WALL_Z, x2: r.x1 + 18, y2: BACK_WALL_Z + v, text: label(s.key, v) });
    else if (plan.island) dims.push({ x1: -v / 2, y1: plan.island.z1 + 22, x2: v / 2, y2: plan.island.z1 + 22, text: label(s.key, v) });
  }

  return (
    <svg className="cs-plan" viewBox={vb} role="img" aria-label={`Floor plan. ${dims.map((d) => d.text).join(", ")}.`} onClick={() => onPick?.(null)}>
      <path className="cs-plan-wall" d={`M ${r.x0} ${depth} V ${r.z0} H ${r.x1} V ${depth}`} />
      {base.map((c) => {
        const d = c.depthIn ?? 24;
        const x = c.widthIn / 2;
        const back = -d / 2 - (c.counterBackExtraIn ?? 0);
        const on = selected !== null && c.slot === selected;
        return (
          <g key={c.id} transform={at(c.xIn, c.zIn, c.rotYDeg)} className={`cs-plan-cab${on ? " is-on" : ""}`} onClick={(e) => { e.stopPropagation(); onPick?.(c.slot ?? null); }}>
            <rect x={-x} y={back} width={c.widthIn} height={d / 2 + 0.75 - back} />
            {(c.type === "tall" || c.type === "linen_tower") && <path d={`M ${-x} ${-d / 2} L ${x} ${d / 2} M ${x} ${-d / 2} L ${-x} ${d / 2}`} />}
            {c.widthIn >= 12 && c.type !== "sink_base" && c.type !== "counter_span" && c.type !== "tall" && c.type !== "linen_tower" && (
              <text transform={`rotate(${c.rotYDeg === 180 ? 180 : 0})`} y={c.rotYDeg === 180 ? 12 - d / 2 : d / 2 - 4} textAnchor="middle">{Math.round(c.widthIn)}</text>
            )}
          </g>
        );
      })}
      {plan.fixtures.map((f, i) => {
        const e = fixtureExtents(f, plan.ceilingIn);
        if (["hood", "mirror", "plant-counter", "fruit-bowl"].includes(f.kind)) return null;
        const w = e.x1 - e.x0;
        const h = e.z1 - e.z0;
        const on = selected !== null && f.slot === selected;
        const flip = f.rotYDeg === 180 ? 180 : 0;
        return (
          <g key={i} transform={at(f.xIn, f.zIn, f.rotYDeg ?? 0)} className={`cs-plan-fx${on ? " is-on" : ""}`} onClick={(ev) => { ev.stopPropagation(); onPick?.(f.slot ?? null); }}>
            {f.kind === "stool" ? <circle r="7.5" /> : <rect x={e.x0} y={e.z0} width={w} height={Math.min(h, 26)} rx={f.kind === "sink" ? 2.5 : 0} />}
            {f.kind === "range" && [-1, 1].flatMap((a) => [8, 18].map((z) => <circle key={`${a}${z}`} cx={a * w * 0.26} cy={z} r="3.6" />))}
            {f.kind === "fridge" && <text transform={`translate(0 ${flip ? 12 : 15}) rotate(${flip})`} textAnchor="middle">REF</text>}
            {f.kind === "dishwasher" && <text transform={`translate(0 ${flip ? 12 : 15}) rotate(${flip})`} textAnchor="middle">DW</text>}
          </g>
        );
      })}
      {upper.map((c) => {
        const d = c.depthIn ?? 12;
        return <rect key={c.id} className="cs-plan-upper" transform={at(c.xIn, c.zIn, c.rotYDeg)} x={-c.widthIn / 2} y={-d / 2} width={c.widthIn} height={d} />;
      })}
      {dims.map((d, i) => {
        const vertical = d.x1 === d.x2;
        const mx = (d.x1 + d.x2) / 2;
        const my = (d.y1 + d.y2) / 2;
        const t = 4;
        return (
          <g key={i} className="cs-plan-dim">
            <path d={`M ${d.x1} ${d.y1} L ${d.x2} ${d.y2}` + [[d.x1, d.y1], [d.x2, d.y2]].map(([x, y]) => ` M ${x - t} ${y + t} L ${x + t} ${y - t}`).join("")} />
            <text transform={`translate(${mx} ${my}) rotate(${vertical ? 90 : 0})`} y={-4} textAnchor="middle">{d.text}</text>
          </g>
        );
      })}
    </svg>
  );
}
