/**
 * Turns Session updates into the Headset OSC stream (see docs/osc-protocol.md).
 * Owns the wire encodings, the /game/stats throttle and the Entity diff; the
 * Session itself knows nothing about OSC.
 */
import { STATE_GAMEOVER, STATE_PLAYING, type RoundState } from "../shared/protocol.js";
import type { EntityView } from "../shared/types.js";
import type { OscClient } from "./osc.js";
import type { SessionUpdate, SessionView } from "./session.js";

export type OscOut = Pick<
  OscClient,
  "stats" | "oob" | "mode" | "result" | "hit" | "hud" | "entUpsert" | "entPos" | "entRemove"
>;

export class SessionOscPublisher {
  static INTERVAL_MS = 100;

  private lastSentMs = Number.NEGATIVE_INFINITY;
  private lastState: RoundState | null = null;
  private sentEntities = new Map<number, EntityView>();

  constructor(private readonly osc: OscOut) {}

  /** One-shot events go out at once; the rest at most every INTERVAL_MS or on a Round State change. */
  publish(u: SessionUpdate, now: number): void {
    for (const e of u.events) {
      if (e.kind === "hit") this.osc.hit(e.player, e.invulnerableS);
      else this.osc.mode(e.id, e.name);
    }

    const v = u.view;
    if (v.state === this.lastState && now - this.lastSentMs < SessionOscPublisher.INTERVAL_MS) {
      return;
    }
    this.lastState = v.state;
    this.lastSentMs = now;

    this.osc.stats(v.state, wireSeconds(v), v.scores[0], v.scores[1], wireWinner(v));
    v.players.forEach((p, i) => {
      this.osc.oob(i, p.outOfBounds.secondsLeft, p.outOfBounds.active);
    });
    if (v.result !== null) this.osc.result(v.result.title, v.result.subtitle);
    if (v.state === STATE_PLAYING) this.osc.hud(v.hud);
    this.publishEntities(v.entities);
  }

  private publishEntities(entities: EntityView[]): void {
    const next = new Map(entities.map((e) => [e.id, e]));
    for (const id of this.sentEntities.keys()) {
      if (!next.has(id)) this.osc.entRemove(id);
    }
    for (const e of entities) {
      const prev = this.sentEntities.get(e.id);
      if (prev === undefined || !sameLook(prev, e)) this.osc.entUpsert(e);
      this.osc.entPos(e);
    }
    this.sentEntities = next;
  }
}

/** -1 = no Round timer while PLAYING; 0 when no seconds are shown. */
function wireSeconds(v: SessionView): number {
  if (v.secondsLeft !== null) return v.secondsLeft;
  return v.state === STATE_PLAYING ? -1 : 0;
}

/** 1 = P1, 2 = P2, -1 = none; only meaningful in GAMEOVER. */
function wireWinner(v: SessionView): number {
  if (v.state !== STATE_GAMEOVER || v.winner === null) return -1;
  return v.winner + 1;
}

function sameLook(a: EntityView, b: EntityView): boolean {
  return (
    a.type === b.type &&
    a.radius === b.radius &&
    a.label === b.label &&
    a.color[0] === b.color[0] &&
    a.color[1] === b.color[1] &&
    a.color[2] === b.color[2]
  );
}
