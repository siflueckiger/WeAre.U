/**
 * Walking direction of a Player, estimated from successive Positions.
 * This is where the Player goes, not where they look: standing still or only
 * turning the head keeps the last known direction (issue #27, option 2).
 */
import type { Vec2 } from "../shared/protocol.js";

/** Distance a Player must cover before a new direction is taken (above UWB noise). */
export const HEADING_STEP_MM = 250;
/** How far each new step pulls the direction towards itself (0..1). */
export const HEADING_SMOOTHING = 0.5;

export class HeadingEstimator {
  /** Degrees in the field frame: 0 = +x (towards A3), 90 = +y (towards A1); null = unknown. */
  heading: number | null = null;
  private ref: Vec2 | null = null;

  update(pos: Vec2): number | null {
    if (this.ref === null) {
      this.ref = [pos[0], pos[1]];
      return this.heading;
    }
    const dx = pos[0] - this.ref[0];
    const dy = pos[1] - this.ref[1];
    if (Math.hypot(dx, dy) < HEADING_STEP_MM) return this.heading;
    const step = (Math.atan2(dy, dx) * 180) / Math.PI;
    if (this.heading === null) {
      this.heading = normalize(step);
    } else {
      // blend along the shorter arc
      const diff = ((step - this.heading + 540) % 360) - 180;
      this.heading = normalize(this.heading + diff * HEADING_SMOOTHING);
    }
    this.ref = [pos[0], pos[1]];
    return this.heading;
  }

  reset(): void {
    this.heading = null;
    this.ref = null;
  }
}

function normalize(deg: number): number {
  return ((deg % 360) + 360) % 360;
}
