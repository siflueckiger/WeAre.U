import type { Vec2 } from "../src/shared/protocol.js";
import type { Field, Positions, Session, SessionUpdate } from "../src/server/session.js";

export const FIELD: Field = {
  bounds: [0, 7000, 0, 3000],
  startZones: [
    [3000, 1500],
    [4000, 1500],
  ],
};

/** Both Players standing in their Start Zones. */
export const HOME: Positions = [FIELD.startZones[0], FIELD.startZones[1]];

/** Deterministic random source in [0, 1) (mulberry32). */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Drives a Session with a fixed time step, the way the app's frame loop does.
 * `positions` may be a function of the latest update so a Player can follow an Entity.
 */
export class Driver {
  now = 0;
  last: SessionUpdate;
  /** every one-shot event seen since the Driver was created */
  events: SessionUpdate["events"][number][] = [];

  constructor(
    readonly session: Session,
    readonly stepMs = 50,
  ) {
    this.last = { view: session.view, events: [] };
  }

  tick(positions: Positions, ms = this.stepMs): SessionUpdate {
    this.now += ms;
    this.last = this.session.tick({ now: this.now, positions, field: FIELD });
    this.events.push(...this.last.events);
    return this.last;
  }

  /** Ticks for `ms` milliseconds in `stepMs` steps. */
  run(ms: number, positions: Positions | ((u: SessionUpdate) => Positions)): SessionUpdate {
    const end = this.now + ms;
    while (this.now < end) {
      const p = typeof positions === "function" ? positions(this.last) : positions;
      this.tick(p, Math.min(this.stepMs, end - this.now));
    }
    return this.last;
  }

  command(cmd: Parameters<Session["command"]>[0]): SessionUpdate {
    this.last = this.session.command(cmd, this.now);
    this.events.push(...this.last.events);
    return this.last;
  }

  get view() {
    return this.last.view;
  }
}

export function entityOf(u: SessionUpdate, type: string) {
  return u.view.entities.find((e) => e.type === type);
}

export function at(e: { x: number; y: number }): Vec2 {
  return [e.x, e.y];
}
