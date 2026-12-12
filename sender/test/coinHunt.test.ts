import { describe, expect, it } from "vitest";
import { STATE_GAMEOVER, STATE_PLAYING } from "../src/shared/protocol.js";
import { COIN_HUNT, coinHunt } from "../src/server/modes/coinHunt.js";
import { createSession, type Positions, type SessionUpdate } from "../src/server/session.js";
import { Driver, FIELD, HOME, at, entityOf, seeded } from "./helpers.js";

const OUTSIDE: [number, number] = [-2000, 1500];
/** Field corners out of reach of any Coin (Coins keep 500 mm from the edge). */
const CORNER: [number, number] = [6900, 2900];

function startRound(seed = 1): Driver {
  const d = new Driver(
    createSession({ modes: [coinHunt], field: FIELD, random: seeded(seed), now: 0 }),
  );
  d.command({ kind: "startRound" });
  return d;
}

/** P1 walks onto the current Coin; P2 stays home. */
function p1OnCoin(u: SessionUpdate): Positions {
  return [at(entityOf(u, "coin")!), HOME[1]];
}

function collectCoins(d: Driver, n: number): void {
  for (let i = 0; i < n; i++) d.tick(p1OnCoin(d.last));
}

/** Finds a seed whose first Powerup carries `label`, so a test can rely on it. */
function seedForPowerup(label: string): number {
  for (let seed = 1; seed < 500; seed++) {
    const d = startRound(seed);
    d.run(COIN_HUNT.powerupIntervalS * 1000 + 100, [CORNER, HOME[1]]);
    if (entityOf(d.last, "powerup")?.label === label) return seed;
  }
  throw new Error(`no seed yields a ${label} powerup`);
}

/** Runs until the first Powerup is lying on the Field, then walks P1 onto it. */
function collectFirstPowerup(d: Driver): void {
  d.run(COIN_HUNT.powerupIntervalS * 1000 + 100, [CORNER, HOME[1]]);
  d.tick([at(entityOf(d.last, "powerup")!), HOME[1]]);
}

describe("Coin Hunt", () => {
  it("starts the Round with one Coin and three Lives each", () => {
    const d = startRound();
    expect(d.view.entities.filter((e) => e.type === "coin")).toHaveLength(1);
    expect(d.view.players.map((p) => p.lives)).toEqual([3, 3]);
    expect(d.view.scores).toEqual([0, 0]);
  });

  it("scores a Coin and spawns a new one", () => {
    const d = startRound();
    const first = entityOf(d.last, "coin")!;
    d.tick([at(first), HOME[1]]);
    expect(d.view.scores).toEqual([1, 0]);
    const next = entityOf(d.last, "coin")!;
    expect(next.id).not.toBe(first.id);
  });

  it("spawns a Hazard only after the first Coin threshold", () => {
    const d = startRound();
    collectCoins(d, COIN_HUNT.hazardAfterCoins[0] - 1);
    expect(entityOf(d.last, "hazard")).toBeUndefined();
    collectCoins(d, 1);
    expect(entityOf(d.last, "hazard")).toBeDefined();
  });

  it("keeps Hazards inside the Field", () => {
    const d = startRound();
    collectCoins(d, COIN_HUNT.hazardAfterCoins[1]);
    const [minX, maxX, minY, maxY] = FIELD.bounds;
    for (let i = 0; i < 200; i++) {
      d.tick([CORNER, [6900, 100]]);
      for (const h of d.view.entities.filter((e) => e.type === "hazard")) {
        expect(h.x).toBeGreaterThanOrEqual(minX + h.radius);
        expect(h.x).toBeLessThanOrEqual(maxX - h.radius);
        expect(h.y).toBeGreaterThanOrEqual(minY + h.radius);
        expect(h.y).toBeLessThanOrEqual(maxY - h.radius);
      }
    }
  });

  it("a Hazard costs a Life, grants Invulnerability and bounces back", () => {
    const d = startRound();
    collectCoins(d, COIN_HUNT.hazardAfterCoins[0]);
    const h0 = entityOf(d.last, "hazard")!;
    d.tick([CORNER, HOME[1]]);
    const h1 = entityOf(d.last, "hazard")!;
    const dx = h1.x - h0.x;

    d.tick([CORNER, at(h1)]); // P2 steps into the Hazard
    expect(d.last.events).toContainEqual({ kind: "hit", player: 1, invulnerableS: 2 });
    expect(d.view.players[1].lives).toBe(2);
    expect(d.view.players[1].invulnerableS).toBeGreaterThan(0);

    const h2 = entityOf(d.last, "hazard")!;
    d.tick([CORNER, HOME[1]]);
    const h3 = entityOf(d.last, "hazard")!;
    expect(Math.sign(h3.x - h2.x)).toBe(-Math.sign(dx));
  });

  it("Out of Bounds costs a Life but keeps the Round going", () => {
    const d = startRound();
    d.run(5100, [OUTSIDE, HOME[1]]);
    expect(d.view.state).toBe(STATE_PLAYING);
    expect(d.view.players[0].lives).toBe(2);
    expect(d.events).toContainEqual({ kind: "hit", player: 0, invulnerableS: 2 });
  });

  it("both Players Out of Bounds lose a Life in the same frame (bug: P2 was skipped)", () => {
    const d = startRound();
    d.run(5100, [OUTSIDE, OUTSIDE]);
    expect(d.view.players.map((p) => p.lives)).toEqual([2, 2]);
  });

  it("losing the last Life makes the other Player the Winner", () => {
    const d = startRound();
    d.run(3 * 5000 + 300, [OUTSIDE, HOME[1]]);
    expect(d.view.state).toBe(STATE_GAMEOVER);
    expect(d.view.winner).toBe(1);
    expect(d.view.result).toEqual({ title: "GAME OVER", subtitle: "SPIELER 2 GEWINNT!" });
  });

  it("both Players losing their last Life at once is a draw", () => {
    const d = startRound();
    d.run(3 * 5000 + 300, [OUTSIDE, OUTSIDE]);
    expect(d.view.state).toBe(STATE_GAMEOVER);
    expect(d.view.winner).toBeNull();
  });

  it("time-up gives the Round to the higher Score", () => {
    const d = startRound();
    collectCoins(d, 2);
    d.run(31_000, [CORNER, [6900, 100]]);
    expect(d.view.state).toBe(STATE_GAMEOVER);
    expect(d.view.winner).toBe(0);
  });

  it("DOUBLE makes the next Coin count twice", () => {
    const d = startRound(seedForPowerup("DOU"));
    collectFirstPowerup(d);
    expect(d.view.hud).toContain("NEXT COIN x2");
    d.tick(p1OnCoin(d.last));
    expect(d.view.scores).toEqual([2, 0]);
    expect(d.view.hud).not.toContain("NEXT COIN x2");
  });

  it("MAGNET is used up when its owner collects a Coin", () => {
    const d = startRound(seedForPowerup("MAG"));
    collectFirstPowerup(d);
    expect(d.view.players[0].effects.some((e) => e.startsWith("MAGNET"))).toBe(true);
    d.tick(p1OnCoin(d.last));
    expect(d.view.players[0].effects.some((e) => e.startsWith("MAGNET"))).toBe(false);
  });
});
