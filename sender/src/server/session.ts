/**
 * Session: the ongoing run of Rounds with the currently selected Mode.
 *
 * Owns the Round State cycle (WAIT -> READY -> PLAYING -> GAMEOVER), Countdown,
 * Round timer, Out of Bounds timing, Winner, result text and Mode switching.
 * It reads no clock, no Tracker and sends no OSC: time, Positions and the
 * Field come in on every call, and one display-ready Session View plus the
 * one-shot events of that call come out. Both the Headset OSC output and the
 * Operator snapshot are built from that one view.
 */
import {
  STATE_GAMEOVER,
  STATE_PLAYING,
  STATE_READY,
  STATE_WAIT,
  START_ZONE_RADIUS_MM,
  type RoundState,
  type Vec2,
} from "../shared/protocol.js";
import type { EntityView } from "../shared/types.js";
import { Entities } from "./entities.js";
import {
  otherPlayer,
  type Bounds,
  type Mode,
  type ModeFactory,
  type PlayerIndex,
  type Positions,
  type Round,
  type RoundContext,
  type RoundResult,
} from "./modes/mode.js";

export type { Bounds, ModeFactory, PlayerIndex, Positions };

export const SESSION_TIMING = {
  countdownS: 3,
  gameOverS: 10,
  outOfBoundsS: 5,
  outOfBoundsMarginMm: 400,
  maxDtS: 0.25,
} as const;

export interface Field {
  bounds: Bounds;
  startZones: readonly [Vec2, Vec2];
}

export type OperatorCommand =
  /** WAIT/READY: start PLAYING now. GAMEOVER: back to WAIT. PLAYING: ignored. */
  | { kind: "startRound" }
  /** PLAYING: end the Round without a Winner. Otherwise ignored. */
  | { kind: "endRound" }
  | { kind: "reset" }
  /** Selects the next Mode (a fresh instance, also with a single Mode). */
  | { kind: "nextMode" }
  /** Selects a Mode by id; unknown ids are ignored. */
  | { kind: "selectMode"; id: string };

export type SessionEvent =
  | { kind: "hit"; player: PlayerIndex; invulnerableS: number }
  | { kind: "modeChanged"; id: string; name: string };

export interface PlayerSessionView {
  inStartZone: boolean;
  /** secondsLeft is rounded up; it is the full window while not active */
  outOfBounds: { active: boolean; secondsLeft: number };
  /** null = the Mode has no Lives */
  lives: number | null;
  effects: string[];
  invulnerableS: number;
}

export interface SessionView {
  state: RoundState;
  /** READY: Countdown rounded up (>= 1). PLAYING: Round timer rounded down. Otherwise, or without a timer: null. */
  secondsLeft: number | null;
  mode: { id: string; name: string };
  /** set only in GAMEOVER */
  winner: PlayerIndex | null;
  /** set only in GAMEOVER, default Winner text already resolved */
  result: { title: string; subtitle: string } | null;
  scores: [number, number];
  hud: string[];
  players: [PlayerSessionView, PlayerSessionView];
  entities: EntityView[];
}

export interface SessionUpdate {
  view: SessionView;
  /** one-shot events of this call; each appears in exactly one update */
  events: SessionEvent[];
}

export interface TickInput {
  now: number;
  positions: Positions;
  field: Field;
}

export interface Session {
  /** Advances to `now` (ms, monotonic). Call once per frame. */
  tick(input: TickInput): SessionUpdate;
  command(cmd: OperatorCommand, now: number): SessionUpdate;
  /** The current view, without advancing time. */
  readonly view: SessionView;
}

export function createSession(cfg: {
  modes: readonly ModeFactory[];
  field: Field;
  now: number;
  random?: () => number;
}): Session {
  return new SessionImpl(cfg.modes, cfg.field, cfg.now, cfg.random ?? Math.random);
}

// ============================ implementation ============================

interface OobWindow {
  remainingS: number;
  active: boolean;
}

const EPS = 1e-6;

class SessionImpl implements Session {
  private readonly catalog: { factory: ModeFactory; id: string }[];
  private modeIndex = 0;
  private mode: Mode;

  private state: RoundState = STATE_WAIT;
  private nowMs: number;
  private stateEnteredMs: number;
  private lastTickMs: number;
  private field: Field;
  private positions: Positions = [null, null];

  private round: Round | null = null;
  private pendingEnd: RoundResult | null = null;
  private result: RoundResult | null = null;
  private oob: [OobWindow, OobWindow] = [freshWindow(), freshWindow()];
  private readonly entities = new Entities();
  private events: SessionEvent[] = [];

