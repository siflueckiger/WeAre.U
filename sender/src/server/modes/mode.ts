/**
 * The Mode contract: what a Mode author writes against.
 *
 * The Session owns the Round State cycle, Countdown, Round timer, Out of Bounds
 * timing, Winner and result text. A Mode only decides what happens during
 * PLAYING. It never sees the Session: it reads the RoundContext and reports
 * outcomes through `ctx.endRound` and `ctx.hit`, which the Session applies.
 *
 * Lifetimes:
 * - A Mode instance lives from the moment it is selected until another Mode
 *   (or the same one again) is selected. Keep state that spans Rounds here,
 *   e.g. the current Level of a Co-op Run.
 * - A Round object lives from PLAYING until the Session leaves GAMEOVER.
 *   Keep everything Round-scoped here; there is no cleanup hook because a new
 *   Round object replaces the old one.
 */
import type { EntityType, Vec2, Vec3 } from "../../shared/protocol.js";

export type PlayerIndex = 0 | 1;

/** Position of P1 and P2; null = no Position (never in a Start Zone, never Out of Bounds). */
export type Positions = readonly [Vec2 | null, Vec2 | null];

/** [minX, maxX, minY, maxY] in mm */
export type Bounds = readonly [number, number, number, number];

export interface Mode {
  readonly id: string;
  readonly name: string;
  /** Time limit of a Round in seconds; null = no Round timer. */
  readonly roundSeconds: number | null;
  /** Called when PLAYING begins. Spawn the Round's Entities here. */
  startRound(ctx: RoundContext): Round;
}

/** Builds a fresh Mode instance; called each time the Mode is selected. */
export type ModeFactory = () => Mode;

/** Every hook is optional; the Session supplies the defaults described below. */
export interface Round {
  /** Once per tick while PLAYING. */
  update?(ctx: RoundContext): void;
  /**
   * The Out of Bounds window of these Players ran out this tick (both may be
   * listed). The Session restarts their windows afterwards.
   * Default: the other Player wins; both at once is a draw.
   */
  playerOut?(players: readonly PlayerIndex[], ctx: RoundContext): void;
  /**
   * The Round timer ran out. The Round ends after this hook either way.
   * Default: the higher Score wins; equal Score is a draw.
   */
  timeUp?(ctx: RoundContext): void;
  /** What the Session View shows for this Round. Read on every view build. */
  display?(): RoundDisplay;
}

export interface RoundDisplay {
  scores?: [number, number];
  hud?: string[];
  players?: readonly [PlayerDisplay | undefined, PlayerDisplay | undefined];
}

export interface PlayerDisplay {
  lives?: number;
  effects?: string[];
  /** seconds of Invulnerability left */
  invulnerableS?: number;
}

export interface RoundContext {
  readonly positions: Positions;
  readonly bounds: Bounds;
  /** seconds since the previous tick, clamped to [0, 0.25] */
  readonly dt: number;
  /** random number in [0, 1); seeded in tests */
  random(): number;
  readonly entities: EntityRegistry;
  /** Ends the Round. Only the first call in a Round counts. */
  endRound(result: RoundResult): void;
  /** Reports a Hit on a Player (sent to the Headsets as a one-shot event). */
  hit(player: PlayerIndex, invulnerableS: number): void;
}

export interface RoundResult {
  winner: PlayerIndex | null;
  /** Default "GAME OVER" with the Winner as subtitle. */
  title?: string;
  subtitle?: string;
}

export interface EntitySpec {
  type: EntityType;
  x: number;
  y: number;
  radius: number;
  color: Vec3;
  label?: string;
}

/** An Entity the Mode may move or relabel; the Session reads it for the view. */
export interface EntityHandle {
  readonly id: number;
  readonly type: EntityType;
  x: number;
  y: number;
  readonly radius: number;
  readonly color: Vec3;
  label: string;
  visible: boolean;
}

export interface EntityRegistry {
  spawn(spec: EntitySpec): EntityHandle;
  remove(entity: EntityHandle): void;
}

export function otherPlayer(p: PlayerIndex): PlayerIndex {
  return p === 0 ? 1 : 0;
}
