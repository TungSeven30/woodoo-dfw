"use client";

import React, { useRef, useState } from "react";
import { formatFeetInches, parseWallEntry, type WallSpec } from "@/engine/kitchen-planner";

/**
 * One wall: a slider for quick sizing, and feet and inches boxes for a tape measurement. The
 * boxes keep exactly what was typed. A length the studio cannot draw is kept and explained,
 * never swapped for another number.
 */
export function WallInput({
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