  constructor(
    factories: readonly ModeFactory[],
    field: Field,
    now: number,
    private readonly random: () => number,
  ) {
    if (factories.length === 0) throw new Error("Session needs at least one Mode");
    const instances = factories.map((f) => f());
    const ids = instances.map((m) => m.id);
    const dup = ids.find((id, i) => ids.indexOf(id) !== i);
    if (dup !== undefined) throw new Error(`duplicate Mode id: ${dup}`);
    this.catalog = factories.map((factory, i) => ({ factory, id: ids[i] }));
    this.mode = instances[0];
    this.field = field;
    this.nowMs = now;
    this.stateEnteredMs = now;
    this.lastTickMs = now;
  }

  // ---------------------------- interface ----------------------------

  tick({ now, positions, field }: TickInput): SessionUpdate {
    this.events = [];
    this.nowMs = now;
    this.field = field;
    this.positions = [validOrNull(positions[0]), validOrNull(positions[1])];
    const dt = clamp((now - this.lastTickMs) / 1000, 0, SESSION_TIMING.maxDtS);
    this.lastTickMs = now;

    switch (this.state) {
      case STATE_WAIT:
        if (this.bothInStartZones()) this.enter(STATE_READY);
        break;
      case STATE_READY:
        if (!this.bothInStartZones()) this.enter(STATE_WAIT);
        else if (this.elapsedS() >= SESSION_TIMING.countdownS) this.beginRound();
        break;
      case STATE_PLAYING:
        this.play(dt);
        break;
      case STATE_GAMEOVER:
        if (this.elapsedS() > SESSION_TIMING.gameOverS) this.enter(STATE_WAIT);
        break;
    }
    return this.update();
  }

  command(cmd: OperatorCommand, now: number): SessionUpdate {
    this.events = [];
    this.nowMs = now;
    switch (cmd.kind) {
      case "startRound":
        if (this.state === STATE_WAIT || this.state === STATE_READY) this.beginRound();
        else if (this.state === STATE_GAMEOVER) this.enter(STATE_WAIT);
        break;
      case "endRound":
        if (this.state === STATE_PLAYING) this.finishRound({ winner: null });
        break;
      case "reset":
        this.enter(STATE_WAIT);
        break;
      case "nextMode":
        this.select((this.modeIndex + 1) % this.catalog.length);
        break;
      case "selectMode": {
        const i = this.catalog.findIndex((m) => m.id === cmd.id);
        if (i >= 0) this.select(i);
        break;
      }
    }
    return this.update();
  }

  get view(): SessionView {
    return this.buildView();
  }

  // ---------------------------- Round State ----------------------------

  private enter(s: RoundState): void {
    this.state = s;
    this.stateEnteredMs = this.nowMs;
    this.lastTickMs = this.nowMs;
    this.oob = [freshWindow(), freshWindow()];
    if (s !== STATE_PLAYING) this.entities.clear();
    if (s === STATE_WAIT || s === STATE_READY) {
      this.round = null;
      this.result = null;
      this.pendingEnd = null;
    }
  }

  private beginRound(): void {
    this.enter(STATE_PLAYING);
    this.entities.clear();
    this.round = null;
    this.result = null;
    this.pendingEnd = null;
    this.round = this.mode.startRound(this.context(0));
  }

  private finishRound(result: RoundResult): void {
    this.result = result;
    this.pendingEnd = null;
    this.enter(STATE_GAMEOVER);
  }

  private select(index: number): void {
    this.modeIndex = index;
    this.mode = this.catalog[index].factory();
    this.enter(STATE_WAIT);
    this.events.push({ kind: "modeChanged", id: this.mode.id, name: this.mode.name });
  }

  private play(dt: number): void {
    const round = this.round;
    if (round === null) return;
    const ctx = this.context(dt);

    round.update?.(ctx);

    const expired = this.advanceOutOfBounds(dt);
    if (expired.length > 0 && this.pendingEnd === null) {
      if (round.playerOut) round.playerOut(expired, ctx);
      else this.pendingEnd = defaultPlayerOut(expired);
    }

    const limit = this.mode.roundSeconds;
    if (this.pendingEnd === null && limit !== null && this.elapsedS() >= limit) {
      if (round.timeUp) round.timeUp(ctx);
      else this.pendingEnd = defaultTimeUp(round.display?.().scores ?? [0, 0]);
      this.pendingEnd ??= { winner: null };
    }

    if (this.pendingEnd !== null) this.finishRound(this.pendingEnd);
  }

