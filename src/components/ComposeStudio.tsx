"use client";

import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  COLLECTIONS,
  COLLECTION_LIST,
  CeilingHeightFt,
  CollectionSlug,
  FINISHES,
  FINISH_ORDER,
  FinishSlug,
  LayoutId,
  SITE_CONFIG,
  isValidFinishForCollection,
  resolveFinishForCollection,
} from "@/config/site";
import { LAYOUT_ORDER, ROOM_LAYOUTS } from "@/config/layouts";
import {
  WALL_SPECS,
  formatFeetInches,
  measuredFromParams,
  parseWallEntry,
  planRoom,
  resolveWalls,
  summarizePlan,
  wallsOutOfRange,
  wallsToParams,
  type WallKey,
  type WallSizes,
  type WallSpec,
} from "@/engine/kitchen-planner";
import { estimatePrice } from "@/config/pricing";
import type { StudioCanvasHandle } from "./StudioCanvas";
import type { StudioViewMode } from "@/engine/studio-engine";
import { markConfiguratorUsed, trackEvent } from "@/lib/analytics";

// Download names follow the brand setting, so a rename needs no code change.
const FILE_PREFIX = SITE_CONFIG.BRAND_NAME.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const StudioCanvas = dynamic(
  () => import("./StudioCanvas").then((m) => m.StudioCanvas),
  {
    ssr: false,
    loading: () => (
      <div
        style={{
          width: "100%",
          height: "100%",
          minHeight: "62vh",
          display: "grid",
          placeItems: "center",
          background: "#ebe6de",
          color: "#6f675e",
        }}
      >
        <span style={{ fontSize: "0.95rem" }}>Loading the studio…</span>
      </div>
    ),
  }
);

function parseLayout(raw: string | null): LayoutId {
  if (raw && raw in ROOM_LAYOUTS) return raw as LayoutId;
  return "l-shape";
}

function parseCollection(raw: string | null): CollectionSlug {
  if (raw && raw in COLLECTIONS) return raw as CollectionSlug;
  return "traditional-shaker";
}

function parseFinish(raw: string | null, col: CollectionSlug): FinishSlug {
  if (raw && raw in FINISHES) {
    return resolveFinishForCollection(col, raw as FinishSlug);
  }
  return COLLECTIONS[col].defaultFinish;
}

function parseCeiling(raw: string | null): CeilingHeightFt {
  if (raw === "8" || raw === "9" || raw === "10") return Number(raw) as CeilingHeightFt;
  return 9;
}

