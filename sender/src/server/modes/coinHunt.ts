/**
 * Coin Hunt: competitive Mode. Both Players collect Coins; bouncing Hazards
 * spawn as Coins are collected and hit any Player. Powerups grant Effects.
 * Lives, Hits and Invulnerability live here, not in the Session.
 */
import type { Vec2, Vec3 } from "../../shared/protocol.js";
import {
  otherPlayer,
  type EntityHandle,
  type Mode,
  type PlayerIndex,
  type Round,
  type RoundContext,
  type RoundDisplay,
} from "./mode.js";

export const COIN_HUNT = {
  roundSeconds: 30,

  collectRadiusMm: 300,
  coinMarginMm: 500,
  coinMinDistPlayerMm: 800,
  coinFairDiffMm: 1200,
  coinVisualMm: 120,

  hazardSpeedMmS: 600,
  hazardCatchRadiusMm: 350,
  hazardVisualMm: 200,
  hazardSpawnSafeMm: 1200,
  /** total Coins collected after which the 1st and 2nd Hazard appear */
  hazardAfterCoins: [3, 6] as const,

  startLives: 3,
  maxLives: 5,
  invulnerableS: 2.0,

  powerupIntervalS: 8,
  powerupLifetimeS: 15,
  powerupCollectRadiusMm: 400,
  powerupVisualMm: 200,
  magnetPullMmS: 700,
  magnetS: 5,
  invisS: 5,
  freezeS: 4,
} as const;

const C_COIN: Vec3 = [255, 220, 40];
const C_HAZARD: Vec3 = [255, 60, 60];

type PowerupKind = "MAGNET" | "INVIS" | "FREEZE" | "DOUBLE" | "LIFE";
const POWERUPS: { kind: PowerupKind; label: string; color: Vec3 }[] = [
  { kind: "MAGNET", label: "MAG", color: [120, 220, 255] },
  { kind: "INVIS", label: "INV", color: [180, 140, 255] },
  { kind: "FREEZE", label: "FRE", color: [120, 255, 200] },
  { kind: "DOUBLE", label: "DOU", color: [255, 200, 120] },
  { kind: "LIFE", label: "LIF", color: [255, 120, 200] },
];

export function coinHunt(): Mode {
  return {
    id: "coinHunt",
    name: "Coin Hunt",
    roundSeconds: COIN_HUNT.roundSeconds,
    startRound: (ctx) => new CoinHuntRound(ctx),
  };
}

interface Hazard {
  ent: EntityHandle;
  vx: number;
  vy: number;
}

class CoinHuntRound implements Round {
  private scores: [number, number] = [0, 0];
  private lives: [number, number] = [COIN_HUNT.startLives, COIN_HUNT.startLives];
  private invuln: [number, number] = [0, 0];
  private magnet: [number, number] = [0, 0];
  private invis: [number, number] = [0, 0];
  private freezeAll = 0;
  private nextCoinDouble = false;
  private coin: EntityHandle | null = null;
  private hazards: Hazard[] = [];
  private powerup: { ent: EntityHandle; kind: PowerupKind; lifeS: number } | null = null;
  private powerupTimer: number = COIN_HUNT.powerupIntervalS;

  constructor(ctx: RoundContext) {
    this.spawnCoin(ctx);
  }

  // ---------------------------- Round hooks ----------------------------

  update(ctx: RoundContext): void {
    this.tickTimers(ctx.dt);
    this.pullMagnetCoin(ctx);
    this.moveHazards(ctx);
    this.updatePowerup(ctx);
    this.collectCoin(ctx);
    this.endIfOutOfLives(ctx);
  }

  /** Out of Bounds costs a Life, not the Round. */
  playerOut(players: readonly PlayerIndex[], ctx: RoundContext): void {
    for (const p of players) this.hit(p, ctx);
    this.endIfOutOfLives(ctx);
  }

  display(): RoundDisplay {
    const hud: string[] = [];
    if (this.freezeAll > 0) hud.push(`HAZARDS FROZEN ${Math.trunc(this.freezeAll)}s`);
    if (this.nextCoinDouble) hud.push("NEXT COIN x2");
    const player = (p: PlayerIndex) => {
      const effects: string[] = [];
      if (this.magnet[p] > 0) effects.push(`MAGNET ${Math.trunc(this.magnet[p])}s`);
      if (this.invis[p] > 0) effects.push(`INVIS ${Math.trunc(this.invis[p])}s`);
      return { lives: this.lives[p], effects, invulnerableS: this.invuln[p] };
    };
    return { scores: [...this.scores], hud, players: [player(0), player(1)] };
  }

