import { SITE_CONFIG } from "@/config/site";
import type { PlannedRoom } from "@/engine/kitchen-planner";
import { BACK_WALL_Z } from "@/engine/kitchen-planner";

/**
 * The room around a planned kitchen: a closed box with a ceiling, windows and a floor. The light
 * needs all of it. A kitchen on an open stage has nothing for daylight to bounce off, and reads
 * as a model. All sizes in inches. Pure data.
 */
export interface Opening {
  /** Distance along the wall from its low end, floor to sill, and size. */
  a0: number;
  a1: number;
  y0: number;
  y1: number;
  /** Vertical bars. */
  panes: number;
}

export interface RoomBox {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  h: number;
  /** Left and right walls run along z, front and back walls along x. */
  left: Opening[];
  right: Opening[];
  front: Opening[];
  /** Which way the sun comes in. */
  sunFrom: "left" | "right" | "front";
}

export interface CameraSpot {
  /** Where the camera looks, in inches. */
  target: [number, number, number];
  /** Turn around the room (0 is straight at the back wall) and tilt, in radians. */
  yaw: number;
  pitch: number;
  /** Width and height the picture must hold, in inches. */
  fitW: number;
  fitH: number;
  yawRange: [number, number];
}

const HEAD = 90;

export function roomFor(plan: PlannedRoom): RoomBox {
  const w = plan.walls;
  const Z0 = BACK_WALL_Z;
  const h = plan.ceilingIn;
  const span = (len: number, from: number, to: number, y0: number, count: number, gap = 7): Opening[] => {
    const a = from;
    const b = Math.min(to, len - 8);
    const each = (b - a - gap * (count - 1)) / count;
    if (each < 18) return [];
    return Array.from({ length: count }, (_, i) => ({ a0: a + i * (each + gap), a1: a + i * (each + gap) + each, y0, y1: HEAD, panes: each > 46 ? 2 : 1 }));
  };
  switch (plan.layoutId) {
    case "l-shape": {
      const x0 = -w.back / 2 - 66;
      const x1 = w.back / 2;
      const z1 = Z0 + Math.max(w.side + 96, 216);
      const d = z1 - Z0;
      return { x0, x1, z0: Z0, z1, h, left: span(d, 34, d - 14, 4, 2), right: [], front: span(x1 - x0, 40, x1 - x0 - 40, 4, 2), sunFrom: "left" };
    }
    case "galley": {
      const x0 = -w.length / 2;
      const x1 = w.length / 2 + 100;
      const z1 = plan.limits.maxZ;
      const d = z1 - Z0;
      return { x0, x1, z0: Z0, z1, h, left: [{ a0: 29, a1: d - 29, y0: 1, y1: HEAD - 4, panes: 1 }], right: span(d, 12, d - 12, 4, 1), front: [], sunFrom: "left" };
    }
    case "island": {
      const x0 = -w.back / 2;
      const x1 = w.back / 2;
      const z1 = (plan.island?.z1 ?? 40) + 130;
      const d = z1 - Z0;
      return { x0, x1, z0: Z0, z1, h, left: span(d, 44, d - 14, 4, 2), right: [], front: span(x1 - x0, 30, x1 - x0 - 30, 4, 2), sunFrom: "left" };
    }
    case "u-shape": {
      const x0 = -w.back / 2;
      const x1 = w.back / 2;
      const z1 = Z0 + w.side + 160;
      const d = z1 - Z0;
      return { x0, x1, z0: Z0, z1, h, left: span(d, w.side + 14, d - 10, 4, 1), right: [], front: span(x1 - x0, 14, x1 - x0 - 14, 4, 2), sunFrom: "front" };
    }
    default: {
      const x0 = -w.back / 2;
      const x1 = w.back / 2;
      const z1 = Z0 + 150;
      return { x0, x1, z0: Z0, z1, h, left: [{ a0: 40, a1: 96, y0: 40, y1: 84, panes: 2 }], right: [], front: span(x1 - x0, 12, x1 - x0 - 12, 40, 1), sunFrom: "left" };
    }
  }
}

/** The three fixed cameras. `room` is the picture used to judge every change (16:9). */
export function cameraFor(plan: PlannedRoom, view: "room" | "close"): CameraSpot {
  const Z0 = BACK_WALL_Z;
  const w = plan.walls;
  const top = plan.ceilingIn;
  const wide = view === "room";
  switch (plan.layoutId) {
    case "l-shape":
      return wide
        ? { target: [2, 47, Z0 + 34], yaw: -0.42, pitch: 0.05, fitW: w.back + 70, fitH: top + 22, yawRange: [-1.15, 0.3] }
        : { target: [w.back / 2 - 30, 47, Z0 + w.side * 0.42], yaw: -0.82, pitch: 0.03, fitW: 112, fitH: 78, yawRange: [-1.3, 0.1] };
    case "galley":
      return wide
        ? { target: [-w.length * 0.12, 44, Z0 + 49], yaw: 1.44, pitch: 0.05, fitW: 118, fitH: top + 4, yawRange: [0.95, 1.8] }
        : { target: [-w.length * 0.1, 44, Z0 + 10], yaw: 0.86, pitch: 0.04, fitW: 100, fitH: 82, yawRange: [0.3, 1.6] };
    case "island":
      return wide
        ? { target: [0, 45, Z0 + 50], yaw: 0.3, pitch: 0.075, fitW: w.back + 44, fitH: top + 26, yawRange: [-0.95, 0.95] }
        : { target: [6, 42, Z0 + 66], yaw: 0.62, pitch: 0.1, fitW: 128, fitH: 84, yawRange: [-1.1, 1.1] };
    case "u-shape":
      return wide
        ? { target: [4, 46, Z0 + 40], yaw: -0.1, pitch: 0.05, fitW: w.back + 62, fitH: top + 34, yawRange: [-0.6, 0.6] }
        : { target: [w.back / 2 - 24, 45, Z0 + 44], yaw: -0.6, pitch: 0.03, fitW: 104, fitH: 80, yawRange: [-0.95, 0.6] };
    default:
      return wide
        ? { target: [0, 44, Z0 + 10], yaw: 0.24, pitch: 0.03, fitW: w.back + 14, fitH: 100, yawRange: [-0.7, 0.7] }
        : { target: [w.back * 0.12, 42, Z0 + 14], yaw: 0.5, pitch: 0.06, fitW: 74, fitH: 62, yawRange: [-0.8, 0.8] };
  }
}

export const COUNTER_TOP_IN = SITE_CONFIG.PLACEHOLDER_DIMS.baseHeightIn + SITE_CONFIG.PLACEHOLDER_DIMS.countertopThicknessIn;