export function ComposeStudio() {
  const searchParams = useSearchParams();
  const canvasRef = useRef<StudioCanvasHandle | null>(null);

  const initialCol = parseCollection(searchParams.get("collection"));
  const [layout, setLayout] = useState<LayoutId>(() => parseLayout(searchParams.get("layout")));
  const [collection, setCollection] = useState<CollectionSlug>(() => initialCol);
  const [finish, setFinish] = useState<FinishSlug>(() =>
    parseFinish(searchParams.get("finish"), initialCol)
  );
  const [ceiling, setCeiling] = useState<CeilingHeightFt>(() =>
    parseCeiling(searchParams.get("ceiling"))
  );
  // What the visitor measured, exactly. `walls` is what the studio can draw of it.
  const [measured, setMeasured] = useState<WallSizes>(() =>
    measuredFromParams(parseLayout(searchParams.get("layout")), (k) => searchParams.get(k))
  );
  const [wallErrors, setWallErrors] = useState<Partial<Record<WallKey, string>>>({});
  const [shownErrors, setShownErrors] = useState<Partial<Record<WallKey, boolean>>>({});
  const walls = useMemo(() => resolveWalls(layout, measured), [layout, measured]);
  const outside = useMemo(() => wallsOutOfRange(layout, measured), [layout, measured]);
  const [view, setView] = useState<StudioViewMode>("perspective");
  const savedRaw = useSyncExternalStore(subscribeSaved, getSavedSnapshot, () => "[]");
  const saved = useMemo(() => parseSaved(savedRaw), [savedRaw]);
  const setSaved = (list: SavedDesign[]) => writeSaved(list);
  // Neutral midday light by default, so the finishes read true, as in the photos.
  const [timeOfDay, setTimeOfDay] = useState<number>(0.5);
  const [savedToast, setSavedToast] = useState<string>("");
  const [liveStatus, setLiveStatus] = useState<string>("");
  const [exportingAr, setExportingAr] = useState(false);

  useEffect(() => {
    markConfiguratorUsed();
  }, []);

  const announce = (
    nextL: LayoutId,
    nextC: CollectionSlug,
    nextF: FinishSlug,
    nextCeil: CeilingHeightFt
  ) => {
    const msg = `${ROOM_LAYOUTS[nextL].name}, ${COLLECTIONS[nextC].name}, ${FINISHES[nextF].name}, ${nextCeil}-foot ceiling.`;
    setLiveStatus(msg);
    markConfiguratorUsed();
    trackEvent("configurator_change", {
      source: "compose",
      layout: nextL,
      collection: nextC,
      finish: nextF,
      ceiling: nextCeil,
    });
  };

  const shareQuery = useMemo(() => {
    const sp = new URLSearchParams({
      layout,
      collection,
      finish,
      ceiling: String(ceiling),
      ...wallsToParams(layout, { ...walls, ...measured }),
    });
    return sp.toString();
  }, [layout, collection, finish, ceiling, walls, measured]);

  // Keep browser URL cleanly in sync as user configures
  useEffect(() => {
    // Wait for a pause: Safari throws when the address changes too often, as a slider drag does.
    const t = window.setTimeout(() => {
      window.history.replaceState(null, "", `${window.location.pathname}?${shareQuery}`);
    }, 250);
    return () => window.clearTimeout(t);
  }, [shareQuery]);

  /** Stops an action while a wall box holds something unreadable, and takes the visitor to it. */
  const wallsReady = (): boolean => {
    const bad = WALL_SPECS[layout].find((s) => wallErrors[s.key]);
    if (!bad) return true;
    setShownErrors((m) => ({ ...m, [bad.key]: true }));
    document.getElementById(`compose-wall-${bad.key}-ft`)?.focus();
    return false;
  };

  const flash = (msg: string) => {
    setSavedToast(msg);
    window.setTimeout(() => setSavedToast(""), 4500);
  };

  const shareUrl = () => `${window.location.origin}/compose?${shareQuery}`;

  const handleShare = async () => {
    if (!wallsReady()) return;
    const url = shareUrl();
    const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> };
    trackEvent("configurator_share", { layout, collection, finish, ceiling });
    if (nav.share && window.matchMedia?.("(pointer: coarse)").matches) {
      try {
        await nav.share({ title: `${ROOM_LAYOUTS[layout].name} · ${SITE_CONFIG.BRAND_NAME}`, url });
        return;
      } catch {
        // cancelled: fall through to copying the link
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      flash("Link copied. Anyone with it sees this exact kitchen.");
    } catch {
      flash("The link is in your address bar.");
    }
  };

  const handleSaveHere = () => {
    if (!wallsReady()) return;
    const name = `${ROOM_LAYOUTS[layout].shortName}, ${WALL_SPECS[layout].map((w) => formatFeetInches(measured[w.key] ?? walls[w.key])).join(" × ")}`;
    const entry: SavedDesign = { name, query: shareQuery, finish, at: Date.now() };
    const next = [entry, ...saved.filter((d) => d.query !== shareQuery)].slice(0, 6);
    setSaved(next);
    trackEvent("configurator_save", { layout, collection, finish, ceiling });
    flash("Saved on this device.");
  };

  const handleDownloadImage = () => {
    const stillData = canvasRef.current?.exportStill();
    if (!stillData) return;
    const a = document.createElement("a");
    a.href = stillData;
    a.download = `${FILE_PREFIX}-${layout}-${collection}-${finish}-${ceiling}ft.png`;
    a.click();
    flash("Image downloaded.");
  };

  const handleExportAr = async () => {
    setExportingAr(true);
    try {
      const blob = await canvasRef.current?.exportGltf();
      if (blob) {
        const objUrl = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = objUrl;
        a.download = `${FILE_PREFIX}-${layout}-${collection}-${finish}.glb`;
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(objUrl), 2000);
        setSavedToast("3D model downloaded (.glb).");
      }
    } finally {
      setExportingAr(false);
    }
  };

  const quoteUrl = `/quote?${shareQuery}&from=compose`;
  const tradeQuoteUrl = `/trade/send-a-plan?${shareQuery}&from=compose`;

  const dayLabel =
    timeOfDay < 0.25 ? "Morning" : timeOfDay < 0.6 ? "Midday" : timeOfDay < 0.85 ? "Afternoon" : "Evening";

  const plan = useMemo(() => planRoom(layout, walls, ceiling), [layout, walls, ceiling]);
  const sched = useMemo(() => summarizePlan(plan), [plan]);
  // A price for a room the studio could not draw at its real size would be wrong.
  const estimate = outside.length ? null : estimatePrice(plan.totals);
  const studioConfig = useMemo(
    () => ({ mode: "configurator" as const, layout, collection, finish, ceiling, view, timeOfDay, walls }),
    [layout, collection, finish, ceiling, view, timeOfDay, walls]
  );
  const finishOptions = FINISH_ORDER.filter((fSlug) => isValidFinishForCollection(collection, fSlug));

  return (
    <div className="cs">
      {/* The room. Sticky beside the options on desktop, pinned above them on phones. */}
      <div className="cs-stage">
        <StudioCanvas
          ref={canvasRef}
          config={studioConfig}
          style={{ height: "100%", minHeight: 0 }}
          ariaLabel={`Interactive 3D view of ${ROOM_LAYOUTS[layout].name} in ${COLLECTIONS[collection].name} ${FINISHES[finish].name} for a ${ceiling}-foot ceiling. Concept render.`}
        />
        <div className="cs-views" role="group" aria-label="Camera">
          {(
            [
              { id: "perspective", label: "Room" },
              { id: "walk-around", label: "Closer" },
              { id: "plan", label: "Plan" },
            ] as const
          ).map((v) => (
            <button
              key={v.id}
              type="button"
              className="cs-view"
              aria-pressed={view === v.id}
              onClick={() => setView(v.id)}
            >
              {v.label}
            </button>
          ))}
        </div>
      </div>

      <aside className="cs-panel" aria-label="Kitchen options">
        <header className="cs-intro">
          <h1 className="cs-title">Compose your kitchen.</h1>
          <p className="cs-lede">
            Choose a room, a door and a finish. Drag the view to look around.
          </p>
        </header>

        <section className="cs-group" aria-labelledby="cs-layout">
          <h2 id="cs-layout" className="cs-h">
            Room. <span className="cs-q">Which layout are you planning?</span>
          </h2>
          <div className="cs-cards cs-cards-2">
            {LAYOUT_ORDER.map((lid) => (
              <button
                key={lid}
                type="button"
                id={`compose-layout-${lid}`}
                className="cs-card"
                aria-pressed={layout === lid}
                onClick={() => {
                  setLayout(lid);
                  setWallErrors({});
                  setShownErrors({});
                  announce(lid, collection, finish, ceiling);
                }}
              >
                <span className="cs-card-name">{ROOM_LAYOUTS[lid].shortName}</span>
              </button>
            ))}
          </div>
          <p className="cs-note">{ROOM_LAYOUTS[layout].description}</p>
        </section>

        <section className="cs-group" aria-labelledby="cs-walls">
          <h2 id="cs-walls" className="cs-h">
            Walls. <span className="cs-q">Type your measurements.</span>
          </h2>
          {WALL_SPECS[layout].map((spec) => (
            <WallInput
              key={`${layout}-${spec.key}`}
              id={`compose-wall-${spec.key}`}
              spec={spec}
              measured={measured[spec.key] ?? walls[spec.key]}
              drawn={walls[spec.key]}
              error={wallErrors[spec.key]}
              showError={Boolean(shownErrors[spec.key])}
              onMeasure={(v) => {
                setMeasured((m) => ({ ...m, [spec.key]: v }));
                setWallErrors((m) => ({ ...m, [spec.key]: undefined }));
                setShownErrors((m) => ({ ...m, [spec.key]: false }));
              }}
              onError={(msg, keep) => {
                setMeasured((m) => ({ ...m, [spec.key]: keep }));
                setWallErrors((m) => ({ ...m, [spec.key]: msg }));
              }}
              onLeave={() => setShownErrors((m) => ({ ...m, [spec.key]: true }))}
            />
          ))}
          <p className="cs-note">
            Cabinets refit in 3&quot; steps as you type, with fillers against the walls. Appliances keep
            their real openings.
          </p>
        </section>

        <section className="cs-group" aria-labelledby="cs-door">
          <h2 id="cs-door" className="cs-h">
            Door. <span className="cs-q">Which profile suits the room?</span>
          </h2>
          <div className="cs-cards">
            {COLLECTION_LIST.map((col) => (
              <button
                key={col.slug}
                type="button"
                id={`compose-collection-${col.slug}`}
                className="cs-card cs-card-row"
                aria-pressed={collection === col.slug}
                onClick={() => {
                  const nextFinish = resolveFinishForCollection(col.slug, finish);
                  setCollection(col.slug);
                  setFinish(nextFinish);
                  announce(layout, col.slug, nextFinish, ceiling);
                }}
              >
                <span className="cs-card-name">{col.name}</span>
                <span className="cs-card-sub">{DOOR_LINES[col.slug]}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="cs-group" aria-labelledby="cs-finish">
          <h2 id="cs-finish" className="cs-h">
            Finish. <span className="cs-q">{finishOptions.length} for this door.</span>
          </h2>
          <div className="cs-swatches" role="group" aria-label="Finish">
            {finishOptions.map((fSlug) => {
              const f = FINISHES[fSlug];
              return (
                <button
                  key={fSlug}
                  type="button"
                  id={`compose-finish-${fSlug}`}
                  className="cs-swatch"
                  aria-pressed={finish === fSlug}
                  aria-label={f.name}
                  title={f.name}
                  onClick={() => {
                    setFinish(fSlug);
                    announce(layout, collection, fSlug, ceiling);
                  }}
                >
                  <span style={{ backgroundImage: `url(${f.swatchImage})`, backgroundColor: f.swatchHex }} />
                </button>
              );
            })}
          </div>
          <p className="cs-finish-name">{FINISHES[finish].name}</p>
          <p className="cs-note">{FINISHES[finish].shortNote}</p>
        </section>

        <section className="cs-group" aria-labelledby="cs-ceiling">
          <h2 id="cs-ceiling" className="cs-h">
            Ceiling. <span className="cs-q">Wall cabinets stack to fit.</span>
          </h2>
          <div className="cs-segment" role="group" aria-label="Ceiling height">
            {([8, 9, 10] as CeilingHeightFt[]).map((ft) => (
              <button
                key={ft}
                type="button"
                id={`compose-ceiling-${ft}`}
                aria-pressed={ceiling === ft}
                onClick={() => {
                  setCeiling(ft);
                  announce(layout, collection, finish, ft);
                }}
              >
                {ft} ft
              </button>
            ))}
          </div>
        </section>

        <section className="cs-group" aria-labelledby="cs-light">
          <div className="cs-row">
            <h2 id="cs-light" className="cs-h">
              <label htmlFor="texas-light-slider">Light.</label>
            </h2>
            <span className="cs-q">{dayLabel}</span>
          </div>
          <input
            id="texas-light-slider"
            className="cs-range"
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={timeOfDay}
            onChange={(e) => setTimeOfDay(parseFloat(e.target.value))}
          />
        </section>

        <section className="cs-summary" aria-label="Your kitchen">
          <p className="cs-summary-title">Your {ROOM_LAYOUTS[layout].roomType === "bath" ? "bath" : "kitchen"}</p>
          <p className="cs-summary-line">
            {ROOM_LAYOUTS[layout].shortName} · {COLLECTIONS[collection].name} · {FINISHES[finish].name} ·{" "}
            {ceiling} ft
          </p>

          <dl className="cs-figures">
            <div>
              <dt>Cabinets</dt>
              <dd>{sched.cabinetCount + sched.stackedUpperCount}</dd>
            </div>
            <div>
              <dt>Base cabinets</dt>
              <dd>{formatFeetInches(plan.totals.baseRunIn)}</dd>
            </div>
            <div>
              <dt>{plan.totals.wallRunIn > 0 ? "Wall run" : "Counter"}</dt>
              <dd>{plan.totals.wallRunIn > 0 ? formatFeetInches(plan.totals.wallRunIn) : `${plan.totals.counterSqFt} sq ft`}</dd>
            </div>
          </dl>

          {outside.length > 0 && (
            <p className="cs-note">
              Counts are for the size drawn. We work out your {outside.map((o) => `${formatFeetInches(o.measuredIn)} ${o.spec.label.toLowerCase()}`).join(" and ")} by hand.
            </p>
          )}

          <div className="cs-estimate">
            <p className="cs-estimate-label">Estimate</p>
            {estimate ? (
              <p className="cs-estimate-value">
                ${estimate.low.toLocaleString("en-US")} to ${estimate.high.toLocaleString("en-US")}
                <span className="cs-q"> cabinets only</span>
              </p>
            ) : (
              <p className="cs-note">
                Priced from this exact list once a person checks your measurements. Send it below.
              </p>
            )}
          </div>

          <details className="cs-details">
            <summary>
              <span>Cabinet list</span>
              <span className="cs-q">{sched.cabinetCount + sched.stackedUpperCount} cabinets</span>
            </summary>
            <ul>
              {sched.items.map((item) => (
                <li key={`${item.code}-${item.role}-${item.dimensionsLabel}`}>
                  <span className="cs-code">
                    {item.quantity}× {item.code}
                  </span>
                  <span>
                    {item.role} · {item.dimensionsLabel}
                  </span>
                </li>
              ))}
              {sched.moldingRuns > 0 && (
                <li>
                  <span className="cs-code">Crown</span>
                  <span>3&quot; molding for {ceiling} ft</span>
                </li>
              )}
              {plan.totals.cornerCount > 0 && (
                <li>
                  <span className="cs-code">{plan.totals.cornerCount}× Corner</span>
                  <span>Counter only here. Corner cabinet chosen with you, not in the count.</span>
                </li>
              )}
              {sched.appliances.map((a) => (
                <li key={a}>
                  <span className="cs-code">Opening</span>
                  <span>{a.replace(/ opening/, "")}</span>
                </li>
              ))}
            </ul>
            <p className="cs-note">
              Box sizes follow standard frameless proportions. A person checks every cabinet, filler
              and panel against your measurements before you get a price.
            </p>
          </details>

          <div className="cs-actions">
            <Link
              href={quoteUrl}
              id="compose-get-quoted"
              className="btn btn-primary cs-btn"
              onClick={(e) => {
                if (!wallsReady()) return e.preventDefault();
                trackEvent("cta_click", { cta: "compose-get-quoted", layout, collection, finish, ceiling });
              }}
            >
              Get a quote for this {ROOM_LAYOUTS[layout].roomType === "bath" ? "bath" : "kitchen"}
            </Link>
            <Link
              href={tradeQuoteUrl}
              id="compose-send-plan"
              className="btn cs-btn"
              onClick={(e) => {
                if (!wallsReady()) return e.preventDefault();
                trackEvent("cta_click", { cta: "compose-send-plan", layout, collection, finish, ceiling });
              }}
            >
              Send it with a plan
            </Link>
          </div>
          <div className="cs-links">
            <button type="button" id="compose-share-btn" className="pp-link cs-linkbtn" onClick={() => void handleShare()}>
              Share link
            </button>
            <button type="button" id="compose-save-btn" className="pp-link cs-linkbtn" onClick={handleSaveHere}>
              Save on this device
            </button>
            <button type="button" id="compose-image-btn" className="pp-link cs-linkbtn" onClick={handleDownloadImage}>
              Download image
            </button>
            <button
              type="button"
              id="compose-ar-export"
              className="pp-link cs-linkbtn"
              disabled={exportingAr}
              onClick={() => void handleExportAr()}
            >
              {exportingAr ? "Preparing model" : "Download 3D model"}
            </button>
          </div>
          {savedToast && (
            <p role="status" className="cs-toast">
              {savedToast}
            </p>
          )}
          {saved.length > 0 && (
            <div className="cs-saved">
              <p className="cs-estimate-label">Saved on this device</p>
              <ul>
                {saved.map((d) => (
                  <li key={d.query}>
                    <a href={`/compose?${d.query}`} className="cs-saved-link">
                      <span
                        className="cs-saved-dot"
                        style={{ backgroundColor: FINISHES[d.finish as FinishSlug]?.swatchHex ?? "#ccc" }}
                        aria-hidden="true"
                      />
                      {d.name}
                    </a>
                    <button
                      type="button"
                      className="cs-linkbtn cs-saved-x"
                      aria-label={`Remove ${d.name}`}
                      onClick={() => {
                        setSaved(saved.filter((x) => x.query !== d.query));
                      }}
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <div className="sr-only" aria-live="polite" aria-atomic="true">
          {liveStatus}
        </div>
      </aside>
    </div>
  );
}

const DOOR_LINES: Record<CollectionSlug, string> = {
  "traditional-shaker": "Wide frame, recessed panel",
  "slim-shaker": "Narrow frame, recessed panel",
  flat: "One plain slab",
};

interface SavedDesign {
  name: string;
  query: string;
  finish: string;
  at: number;
}

const SAVED_KEY = "compose-saved-v1";

const SAVED_EVENT = "compose-saved-change";
let savedMemory = "[]";

function getSavedSnapshot(): string {
  try {
    return window.localStorage.getItem(SAVED_KEY) ?? savedMemory;
  } catch {
    return savedMemory;
  }
}

function subscribeSaved(cb: () => void): () => void {
  window.addEventListener("storage", cb);
  window.addEventListener(SAVED_EVENT, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(SAVED_EVENT, cb);
  };
}

function parseSaved(raw: string): SavedDesign[] {
  try {
    const list = JSON.parse(raw) as SavedDesign[];
    return Array.isArray(list) ? list.filter((d) => d && typeof d.query === "string").slice(0, 6) : [];
  } catch {
    return [];
  }
}

function writeSaved(list: SavedDesign[]) {
  savedMemory = JSON.stringify(list);
  try {
    window.localStorage.setItem(SAVED_KEY, savedMemory);
  } catch {
    // private mode or storage full: kept for this visit only; the share link still works
  }
  window.dispatchEvent(new Event(SAVED_EVENT));
}

/**
 * One wall: a slider for quick sizing, and feet and inches boxes for a tape measurement. The
 * boxes keep exactly what was typed. A length the studio cannot draw is kept and explained,
 * never swapped for another number.
 */
function WallInput({
  id,
  spec,
  measured,
  drawn,
  error,
  showError,
  onMeasure,
  onError,
  onLeave,
}: {
  id: string;
  spec: WallSpec;
  measured: number;
  drawn: number;
  error?: string;
  showError: boolean;
  onMeasure: (v: number) => void;
  onError: (message: string, keep: number) => void;
  onLeave: () => void;
}) {
  // While someone edits, keep their text; otherwise show the measurement.
  const [draft, setDraft] = useState<{ ft: string; inch: string } | null>(null);
  const justFocused = useRef(false);
  // The measurement before this edit. Unreadable text falls back to it, not to a half-typed number.
  const before = useRef(measured);
  const ft = Math.floor(measured / 12);
  const text = draft ?? { ft: String(ft), inch: String(measured - ft * 12) };

  const edit = (next: { ft: string; inch: string }) => {
    if (!draft) before.current = measured;
    setDraft(next);
    const entry = parseWallEntry(next.ft, next.inch);
    if (entry.ok) onMeasure(entry.inches);
    else onError(entry.error, before.current);
  };
  const finish = () => {
    if (!error) setDraft(null);
    onLeave();
  };

  const visibleError = showError ? error : undefined;
  const range = `${formatFeetInches(spec.minIn)} to ${formatFeetInches(spec.maxIn)}`;
  const outside = !error && measured !== drawn;

  const box = (part: "ft" | "inch", name: string, suffix: string) => (
    <input
      id={`${id}-${suffix}`}
      aria-label={`${spec.label}, ${name}`}
      aria-invalid={Boolean(visibleError)}
      aria-describedby={`${id}-note`}
      className="cs-num"
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={text[part]}
      onChange={(e) => edit({ ...text, [part]: e.target.value })}
      // Tapping a box selects the old number, so typing replaces it. A second tap places the caret.
      onFocus={(e) => {
        justFocused.current = true;
        e.currentTarget.select();
      }}
      onClick={(e) => {
        if (justFocused.current) e.currentTarget.select();
        justFocused.current = false;
      }}
      onKeyDown={(e) => {
        justFocused.current = false;
        if (e.key === "Enter") finish();
      }}
    />
  );

  return (
    <div className="cs-wall">
      <div className="cs-row">
        <label className="cs-wall-label" htmlFor={`${id}-range`}>
          {spec.label} <span className="cs-q">{spec.hint}</span>
        </label>
        <span
          className="cs-wall-fields"
          role="group"
          aria-label={spec.label}
          // Moving from feet to inches is still the same measurement.
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) finish();
          }}
        >
          {box("ft", "feet", "ft")}
          <span aria-hidden="true">′</span>
          {box("inch", "inches", "in")}
          <span aria-hidden="true">″</span>
        </span>
      </div>
      <input
        id={`${id}-range`}
        className="cs-range"
        type="range"
        min={spec.minIn}
        max={spec.maxIn}
        step={1}
        value={Math.round(drawn)}
        aria-valuetext={formatFeetInches(drawn)}
        onChange={(e) => {
          setDraft(null);
          onMeasure(Number(e.target.value));
        }}
      />
      <p
        id={`${id}-note`}
        className={`cs-wall-note${visibleError ? " is-error" : outside ? " is-outside" : ""}`}
        aria-live="polite"
      >
        {visibleError
          ? visibleError
          : outside
            ? `This layout draws ${range}. You see ${formatFeetInches(drawn)}. Your quote keeps ${formatFeetInches(measured)}.`
            : `This layout draws ${range}, to the nearest ¼″.`}
      </p>
    </div>
  );
}