  // ---------------------------- Lives ----------------------------

  private hit(p: PlayerIndex, ctx: RoundContext): void {
    this.lives[p] -= 1;
    this.invuln[p] = COIN_HUNT.invulnerableS;
    ctx.hit(p, COIN_HUNT.invulnerableS);
  }

  private endIfOutOfLives(ctx: RoundContext): void {
    const out = ([0, 1] as const).filter((p) => this.lives[p] <= 0);
    if (out.length === 2) ctx.endRound({ winner: null });
    else if (out.length === 1) ctx.endRound({ winner: otherPlayer(out[0]) });
  }

  private tickTimers(dt: number): void {
    this.freezeAll = Math.max(0, this.freezeAll - dt);
    for (const p of [0, 1] as const) {
      this.invuln[p] = Math.max(0, this.invuln[p] - dt);
      this.magnet[p] = Math.max(0, this.magnet[p] - dt);
      this.invis[p] = Math.max(0, this.invis[p] - dt);
    }
  }

  // ---------------------------- Coins ----------------------------

  private pullMagnetCoin(ctx: RoundContext): void {
    const coin = this.coin;
    if (coin === null) return;
    let best: Vec2 | null = null;
    let bestD = Number.POSITIVE_INFINITY;
    for (const p of [0, 1] as const) {
      const pos = ctx.positions[p];
      if (this.magnet[p] <= 0 || pos === null) continue;
      const d = dist(pos, [coin.x, coin.y]);
      if (d < bestD) {
        bestD = d;
        best = pos;
      }
    }
    if (best === null || bestD < 1) return;
    const step = Math.min(COIN_HUNT.magnetPullMmS * ctx.dt, bestD);
    coin.x += ((best[0] - coin.x) / bestD) * step;
    coin.y += ((best[1] - coin.y) / bestD) * step;
  }

  private collectCoin(ctx: RoundContext): void {
    const coin = this.coin;
    if (coin === null) return;
    const p = ([0, 1] as const).find((i) => {
      const pos = ctx.positions[i];
      return pos !== null && dist(pos, [coin.x, coin.y]) < COIN_HUNT.collectRadiusMm;
    });
    if (p === undefined) return;

    this.scores[p] += this.nextCoinDouble ? 2 : 1;
    this.nextCoinDouble = false;
    this.magnet[p] = 0; // a magnet is used up by its owner's capture
    ctx.entities.remove(coin);
    this.coin = null;
    this.maybeSpawnHazard(ctx);
    this.spawnCoin(ctx);
  }

  private spawnCoin(ctx: RoundContext): void {
    const [p0, p1] = ctx.positions;
    let pos: Vec2 | null = null;
    for (let k = 0; k < 100 && pos === null; k++) {
      const c = this.randomPoint(ctx);
      const d0 = p0 ? dist(c, p0) : Number.POSITIVE_INFINITY;
      const d1 = p1 ? dist(c, p1) : Number.POSITIVE_INFINITY;
      if (Math.min(d0, d1) < COIN_HUNT.coinMinDistPlayerMm) continue;
      if (p0 && p1 && Math.abs(d0 - d1) > COIN_HUNT.coinFairDiffMm) continue;
      pos = c;
    }
    pos ??= this.randomPoint(ctx);
    this.coin = ctx.entities.spawn({
      type: "coin",
      x: pos[0],
      y: pos[1],
      radius: COIN_HUNT.coinVisualMm,
      color: C_COIN,
    });
  }

  // ---------------------------- Hazards ----------------------------

  private maybeSpawnHazard(ctx: RoundContext): void {
    const total = this.scores[0] + this.scores[1];
    const [first, second] = COIN_HUNT.hazardAfterCoins;
    if (
      (this.hazards.length === 0 && total >= first) ||
      (this.hazards.length === 1 && total >= second)
    ) {
      this.spawnHazard(ctx);
    }
  }

  private spawnHazard(ctx: RoundContext): void {
    const pos = this.randomFarPoint(ctx, COIN_HUNT.hazardSpawnSafeMm);
    const ang =
      (rand(ctx, 25, 65) * Math.PI) / 180 + Math.floor(ctx.random() * 4) * (Math.PI / 2);
    const ent = ctx.entities.spawn({
      type: "hazard",
      x: pos[0],
      y: pos[1],
      radius: COIN_HUNT.hazardVisualMm,
      color: C_HAZARD,
    });
    this.hazards.push({
      ent,
      vx: Math.cos(ang) * COIN_HUNT.hazardSpeedMmS,
      vy: Math.sin(ang) * COIN_HUNT.hazardSpeedMmS,
    });
  }