  /** Advances both Players' windows; returns the Players whose window ran out. */
  private advanceOutOfBounds(dt: number): PlayerIndex[] {
    const [minX, maxX, minY, maxY] = this.field.bounds;
    const m = SESSION_TIMING.outOfBoundsMarginMm;
    const expired: PlayerIndex[] = [];
    for (const i of [0, 1] as const) {
      const p = this.positions[i];
      const outside =
        p !== null && (p[0] < minX - m || p[0] > maxX + m || p[1] < minY - m || p[1] > maxY + m);
      if (!outside) {
        this.oob[i] = freshWindow();
        continue;
      }
      const w = this.oob[i];
      w.active = true;
      w.remainingS -= dt;
      if (w.remainingS <= EPS) {
        expired.push(i);
        this.oob[i] = freshWindow();
      }
    }
    return expired;
  }

  private context(dt: number): RoundContext {
    return {
      positions: this.positions,
      bounds: this.field.bounds,
      dt,
      random: this.random,
      entities: this.entities,
      endRound: (r) => {
        if (this.state === STATE_PLAYING && this.pendingEnd === null) this.pendingEnd = r;
      },
      hit: (player, invulnerableS) => {
        this.events.push({ kind: "hit", player, invulnerableS });
      },
    };
  }

  // ---------------------------- view ----------------------------

  private update(): SessionUpdate {
    return { view: this.buildView(), events: this.events };
  }

  private buildView(): SessionView {
    const d = this.round?.display?.() ?? {};
    const over = this.state === STATE_GAMEOVER ? this.result : null;
    const players = ([0, 1] as const).map((i): PlayerSessionView => {
      const pd = d.players?.[i];
      return {
        inStartZone: inZone(this.positions[i], this.field.startZones[i]),
        outOfBounds: { active: this.oob[i].active, secondsLeft: ceilS(this.oob[i].remainingS) },
        lives: pd?.lives ?? null,
        effects: pd?.effects ?? [],
        invulnerableS: pd?.invulnerableS ?? 0,
      };
    }) as [PlayerSessionView, PlayerSessionView];

    return {
      state: this.state,
      secondsLeft: this.secondsLeft(),
      mode: { id: this.mode.id, name: this.mode.name },
      winner: over?.winner ?? null,
      result: over ? resolveResult(over) : null,
      scores: d.scores ?? [0, 0],
      hud: d.hud ?? [],
      players,
      entities: this.entities.views(),
    };
  }

  private secondsLeft(): number | null {
    if (this.state === STATE_READY) {
      return Math.max(1, ceilS(SESSION_TIMING.countdownS - this.elapsedS()));
    }
    if (this.state === STATE_PLAYING && this.mode.roundSeconds !== null) {
      return Math.max(0, Math.floor(this.mode.roundSeconds - this.elapsedS() + EPS));
    }
    return null;
  }

  // ---------------------------- helpers ----------------------------

  private elapsedS(): number {
    return (this.nowMs - this.stateEnteredMs) / 1000;
  }

  private bothInStartZones(): boolean {
    return (
      inZone(this.positions[0], this.field.startZones[0]) &&
      inZone(this.positions[1], this.field.startZones[1])
    );
  }
}

function freshWindow(): OobWindow {
  return { remainingS: SESSION_TIMING.outOfBoundsS, active: false };
}

function defaultPlayerOut(expired: readonly PlayerIndex[]): RoundResult {
  return { winner: expired.length === 2 ? null : otherPlayer(expired[0]) };
}

function defaultTimeUp([s0, s1]: [number, number]): RoundResult {
  return { winner: s0 > s1 ? 0 : s1 > s0 ? 1 : null };
}

function resolveResult(r: RoundResult): { title: string; subtitle: string } {
  if (r.title !== undefined) return { title: r.title, subtitle: r.subtitle ?? "" };
  return { title: "GAME OVER", subtitle: r.subtitle ?? winnerText(r.winner) };
}

function winnerText(w: PlayerIndex | null): string {
  if (w === 0) return "SPIELER 1 GEWINNT!";
  if (w === 1) return "SPIELER 2 GEWINNT!";
  return "UNENTSCHIEDEN!";
}

function inZone(p: Vec2 | null, zone: Vec2): boolean {
  return p !== null && Math.hypot(p[0] - zone[0], p[1] - zone[1]) < START_ZONE_RADIUS_MM;
}

function validOrNull(p: Vec2 | null): Vec2 | null {
  return p !== null && Number.isFinite(p[0]) && Number.isFinite(p[1]) ? p : null;
}

function ceilS(s: number): number {
  return Math.ceil(s - EPS);
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
