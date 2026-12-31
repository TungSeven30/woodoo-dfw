"use client";

import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  COLLECTIONS,
  COLLECTION_LIST,
  FINISHES,
  FINISH_ORDER,
  SITE_CONFIG,
  isValidFinishForCollection,
  type CeilingHeightFt,
  type CollectionSlug,
  type FinishSlug,
  type LayoutId,
} from "@/config/site";
import { LAYOUT_ORDER, ROOM_LAYOUTS } from "@/config/layouts";
import { estimatePrice } from "@/config/pricing";
import { WALL_SPECS, formatFeetInches, resolveWalls, summarizePlan, wallsOutOfRange, type WallKey } from "@/engine/kitchen-planner";
import { markConfiguratorUsed, trackEvent } from "@/lib/analytics";
import {
  COUNTERS, FLOORS, LIGHTS, LOOKS, PULLS, SPLASHES, WALLS,
  activeLook, applyLook, designFromParams, designToParams, finishLine, planDesign, withDoor,
  type StudioDesign, type Swatch,
} from "@/studio/design";
import { describeSlot, listPieces, moveOptions, rangeFits } from "@/studio/describe";
import { Stage, type StageHandle, type StageView } from "@/studio/ui/Stage";
import { WallInput } from "@/studio/ui/WallInput";
import { getSavedSnapshot, parseSaved, subscribeSaved, writeSaved, type SavedDesign } from "@/studio/ui/saved";
import "@/studio/ui/studio.css";

// Download names follow the brand setting, so a rename needs no code change.
const FILE_PREFIX = SITE_CONFIG.BRAND_NAME.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/* ------------------------------------------------------------------ undo */

interface History {
  past: StudioDesign[];
  now: StudioDesign;
  future: StudioDesign[];
  /** What the last change was. A slider drag is one step, not forty. */
  tag: string;
}
type Step = { type: "set"; next: (d: StudioDesign) => StudioDesign; tag: string } | { type: "undo" } | { type: "redo" };

function reduce(h: History, s: Step): History {
  if (s.type === "undo") {
    const prev = h.past[h.past.length - 1];
    return prev ? { past: h.past.slice(0, -1), now: prev, future: [h.now, ...h.future], tag: "" } : h;
  }
  if (s.type === "redo") {
    const next = h.future[0];
    return next ? { past: [...h.past, h.now], now: next, future: h.future.slice(1), tag: "" } : h;
  }
  const now = s.next(h.now);
  if (JSON.stringify(now) === JSON.stringify(h.now)) return h;
  const same = s.tag.startsWith("wall:") && s.tag === h.tag;
  return { past: same ? h.past : [...h.past, h.now].slice(-60), now, future: [], tag: s.tag };
}

type Tab = "looks" | "room" | "cabinets" | "surfaces" | "yours";
const TABS: Array<{ id: Tab; name: string }> = [
  { id: "looks", name: "Looks" },
  { id: "room", name: "Room" },
  { id: "cabinets", name: "Cabinets" },
  { id: "surfaces", name: "Surfaces" },
  { id: "yours", name: "Summary" },
];

