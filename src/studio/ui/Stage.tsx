"use client";

import React, { useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { detectReducedMotion, detectWebGL2, isSoftwareWebGLRenderer } from "@/engine/device-tier";
import type { PlannedRoom } from "@/engine/kitchen-planner";
import type { StudioDesign } from "../design";
import type { RoomView, StudioView } from "../room-view";
import { PlanDrawing } from "./PlanDrawing";

export interface StageHandle {
  photograph(onProgress: (f: number) => void, signal: AbortSignal): Promise<Blob | null>;
  exportGlb(): Promise<Blob | null>;
}

export type StageView = StudioView | "plan";

interface Props {
  design: StudioDesign;
  plan: PlannedRoom;
  view: StageView;
  selected: string | null;
  /** Short name of the selected piece, shown beside it. */
  label: string | null;
  onPick: (slot: string | null) => void;
  /** 3D is running, still starting, or not possible in this browser. */
  onMode: (m: "3d" | "plan-only") => void;
  ref: React.Ref<StageHandle>;
}

interface Outline {
  points: Array<[number, number]>;
  x: number;
  y: number;
}

/** The picture: the 3D room with its touch controls, or the floor plan drawing. */
export function Stage({ design, plan, view, selected, label, onPick, onMode, ref }: Props) {
  const host = useRef<HTMLDivElement | null>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const cap = useRef(Infinity);
  const engine = useRef<RoomView | null>(null);
  const [state, setState] = useState<"loading" | "3d" | "off">("loading");
  const [outline, setOutline] = useState<Outline | null>(null);
  const [touched, setTouched] = useState(false);
  const latest = useRef({ design, view, selected });
  useEffect(() => {
    latest.current = { design, view, selected };
  });

  const off = useCallback(() => {
    engine.current?.dispose();
    engine.current = null;
    setState("off");
    onMode("plan-only");
  }, [onMode]);

  useEffect(() => {
    let gone = false;
    const c = canvas.current;
    const h = host.current;
    if (!c || !h) return;
    let ro: ResizeObserver | null = null;
    let io: IntersectionObserver | null = null;
    void (async () => {
      try {
        if (!detectWebGL2()) throw new Error("no webgl2");
        const { RoomView } = await import("../room-view");
        if (gone) return;
        const params = new URLSearchParams(window.location.search);
        const small = Math.min(window.innerWidth, window.innerHeight) < 700 || (window.matchMedia?.("(pointer: coarse)").matches ?? false);
        const probe = document.createElement("canvas").getContext("webgl2");
        const soft = isSoftwareWebGLRenderer(probe);
        probe?.getExtension("WEBGL_lose_context")?.loseContext();
        const asked = Number(params.get("passes"));
        if (asked >= 1) cap.current = asked;
        const v = new RoomView(
          c,
          { phone: small, calm: detectReducedMotion(), dpr: Math.min(window.devicePixelRatio || 1, soft ? 1 : 3), stillPasses: asked >= 1 && asked <= 200 ? asked : soft ? 16 : undefined },
          { onReady: () => !gone && (setState("3d"), onMode("3d")), onLost: () => !gone && off(), onOutline: (o) => !gone && setOutline(o) }
        );
        engine.current = v;
        const size = () => v.resize(h.clientWidth, h.clientHeight);
        size();
        ro = new ResizeObserver(size);
        ro.observe(h);
        io = new IntersectionObserver(([e]) => v.setVisible(e.isIntersecting));
        io.observe(h);
        const l = latest.current;
        if (l.view !== "plan") v.setView(l.view);
        await v.setDesign(l.design);
      } catch {
        if (!gone) off();
      }
    })();
    return () => {
      gone = true;
      ro?.disconnect();
      io?.disconnect();
      engine.current?.dispose();
      engine.current = null;
    };
  }, [off, onMode]);

  useEffect(() => {
    const v = engine.current;
    if (!v) return;
    v.setDesign(design).catch(off);
  }, [design, off]);
  useEffect(() => {
    if (view !== "plan") engine.current?.setView(view);
    engine.current?.setVisible(view !== "plan");
  }, [view]);
  useEffect(() => {
    engine.current?.select(selected);
  }, [selected, design]);

  // Tests on slow machines ask for fewer passes in the address bar.
  useImperativeHandle(ref, () => ({
    photograph: async (onProgress, signal) => {
      const h = host.current;
      if (!engine.current || !h) return null;
      const wide = h.clientWidth / h.clientHeight > 1.25;
      const small = window.innerWidth < 700;
      return engine.current.photograph({ width: small ? 1600 : wide ? 2560 : 1920, height: small ? 1200 : 1440, passes: Math.min(cap.current, small ? 64 : 112), onProgress, signal });
    },
    exportGlb: async () => engine.current?.exportGlb() ?? null,
  }), []);

  /* One finger or the mouse turns the room. Up and down on a phone still scrolls the page. */
  const pts = useRef(new Map<number, [number, number]>());
  const down = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const local = (e: React.PointerEvent): [number, number] => {
    const b = e.currentTarget.getBoundingClientRect();
    return [e.clientX - b.left, e.clientY - b.top];
  };
  const spread = () => {
    const [a, b] = [...pts.current.values()];
    return a && b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : 0;
  };
  const onDown = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = local(e);
    pts.current.set(e.pointerId, p);
    down.current = pts.current.size === 1 ? { x: p[0], y: p[1], moved: false } : null;
  };
  const onMove = (e: React.PointerEvent) => {
    const was = pts.current.get(e.pointerId);
    if (!was) return;
    const p = local(e);
    if (pts.current.size === 2) {
      const a = spread();
      pts.current.set(e.pointerId, p);
      const b = spread();
      if (a > 0 && b > 0) engine.current?.zoom(b / a);
      return;
    }
    const d = down.current;
    if (d && !d.moved && Math.hypot(p[0] - d.x, p[1] - d.y) < 6) return;
    if (d) d.moved = true;
    if (!touched) setTouched(true);
    pts.current.set(e.pointerId, p);
    engine.current?.orbit(p[0] - was[0], p[1] - was[1]);
  };
  const onUp = (e: React.PointerEvent) => {
    pts.current.delete(e.pointerId);
    const d = down.current;
    down.current = null;
    if (e.type === "pointerup" && d && !d.moved) onPick(engine.current?.pick(d.x, d.y) ?? null);
  };
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return; // plain scrolling stays with the page
      e.preventDefault();
      engine.current?.zoom(Math.exp(-e.deltaY * 0.004));
    };
    c.addEventListener("wheel", wheel, { passive: false });
    return () => c.removeEventListener("wheel", wheel);
  }, []);
  const onKey = (e: React.KeyboardEvent) => {
    const step = 28;
    const k: Record<string, () => void> = {
      ArrowLeft: () => engine.current?.orbit(-step, 0),
      ArrowRight: () => engine.current?.orbit(step, 0),
      ArrowUp: () => engine.current?.orbit(0, step),
      ArrowDown: () => engine.current?.orbit(0, -step),
      "+": () => engine.current?.zoom(1.15),
      "=": () => engine.current?.zoom(1.15),
      "-": () => engine.current?.zoom(1 / 1.15),
      Escape: () => onPick(null),
    };
    const run = k[e.key];
    if (run) {
      e.preventDefault();
      run();
    }
  };

  const showPlan = view === "plan" || state === "off";
  return (
    <div ref={host} className="cs-view3d" data-state={state}>
      <canvas
        ref={canvas}
        className="cs-canvas"
        tabIndex={showPlan ? -1 : 0}
        aria-label="Your kitchen in 3D. Drag or use the arrow keys to look around. Tap a cabinet or appliance to change it."
        role="img"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onKeyDown={onKey}
      />
      {!showPlan && outline && (
        <svg className="cs-outline" aria-hidden="true">
          <polygon points={outline.points.map((p) => p.join(",")).join(" ")} />
        </svg>
      )}
      {!showPlan && outline && label && (
        <span className="cs-tag" style={{ left: outline.x, top: Math.max(62, outline.y) }}>{label}</span>
      )}
      {showPlan && (
        <div className="cs-plan-wrap">
          <PlanDrawing plan={plan} measured={design.measured} selected={selected} onPick={onPick} />
        </div>
      )}
      {state === "loading" && !showPlan && (
        <div className="cs-loading" role="status">
          <span>Setting up the room</span>
        </div>
      )}
      {state === "3d" && !showPlan && !touched && !selected && <p className="cs-hint">Drag to look around. Tap anything to change it.</p>}
    </div>
  );
}