  private moveHazards(ctx: RoundContext): void {
    const [minX, maxX, minY, maxY] = ctx.bounds;
    const m = COIN_HUNT.hazardVisualMm;
    for (const h of this.hazards) {
      if (this.freezeAll <= 0) {
        h.ent.x += h.vx * ctx.dt;
        h.ent.y += h.vy * ctx.dt;
        if (h.ent.x < minX + m) [h.ent.x, h.vx] = [minX + m, Math.abs(h.vx)];
        if (h.ent.x > maxX - m) [h.ent.x, h.vx] = [maxX - m, -Math.abs(h.vx)];
        if (h.ent.y < minY + m) [h.ent.y, h.vy] = [minY + m, Math.abs(h.vy)];
        if (h.ent.y > maxY - m) [h.ent.y, h.vy] = [maxY - m, -Math.abs(h.vy)];
      }
      for (const p of [0, 1] as const) {
        const pos = ctx.positions[p];
        if (this.invis[p] > 0 || this.invuln[p] > 0 || pos === null) continue;
        if (dist([h.ent.x, h.ent.y], pos) < COIN_HUNT.hazardCatchRadiusMm) {
          this.hit(p, ctx);
          h.vx = -h.vx; // deflect instead of teleporting
          h.vy = -h.vy;
        }
      }
    }
  }

  // ---------------------------- Powerups ----------------------------

  private updatePowerup(ctx: RoundContext): void {
    const pu = this.powerup;
    if (pu === null) {
      this.powerupTimer -= ctx.dt;
      if (this.powerupTimer <= 0) this.spawnPowerup(ctx);
      return;
    }
    pu.lifeS -= ctx.dt;
    const p =
      pu.lifeS <= 0
        ? undefined
        : ([0, 1] as const).find((i) => {
            const pos = ctx.positions[i];
            return (
              pos !== null && dist(pos, [pu.ent.x, pu.ent.y]) < COIN_HUNT.powerupCollectRadiusMm
            );
          });
    if (pu.lifeS > 0 && p === undefined) return;
    if (p !== undefined) this.applyPowerup(pu.kind, p);
    ctx.entities.remove(pu.ent);
    this.powerup = null;
    this.powerupTimer = COIN_HUNT.powerupIntervalS;
  }

  private spawnPowerup(ctx: RoundContext): void {
    const def = POWERUPS[Math.floor(ctx.random() * POWERUPS.length)];
    const pos = this.randomFarPoint(ctx, COIN_HUNT.coinMinDistPlayerMm);
    const ent = ctx.entities.spawn({
      type: "powerup",
      x: pos[0],
      y: pos[1],
      radius: COIN_HUNT.powerupVisualMm,
      color: def.color,
      label: def.label,
    });
    this.powerup = { ent, kind: def.kind, lifeS: COIN_HUNT.powerupLifetimeS };
  }

  private applyPowerup(kind: PowerupKind, p: PlayerIndex): void {
    switch (kind) {
      case "MAGNET":
        this.magnet[p] = COIN_HUNT.magnetS;
        break;
      case "INVIS":
        this.invis[p] = COIN_HUNT.invisS;
        break;
      case "FREEZE":
        this.freezeAll = COIN_HUNT.freezeS;
        break;
      case "DOUBLE":
        this.nextCoinDouble = true;
        break;
      case "LIFE":
        this.lives[p] = Math.min(this.lives[p] + 1, COIN_HUNT.maxLives);
        break;
    }
  }

  // ---------------------------- geometry ----------------------------

  private randomPoint(ctx: RoundContext): Vec2 {
    const [minX, maxX, minY, maxY] = ctx.bounds;
    const m = COIN_HUNT.coinMarginMm;
    return [rand(ctx, minX + m, maxX - m), rand(ctx, minY + m, maxY - m)];
  }

  private randomFarPoint(ctx: RoundContext, minDist: number): Vec2 {
    for (let k = 0; k < 100; k++) {
      const c = this.randomPoint(ctx);
      const near = ctx.positions.some((p) => p !== null && dist(c, p) < minDist);
      if (!near) return c;
    }
    return this.randomPoint(ctx);
  }
}

function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

function rand(ctx: RoundContext, min: number, max: number): number {
  return min + ctx.random() * (max - min);
}