export function ComposeStudio() {
  const params = useSearchParams();
  const [h, dispatch] = useReducer(reduce, null, (): History => ({ past: [], now: designFromParams((k) => params.get(k)), future: [], tag: "" }));
  const d = h.now;
  const stage = useRef<StageHandle | null>(null);
  const panel = useRef<HTMLDivElement | null>(null);
  const [tab, setTab] = useState<Tab>("looks");
  const [view, setView] = useState<StageView>("room");
  const [picked, setPicked] = useState<string | null>(null);
  const [mode, setMode] = useState<"3d" | "plan-only" | "starting">("starting");
  // Undo and redo replace the wall boxes too, so rejected text does not outlive the change.
  const [wallEpoch, setWallEpoch] = useState(0);
  const [wallErrors, setWallErrors] = useState<Partial<Record<WallKey, string>>>({});
  const [shownErrors, setShownErrors] = useState<Partial<Record<WallKey, boolean>>>({});
  const [toast, setToast] = useState("");
  const [live, setLive] = useState("");
  const [shot, setShot] = useState<{ progress: number; url?: string; blob?: Blob } | null>(null);
  const [exporting, setExporting] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const savedRaw = useSyncExternalStore(subscribeSaved, getSavedSnapshot, () => "[]");
  const saved = useMemo(() => parseSaved(savedRaw), [savedRaw]);

  const walls = useMemo(() => resolveWalls(d.layout, d.measured), [d.layout, d.measured]);
  const outside = useMemo(() => wallsOutOfRange(d.layout, d.measured), [d.layout, d.measured]);
  const { plan, dropped } = useMemo(() => planDesign(d), [d]);
  const sched = useMemo(() => summarizePlan(plan), [plan]);
  const piece = useMemo(() => describeSlot(plan, d, picked), [plan, d, picked]);
  const moves = useMemo(() => (piece?.movable ? moveOptions(plan, d, piece.slot) : null), [plan, d, piece]);
  // A price for a room the studio could not draw at its real size would be wrong.
  const estimate = outside.length ? null : estimatePrice(plan.totals);
  const query = useMemo(() => designToParams(d).toString(), [d]);
  const look = activeLook(d);
  const isBath = ROOM_LAYOUTS[d.layout].roomType === "bath";
  const count = sched.cabinetCount + sched.stackedUpperCount;

  useEffect(() => {
    markConfiguratorUsed();
  }, []);
  // The address bar always holds this exact kitchen. Safari throws when it changes too often.
  useEffect(() => {
    const t = window.setTimeout(() => window.history.replaceState(null, "", `${window.location.pathname}?${query}`), 250);
    return () => window.clearTimeout(t);
  }, [query]);

  const set = (tag: string, next: (d: StudioDesign) => StudioDesign, say?: string) => {
    dispatch({ type: "set", next, tag });
    if (say) setLive(say);
    if (!tag.startsWith("wall:")) {
      const n = next(d);
      trackEvent("configurator_change", { source: "compose", change: tag, layout: n.layout, collection: n.door, finish: n.base, ceiling: n.ceiling });
    }
  };
  const flash = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((t) => (t === msg ? "" : t)), 4500);
  };
  const step = useCallback((type: "undo" | "redo") => {
    dispatch({ type });
    setWallEpoch((n) => n + 1);
    setWallErrors({});
    setShownErrors({});
    setLive(type === "undo" ? "Undone." : "Redone.");
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) setPicked(null);
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z") return;
      if ((e.target as HTMLElement | null)?.closest?.("input[type=text]")) return;
      e.preventDefault();
      step(e.shiftKey ? "redo" : "undo");
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [step]);

  const open = (t: Tab) => {
    setTab(t);
    setPicked(null);
    panel.current?.scrollTo?.({ top: 0 });
  };
  const pick = (slot: string | null) => {
    setPicked(slot);
    if (slot) panel.current?.scrollTo?.({ top: 0 });
  };

  /** From the list, focus follows the piece in and out, so a keyboard never loses its place. */
  const pickFromList = (slot: string) => {
    pick(slot);
    window.setTimeout(() => document.getElementById("cs-piece-title")?.focus(), 30);
  };
  const closePiece = () => {
    setPicked(null);
    window.setTimeout(() => (document.getElementById("compose-piece") ?? document.getElementById(`cs-tab-${tab}`))?.focus({ preventScroll: true }), 30);
  };

  /** Stops an action while a wall box holds something unreadable, and takes the visitor to it. */
  const wallsReady = (): boolean => {
    const bad = WALL_SPECS[d.layout].find((s) => wallErrors[s.key]);
    if (!bad) return true;
    setPicked(null);
    setTab("room");
    setShownErrors((m) => ({ ...m, [bad.key]: true }));
    window.setTimeout(() => document.getElementById(`compose-wall-${bad.key}-ft`)?.focus(), 60);
    return false;
  };

  const save = (blob: Blob, name: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  };
  const handleShare = async () => {
    if (!wallsReady()) return;
    const url = `${window.location.origin}/compose?${query}`;
    trackEvent("configurator_share", { layout: d.layout, collection: d.door, finish: d.base, ceiling: d.ceiling });
    const nav = navigator as Navigator & { share?: (s: ShareData) => Promise<void> };
    if (nav.share && window.matchMedia?.("(pointer: coarse)").matches) {
      try {
        await nav.share({ title: `${ROOM_LAYOUTS[d.layout].name} · ${SITE_CONFIG.BRAND_NAME}`, url });
        return;
      } catch (e) {
        if ((e as Error)?.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      flash("Link copied. Anyone with it sees this exact kitchen.");
    } catch {
      flash("The link is in your address bar.");
    }
  };
  const handleSave = () => {
    if (!wallsReady()) return;
    const size = WALL_SPECS[d.layout].map((w) => formatFeetInches(d.measured[w.key] ?? walls[w.key])).join(" × ");
    const entry: SavedDesign = { name: `${ROOM_LAYOUTS[d.layout].shortName}, ${size}`, query, finish: d.base, at: Date.now() };
    writeSaved([entry, ...saved.filter((s) => s.query !== query)].slice(0, 6));
    trackEvent("configurator_save", { layout: d.layout, collection: d.door, finish: d.base, ceiling: d.ceiling });
    flash("Saved on this device.");
  };
  const handlePhoto = async () => {
    if (mode !== "3d" || shot) return;
    if (view === "plan") setView("room");
    setPicked(null);
    trackEvent("configurator_photo", { layout: d.layout, collection: d.door, finish: d.base });
    const ctl = new AbortController();
    abort.current = ctl;
    setShot({ progress: 0 });
    const blob = await stage.current?.photograph((progress) => setShot((s) => (s ? { ...s, progress } : s)), ctl.signal).catch(() => null);
    if (ctl.signal.aborted) return;
    if (!blob) {
      setShot(null);
      flash("The photo did not finish. Try again.");
      return;
    }
    setShot({ progress: 1, blob, url: URL.createObjectURL(blob) });
  };
  const closeShot = () => {
    abort.current?.abort();
    if (shot?.url) URL.revokeObjectURL(shot.url);
    setShot(null);
  };
  const photoName = `${FILE_PREFIX}-${d.layout}-${d.base}.jpg`;
  const sharePhoto = async () => {
    if (!shot?.blob) return;
    const file = new File([shot.blob], photoName, { type: "image/jpeg" });
    const nav = navigator as Navigator & { canShare?: (s: ShareData) => boolean };
    if (nav.canShare?.({ files: [file] })) await nav.share({ files: [file], title: SITE_CONFIG.BRAND_NAME }).catch(() => undefined);
    else save(shot.blob, photoName);
  };
  const handleModel = async () => {
    setExporting(true);
    try {
      const blob = await stage.current?.exportGlb();
      if (blob) {
        save(blob, `${FILE_PREFIX}-${d.layout}-${d.door}-${d.base}.glb`);
        flash("3D model downloaded (.glb).");
      } else flash("The 3D model needs a browser with 3D graphics.");
    } catch {
      flash("The 3D model did not finish. Try again.");
    } finally {
      setExporting(false);
    }
  };

  const finishes = FINISH_ORDER.filter((f) => isValidFinishForCollection(d.door, f));
  const quote = (id: string, href: string, label: string, primary: boolean) => (
    <Link
      href={href}
      id={id}
      className={`btn ${primary ? "btn-primary " : ""}cs-btn`}
      onClick={(e) => {
        if (!wallsReady()) return e.preventDefault();
        trackEvent("cta_click", { cta: id, layout: d.layout, collection: d.door, finish: d.base, ceiling: d.ceiling });
      }}
    >
      {label}
    </Link>
  );

  return (
    <div className="cs">
      <div className="cs-stage">
        <Stage ref={stage} design={d} plan={plan} view={view} selected={picked} label={piece ? `${piece.title}, ${piece.size.split(",")[0]}` : null} onPick={pick} onMode={setMode} />

        <div className="cs-top">
          <div className="cs-pill" role="group" aria-label="History">
            <button type="button" className="cs-ico" aria-label="Undo" disabled={!h.past.length} onClick={() => step("undo")}>
              <Icon d="M8 5 4 9l4 4M4 9h9a5 5 0 0 1 0 10h-3" />
            </button>
            <button type="button" className="cs-ico" aria-label="Redo" disabled={!h.future.length} onClick={() => step("redo")}>
              <Icon d="m16 5 4 4-4 4M20 9h-9a5 5 0 0 0 0 10h3" />
            </button>
          </div>
          {mode !== "plan-only" && (
            <button type="button" id="compose-photo-btn" className="cs-shoot" disabled={mode !== "3d" || Boolean(shot)} onClick={() => void handlePhoto()}>
              <Icon d="M4 8h3l1.6-2.4h6.8L17 8h3v11H4zM12 16.6a3.4 3.4 0 1 0 0-6.8 3.4 3.4 0 0 0 0 6.8" />
              Photograph
            </button>
          )}
        </div>
        {mode === "3d" && view !== "plan" && <p className="cs-concept">Concept render</p>}
        {mode === "plan-only" ? (
          <p className="cs-planonly">This browser can’t draw the 3D room, so here is your plan. Everything else works.</p>
        ) : (
          <div className="cs-views" role="group" aria-label="View">
            {([["room", "Room"], ["close", "Closer"], ["plan", "Plan"]] as const).map(([id, name]) => (
              <button key={id} type="button" className="cs-view" aria-pressed={view === id} onClick={() => setView(id)}>
                {name}
              </button>
            ))}
          </div>
        )}
      </div>

      <aside className="cs-panel" aria-label="Kitchen options">
        <h1 className="sr-only">Compose your kitchen</h1>
        <div className="cs-tabs" role="tablist" aria-label="What to change">
          {TABS.map((t, i) => (
            <button
              key={t.id}
              id={`cs-tab-${t.id}`}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              aria-controls="cs-body"
              tabIndex={tab === t.id ? 0 : -1}
              onClick={() => open(t.id)}
              onKeyDown={(e) => {
                const dir = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
                if (!dir) return;
                const n = TABS[(i + dir + TABS.length) % TABS.length].id;
                open(n);
                document.getElementById(`cs-tab-${n}`)?.focus();
              }}
            >
              {t.name}
            </button>
          ))}
        </div>

        <div className="cs-body" id="cs-body" ref={panel} role="tabpanel" aria-labelledby={`cs-tab-${tab}`}>
          {piece && (
            <section className="cs-piece" aria-label={`Selected: ${piece.title}`} onKeyDown={(e) => e.key === "Escape" && closePiece()}>
              <div className="cs-row">
                <h2 className="cs-h" id="cs-piece-title" tabIndex={-1}>{piece.title}</h2>
                <button type="button" className="cs-linkbtn" onClick={closePiece}>Done</button>
              </div>
              <p className="cs-size">{piece.size}</p>
              {piece.front && (
                <Segment
                  label="Front"
                  value={piece.front}
                  options={[["drawer", "Drawers"], ["door", "Doors"]]}
                  onChange={(v) => set("front", (x) => ({ ...x, edits: { ...x.edits, fronts: { ...x.edits.fronts, [piece.slot]: v } } }), v === "drawer" ? "Changed to drawers." : "Changed to doors.")}
                />
              )}
              {piece.range && (
                <Segment
                  label="Range width"
                  value={String(piece.range)}
                  options={[["30", "30″"], ["36", "36″"]]}
                  allowed={(v) => Number(v) === piece.range || rangeFits(d, v === "36" ? 36 : 30)}
                  onChange={(v) => set("range", (x) => ({ ...x, edits: { ...x.edits, rangeIn: v === "36" ? 36 : 30 } }), `${v} inch range.`)}
                />
              )}
              {moves && (
                <div className="cs-move" role="group" aria-label="Move along the wall">
                  {(["left", "right"] as const).map((side) => (
                    <button key={side} type="button" className="cs-choice" disabled={!moves[side]} onClick={() => { const e = moves[side]; if (e) set("move", (x) => ({ ...x, edits: e }), `Moved ${side}.`); }}>
                      <Icon d={side === "left" ? "M19 12H5m6-6-6 6 6 6" : "M5 12h14m-6-6 6 6-6 6"} />
                      Move {side}
                    </button>
                  ))}
                </div>
              )}
              {piece.range && !rangeFits(d, piece.range === 36 ? 30 : 36) && <p className="cs-note">A {piece.range === 36 ? 30 : 36}″ range does not fit with the wall and pieces as they are.</p>}
              {moves && !moves.left && !moves.right && <p className="cs-note">No other spot on this wall fits it.</p>}
              {piece.note && <p className="cs-note">{piece.note}</p>}
            </section>
          )}

          {!piece && tab === "looks" && (
            <>
              <Group title="Start with a look." q="Then change anything.">
                <div className="cs-looks">
                  {LOOKS.map((l) => (
                    <button key={l.id} type="button" className="cs-look" id={`compose-look-${l.id}`} aria-pressed={look === l.id} onClick={() => set("look", (x) => applyLook(x, l), `${l.name}. ${l.line}.`)}>
                      {/* eslint-disable-next-line @next/next/no-img-element -- small pre-sized file */}
                      <img src={`/images/studio/${l.id}.webp`} alt="" width={420} height={280} loading="lazy" />
                      <span className="cs-look-name">{l.name}</span>
                      <span className="cs-look-line">{l.line}</span>
                    </button>
                  ))}
                </div>
                <p className="cs-note">A look dresses your own room. Your measurements stay.</p>
              </Group>
              <Group title="Light.">
                <Segment label="Time of day" value={d.light} options={LIGHTS.map((l) => [l.id, l.name])} onChange={(v) => set("light", (x) => ({ ...x, light: v }), `${v} light.`)} />
              </Group>
            </>
          )}

          {!piece && tab === "room" && (
            <>
              <Group title="Room.">
                <div className="cs-cards">
                  {LAYOUT_ORDER.map((id: LayoutId) => (
                    <button
                      key={id}
                      type="button"
                      id={`compose-layout-${id}`}
                      className="cs-card"
                      aria-pressed={d.layout === id}
                      onClick={() => {
                        setWallErrors({});
                        setShownErrors({});
                        set("layout", (x) => (x.layout === id ? x : { ...x, layout: id, edits: { waterfall: x.edits.waterfall } }), `${ROOM_LAYOUTS[id].name}.`);
                      }}
                    >
                      <LayoutMark id={id} />
                      <span>{ROOM_LAYOUTS[id].shortName}</span>
                    </button>
                  ))}
                </div>
                <p className="cs-note">{ROOM_LAYOUTS[d.layout].description}</p>
              </Group>
              <Group title="Walls." q="Type your measurements.">
                {WALL_SPECS[d.layout].map((spec) => (
                  <WallInput
                    key={`${d.layout}-${spec.key}-${wallEpoch}`}
                    id={`compose-wall-${spec.key}`}
                    spec={spec}
                    measured={d.measured[spec.key] ?? walls[spec.key]}
                    drawn={walls[spec.key]}
                    error={wallErrors[spec.key]}
                    showError={Boolean(shownErrors[spec.key])}
                    onMeasure={(v) => {
                      set(`wall:${spec.key}`, (x) => ({ ...x, measured: { ...x.measured, [spec.key]: v } }));
                      setWallErrors((m) => ({ ...m, [spec.key]: undefined }));
                      setShownErrors((m) => ({ ...m, [spec.key]: false }));
                    }}
                    onError={(msg, keep) => {
                      set(`wall:${spec.key}`, (x) => ({ ...x, measured: { ...x.measured, [spec.key]: keep } }));
                      setWallErrors((m) => ({ ...m, [spec.key]: msg }));
                    }}
                    onLeave={() => setShownErrors((m) => ({ ...m, [spec.key]: true }))}
                  />
                ))}
                <p className="cs-note">Cabinets refit in 3″ steps as you type, with fillers against the walls.</p>
                {dropped && <p className="cs-note is-strong">A cabinet you moved does not fit this size, so it is back in its usual place.</p>}
              </Group>
              <Group title="Ceiling." q="Wall cabinets stack to fit.">
                <Segment label="Ceiling height" value={String(d.ceiling)} options={[["8", "8 ft"], ["9", "9 ft"], ["10", "10 ft"]]} idPrefix="compose-ceiling-" onChange={(v) => set("ceiling", (x) => ({ ...x, ceiling: Number(v) as CeilingHeightFt }), `${v} foot ceiling.`)} />
              </Group>
            </>
          )}

          {!piece && tab === "cabinets" && (
            <>
              <Group title="Door.">
                <div className="cs-cards">
                  {COLLECTION_LIST.map((c) => (
                    <button key={c.slug} type="button" id={`compose-collection-${c.slug}`} className="cs-card" aria-pressed={d.door === c.slug} onClick={() => set("door", (x) => withDoor(x, c.slug), `${c.name} doors.`)}>
                      <DoorMark slug={c.slug} />
                      <span>{c.name}</span>
                    </button>
                  ))}
                </div>
              </Group>
              <FinishPicker id="finish" title={d.layout === "vanity" ? "Finish." : "Base and tall cabinets."} value={d.base} list={finishes} onPick={(f) => set("base", (x) => ({ ...x, base: f }), FINISHES[f].name)} />
              {d.layout !== "vanity" && <FinishPicker id="upper" title="Wall cabinets." value={d.upper} list={finishes} onPick={(f) => set("upper", (x) => ({ ...x, upper: f }), FINISHES[f].name)} />}
              {d.layout === "island" && <FinishPicker id="island" title="Island." value={d.island} list={finishes} onPick={(f) => set("island", (x) => ({ ...x, island: f }), FINISHES[f].name)} />}
              {!isBath && (
                <Group title="Refrigerator and dishwasher.">
                  <Segment label="Appliance fronts" value={d.appliances} options={[["steel", "Steel"], ["panel", "Behind doors"]]} onChange={(v) => set("appliances", (x) => ({ ...x, appliances: v }))} />
                </Group>
              )}
              <PiecePicker pieces={listPieces(plan, d)} onPick={pickFromList} />
            </>
          )}

          {!piece && tab === "surfaces" && (
            <>
              <SwatchPicker title="Counter." list={COUNTERS} value={d.counter} onPick={(v) => set("counter", (x) => ({ ...x, counter: v }))} />
              {d.layout === "island" && (
                <Group title="Island ends.">
                  <Segment label="Island ends" value={d.edits.waterfall ? "stone" : "cabinet"} options={[["stone", "Stone to the floor"], ["cabinet", "Cabinet panel"]]} onChange={(v) => set("waterfall", (x) => ({ ...x, edits: { ...x.edits, waterfall: v === "stone" } }))} />
                </Group>
              )}
              <SwatchPicker title="Backsplash." list={SPLASHES.map((s) => (s.id === "slab" ? { ...s, image: COUNTERS.find((c) => c.id === d.counter)?.image } : s))} value={d.splash} onPick={(v) => set("splash", (x) => ({ ...x, splash: v }))} />
              <SwatchPicker title="Pulls." list={PULLS} value={d.pull} onPick={(v) => set("pull", (x) => ({ ...x, pull: v }))} />
              <SwatchPicker title="Floor." list={FLOORS} value={d.floor} onPick={(v) => set("floor", (x) => ({ ...x, floor: v }))} />
              <SwatchPicker title="Walls." list={WALLS} value={d.wall} onPick={(v) => set("wall", (x) => ({ ...x, wall: v }))} />
              <p className="cs-note">We make the cabinets. Counters, tile, floors and appliances are here so you can see the whole room.</p>
            </>
          )}

          {!piece && tab === "yours" && (
            <section className="cs-sum" aria-label="Your kitchen">
              <h2 className="cs-h">{ROOM_LAYOUTS[d.layout].shortName}, {d.ceiling} ft ceiling.</h2>
              <p className="cs-sumline">{COLLECTIONS[d.door].name} doors in {finishLine(d)}.</p>
              <dl className="cs-figures">
                <div><dt>Cabinets</dt><dd>{count}</dd></div>
                <div><dt>Base cabinets</dt><dd>{formatFeetInches(plan.totals.baseRunIn)}</dd></div>
                <div>
                  <dt>{plan.totals.wallRunIn > 0 ? "Wall cabinets" : "Counter"}</dt>
                  <dd>{plan.totals.wallRunIn > 0 ? formatFeetInches(plan.totals.wallRunIn) : `${plan.totals.counterSqFt} sq ft`}</dd>
                </div>
              </dl>
              {outside.length > 0 && (
                <p className="cs-note is-strong">
                  Counts are for the size drawn. We work out your {outside.map((o) => `${formatFeetInches(o.measuredIn)} ${o.spec.label.toLowerCase()}`).join(" and ")} by hand.
                </p>
              )}
              {estimate ? (
                <p className="cs-estimate">
                  ${estimate.low.toLocaleString("en-US")} to ${estimate.high.toLocaleString("en-US")} <span className="cs-q">estimate, cabinets only</span>
                </p>
              ) : (
                <p className="cs-note">Priced from this exact list once a person checks your measurements.</p>
              )}
              <details className="cs-details">
                <summary><span>Cabinet list</span><span className="cs-q">{count} cabinets</span></summary>
                <ul>
                  {sched.items.map((item) => (
                    <li key={`${item.code}-${item.role}-${item.dimensionsLabel}`}>
                      <span className="cs-code">{item.quantity}× {item.code}</span>
                      <span>{item.role} · {item.dimensionsLabel}</span>
                    </li>
                  ))}
                  {sched.moldingRuns > 0 && <li><span className="cs-code">Crown</span><span>3″ molding for {d.ceiling} ft</span></li>}
                  {plan.totals.cornerCount > 0 && <li><span className="cs-code">{plan.totals.cornerCount}× Corner</span><span>Counter only here. Corner cabinet chosen with you, not in the count.</span></li>}
                  {sched.appliances.map((a) => <li key={a}><span className="cs-code">Opening</span><span>{a.replace(/ opening/, "")}</span></li>)}
                </ul>
                <p className="cs-note">Box sizes follow standard frameless proportions. A person checks every cabinet, filler and panel before you get a price.</p>
              </details>
              <div className="cs-tools">
                <button type="button" id="compose-share-btn" className="cs-choice" onClick={() => void handleShare()}>Share link</button>
                <button type="button" id="compose-save-btn" className="cs-choice" onClick={handleSave}>Save here</button>
                <button type="button" id="compose-image-btn" className="cs-choice" disabled={mode !== "3d" || Boolean(shot)} onClick={() => void handlePhoto()}>Photograph</button>
                <button type="button" id="compose-ar-export" className="cs-choice" disabled={exporting || mode !== "3d"} onClick={() => void handleModel()}>{exporting ? "Preparing" : "3D model"}</button>
              </div>
              {quote("compose-send-plan", `/trade/send-a-plan?${query}&from=compose`, "Send it with a plan", false)}
              {saved.length > 0 && (
                <div className="cs-saved">
                  <h3 className="cs-savedh">Saved on this device</h3>
                  <ul>
                    {saved.map((s) => (
                      <li key={s.query}>
                        <a href={`/compose?${s.query}`}>
                          <span className="cs-dot" style={{ backgroundColor: FINISHES[s.finish as FinishSlug]?.swatchHex ?? "#ccc" }} aria-hidden="true" />
                          {s.name}
                        </a>
                        <button type="button" className="cs-linkbtn" aria-label={`Remove ${s.name}`} onClick={() => writeSaved(saved.filter((x) => x.query !== s.query))}>Remove</button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          )}
        </div>

        <div className="cs-bar">
          <button type="button" className="cs-barinfo" onClick={() => open("yours")}>
            <strong>{count} cabinets</strong>
            <span>{ROOM_LAYOUTS[d.layout].shortName}, {WALL_SPECS[d.layout].map((w) => formatFeetInches(d.measured[w.key] ?? walls[w.key])).join(" × ")}</span>
          </button>
          {quote("compose-get-quoted", `/quote?${query}&from=compose`, "Get a quote", true)}
        </div>
      </aside>

      {toast && <p role="status" className="cs-toast">{toast}</p>}
      <div className="sr-only" aria-live="polite" aria-atomic="true">{live}</div>
      {shot && !shot.url && (
        <div className="cs-shooting" role="status">
          <span>Taking the photo, {Math.round(shot.progress * 100)}%</span>
          <button type="button" className="cs-linkbtn" onClick={closeShot}>Cancel</button>
        </div>
      )}
      {shot?.url && (
        <PhotoDialog url={shot.url} onClose={closeShot} onSave={() => shot.blob && save(shot.blob, photoName)} onShare={() => void sharePhoto()} />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ parts */

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

function Group({ title, q, children }: { title: string; q?: string; children: React.ReactNode }) {
  return (
    <section className="cs-group">
      <h2 className="cs-h">{title} {q && <span className="cs-q">{q}</span>}</h2>
      {children}
    </section>
  );
}

/** Tapping the room, as a list: for a keyboard, a screen reader, or a small target. */
function PiecePicker({ pieces, onPick }: { pieces: Array<{ slot: string; name: string }>; onPick: (slot: string) => void }) {
  const [slot, setSlot] = useState("");
  const now = pieces.some((p) => p.slot === slot) ? slot : (pieces[0]?.slot ?? "");
  return (
    <Group title="One piece at a time.">
      <div className="cs-pick">
        <select id="compose-piece" aria-label="Cabinet or appliance" value={now} onChange={(e) => setSlot(e.target.value)}>
          {pieces.map((p) => <option key={p.slot} value={p.slot}>{p.name}</option>)}
        </select>
        <button type="button" id="compose-piece-open" className="cs-choice" disabled={!now} onClick={() => onPick(now)}>Change it</button>
      </div>
    </Group>
  );
}

function Segment<T extends string>({ label, value, options, onChange, idPrefix, allowed }: { label: string; value: T; options: ReadonlyArray<readonly [T, string]>; onChange: (v: T) => void; idPrefix?: string; allowed?: (v: T) => boolean }) {
  return (
    <div className="cs-segment" role="group" aria-label={label}>
      {options.map(([id, name]) => (
        <button key={id} type="button" id={idPrefix ? `${idPrefix}${id}` : undefined} aria-pressed={value === id} disabled={allowed ? !allowed(id) : false} onClick={() => onChange(id)}>{name}</button>
      ))}
    </div>
  );
}

function SwatchPicker<T extends string>({ title, list, value, onPick }: { title: string; list: Swatch<T>[]; value: T; onPick: (v: T) => void }) {
  return (
    <Group title={title}>
      <div className="cs-swatches" role="group" aria-label={title.replace(".", "")}>
        {list.map((s) => (
          <button key={s.id} type="button" className="cs-swatch" aria-pressed={value === s.id} onClick={() => onPick(s.id)}>
            <span className="cs-chip" style={{ backgroundColor: s.hex, backgroundImage: s.image ? `url(${s.image})` : undefined }} />
            {s.name}
          </button>
        ))}
      </div>
    </Group>
  );
}

function FinishPicker({ id, title, value, list, onPick }: { id: string; title: string; value: FinishSlug; list: FinishSlug[]; onPick: (f: FinishSlug) => void }) {
  return (
    <Group title={title}>
      <div className="cs-swatches" role="group" aria-label={title.replace(".", "")}>
        {list.map((f) => (
          <button key={f} type="button" id={`compose-${id}-${f}`} className="cs-swatch" aria-pressed={value === f} onClick={() => onPick(f)}>
            <span className="cs-chip" style={{ backgroundColor: FINISHES[f].swatchHex, backgroundImage: FINISH_IMAGE[f] ? `url(${FINISH_IMAGE[f]})` : undefined }} />
            {FINISHES[f].name}
          </button>
        ))}
      </div>
    </Group>
  );
}
const FINISH_IMAGE: Partial<Record<FinishSlug, string>> = {
  "premium-oak": "/textures/studio/oak.webp",
  "ivory-oak": "/textures/studio/ivory.webp",
  "classic-walnut": "/textures/studio/walnut.webp",
};

/** The layout from above: walls as a line, cabinets as blocks. */
function LayoutMark({ id }: { id: LayoutId }) {
  const blocks: Record<LayoutId, string> = {
    "l-shape": "M5 5h30v8H5zM27 13h8v14h-8z",
    galley: "M5 5h30v8H5zM5 21h30v8H5z",
    island: "M5 5h30v8H5zM11 20h18v8H11z",
    vanity: "M9 5h22v7H9zM5 5h4v7H5z",
    "u-shape": "M5 5h30v8H5zM5 13h8v15H5zM27 13h8v15h-8z",
  };
  return (
    <svg viewBox="0 0 40 34" width="40" height="34" aria-hidden="true">
      <path d="M3 31V3h34v28" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <path d={blocks[id]} fill="currentColor" fillOpacity="0.16" stroke="currentColor" strokeWidth="1" />
    </svg>
  );
}

function DoorMark({ slug }: { slug: CollectionSlug }) {
  const w = slug === "traditional-shaker" ? 5.5 : slug === "slim-shaker" ? 2.2 : 0;
  return (
    <svg viewBox="0 0 28 34" width="28" height="34" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true">
      <rect x="3" y="2" width="22" height="30" />
      {w > 0 && <rect x={3 + w} y={2 + w} width={22 - 2 * w} height={30 - 2 * w} />}
    </svg>
  );
}

function PhotoDialog({ url, onClose, onSave, onShare }: { url: string; onClose: () => void; onSave: () => void; onShare: () => void }) {
  const ref = useRef<HTMLDialogElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (el && !el.open) el.showModal();
  }, []);
  return (
    <dialog ref={ref} className="cs-photo" aria-label="Your photo" onClose={onClose} onClick={(e) => e.target === ref.current && ref.current?.close()}>
      {/* eslint-disable-next-line @next/next/no-img-element -- made in the browser a moment ago */}
      <img src={url} alt="Your kitchen, photographed" />
      <div className="cs-photobar">
        <button type="button" className="btn btn-primary" onClick={onSave}>Download</button>
        <button type="button" className="btn" onClick={onShare}>Share</button>
        <button type="button" className="btn" onClick={() => ref.current?.close()}>Back to the studio</button>
      </div>
    </dialog>
  );
}
