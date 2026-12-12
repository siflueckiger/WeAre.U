import { describe, expect, it } from "vitest";
import {
  STATE_GAMEOVER,
  STATE_PLAYING,
  STATE_READY,
  STATE_WAIT,
} from "../src/shared/protocol.js";
import type { Mode, Round, RoundContext } from "../src/server/modes/mode.js";
import { SESSION_TIMING, createSession } from "../src/server/session.js";
import { Driver, FIELD, HOME, seeded } from "./helpers.js";

const OUTSIDE: [number, number] = [-2000, 1500]; // far beyond field + margin

/** A Mode whose Round does whatever the test hands it. */
function stubMode(round: Round = {}, opts: Partial<Mode> = {}): () => Mode {
  return () => ({
    id: opts.id ?? "stub",
    name: opts.name ?? "Stub",
    roundSeconds: opts.roundSeconds === undefined ? 30 : opts.roundSeconds,
    startRound: () => round,
  });
}

function drive(...modes: (() => Mode)[]): Driver {
  return new Driver(createSession({ modes, field: FIELD, random: seeded(1), now: 0 }));
}

describe("Session: Round State cycle", () => {
  it("goes WAIT -> READY when both Players stand in their Start Zones", () => {
    const d = drive(stubMode());
    expect(d.view.state).toBe(STATE_WAIT);
    d.tick(HOME);
    expect(d.view.state).toBe(STATE_READY);
    expect(d.view.secondsLeft).toBe(SESSION_TIMING.countdownS);
    expect(d.view.players.map((p) => p.inStartZone)).toEqual([true, true]);
  });

  it("falls back to WAIT when a Player leaves the Start Zone during the Countdown", () => {
    const d = drive(stubMode());
    d.tick(HOME);
    d.tick([[500, 500], HOME[1]]);
    expect(d.view.state).toBe(STATE_WAIT);
  });

  it("runs READY -> PLAYING -> GAMEOVER -> WAIT on time", () => {
    const d = drive(stubMode());
    d.tick(HOME);
    d.run(SESSION_TIMING.countdownS * 1000 + 50, HOME);
    expect(d.view.state).toBe(STATE_PLAYING);
    d.run(30_000 + 50, HOME);
    expect(d.view.state).toBe(STATE_GAMEOVER);
    d.run(SESSION_TIMING.gameOverS * 1000 + 50, [
      [500, 500],
      [6500, 500],
    ]);
    expect(d.view.state).toBe(STATE_WAIT);
  });

  it("never treats a missing Position as in a Start Zone", () => {
    const d = drive(stubMode());
    d.tick([null, HOME[1]]);
    expect(d.view.state).toBe(STATE_WAIT);
    expect(d.view.players[0].inStartZone).toBe(false);
  });

  it("rounds the Countdown up and never shows 0 in READY", () => {
    const d = drive(stubMode());
    d.tick(HOME);
    d.tick(HOME, 500);
    expect(d.view.secondsLeft).toBe(3);
    d.tick(HOME, 2490);
    expect(d.view.state).toBe(STATE_READY);
    expect(d.view.secondsLeft).toBe(1);
  });

  it("rounds the Round timer down and shows no seconds in WAIT", () => {
    const d = drive(stubMode());
    expect(d.view.secondsLeft).toBeNull();
    d.command({ kind: "startRound" });
    d.tick(HOME, 400);
    expect(d.view.secondsLeft).toBe(29);
  });
});

describe("Session: Operator commands", () => {
  it("startRound starts PLAYING from WAIT and returns to WAIT from GAMEOVER", () => {
    const d = drive(stubMode());
    d.command({ kind: "startRound" });
    expect(d.view.state).toBe(STATE_PLAYING);
    d.command({ kind: "endRound" });
    expect(d.view.state).toBe(STATE_GAMEOVER);
    expect(d.view.winner).toBeNull();
    d.command({ kind: "startRound" });
    expect(d.view.state).toBe(STATE_WAIT);
  });

  it("reset returns to WAIT and clears all Entities", () => {
    const spawner = (): Mode => ({
      id: "spawner",
      name: "Spawner",
      roundSeconds: 30,
      startRound: (ctx: RoundContext) => {
        ctx.entities.spawn({ type: "coin", x: 1000, y: 1000, radius: 100, color: [1, 2, 3] });
        return {};
      },
    });
    const d = drive(spawner);
    expect(d.command({ kind: "startRound" }).view.entities).toHaveLength(1);
    const after = d.command({ kind: "reset" });
    expect(after.view.state).toBe(STATE_WAIT);
    expect(after.view.entities).toHaveLength(0);
  });

  it("nextMode with a single Mode starts that Mode fresh, once", () => {
    let instances = 0;
    let level = 0;
    const factory = (): Mode => {
      instances += 1;
      const mine = { level: 0 };
      return {
        id: "solo",
        name: "Solo",
        roundSeconds: null,
        startRound: () => {
          mine.level += 1;
          level = mine.level;
          return {};
        },
      };
    };
    const d = drive(factory);
    d.command({ kind: "startRound" });
    d.command({ kind: "endRound" });
    d.command({ kind: "startRound" }); // GAMEOVER -> WAIT
    d.command({ kind: "startRound" });
    expect(level).toBe(2); // Mode state survives between Rounds
    const before = instances;
    const u = d.command({ kind: "nextMode" });
    expect(instances).toBe(before + 1);
    expect(u.view.state).toBe(STATE_WAIT);
    expect(u.events.filter((e) => e.kind === "modeChanged")).toHaveLength(1);
    d.command({ kind: "startRound" });
    expect(level).toBe(1); // fresh Mode instance
  });

  it("selectMode switches by id and ignores unknown ids", () => {
    const d = drive(stubMode({}, { id: "a", name: "A" }), stubMode({}, { id: "b", name: "B" }));
    expect(d.view.mode).toEqual({ id: "a", name: "A" });
    expect(d.command({ kind: "selectMode", id: "b" }).view.mode.id).toBe("b");
    const u = d.command({ kind: "selectMode", id: "nope" });
    expect(u.view.mode.id).toBe("b");
    expect(u.events).toHaveLength(0);
  });
});

describe("Session: Round end and Winner", () => {
  it("time-up: higher Score wins by default", () => {
    const d = drive(stubMode({ display: () => ({ scores: [2, 5] }) }));
    d.command({ kind: "startRound" });
    d.run(30_100, HOME);
    expect(d.view.state).toBe(STATE_GAMEOVER);
    expect(d.view.winner).toBe(1);
    expect(d.view.result).toEqual({ title: "GAME OVER", subtitle: "SPIELER 2 GEWINNT!" });
  });

  it("time-up: equal Score is a draw", () => {
    const d = drive(stubMode({ display: () => ({ scores: [3, 3] }) }));
    d.command({ kind: "startRound" });
    d.run(30_100, HOME);
    expect(d.view.winner).toBeNull();
    expect(d.view.result).toEqual({ title: "GAME OVER", subtitle: "UNENTSCHIEDEN!" });
  });

  it("a Mode's own result text replaces the default", () => {
    const d = drive(
      stubMode({
        update: (ctx) => ctx.endRound({ winner: null, title: "GETROFFEN!", subtitle: "Nochmal!" }),
      }),
    );
    d.command({ kind: "startRound" });
    d.tick(HOME);
    expect(d.view.result).toEqual({ title: "GETROFFEN!", subtitle: "Nochmal!" });
  });

  it("the first endRound in a Round wins", () => {
    const d = drive(
      stubMode({
        update: (ctx) => {
          ctx.endRound({ winner: 0 });
          ctx.endRound({ winner: 1 });
        },
      }),
    );
    d.command({ kind: "startRound" });
    d.tick(HOME);
    expect(d.view.state).toBe(STATE_GAMEOVER);
    expect(d.view.winner).toBe(0);
  });

  it("a Mode without a timer never ends on time", () => {
    const d = drive(stubMode({}, { roundSeconds: null }));
    d.command({ kind: "startRound" });
    d.run(60_000, HOME);
    expect(d.view.state).toBe(STATE_PLAYING);
    expect(d.view.secondsLeft).toBeNull();
  });
});

describe("Session: Out of Bounds", () => {
  it("counts down while a Player is outside and resets when back", () => {
    const d = drive(stubMode());
    d.command({ kind: "startRound" });
    d.run(1000, [OUTSIDE, HOME[1]]);
    expect(d.view.players[0].outOfBounds).toEqual({ active: true, secondsLeft: 4 });
    d.tick(HOME);
    expect(d.view.players[0].outOfBounds).toEqual({
      active: false,
      secondsLeft: SESSION_TIMING.outOfBoundsS,
    });
  });

  it("never treats a missing Position as Out of Bounds", () => {
    const d = drive(stubMode());
    d.command({ kind: "startRound" });
    d.run(10_000, [null, HOME[1]]);
    expect(d.view.state).toBe(STATE_PLAYING);
    expect(d.view.players[0].outOfBounds.active).toBe(false);
  });

  it("by default the other Player wins", () => {
    const d = drive(stubMode());
    d.command({ kind: "startRound" });
    d.run(5100, [OUTSIDE, HOME[1]]);
    expect(d.view.state).toBe(STATE_GAMEOVER);
    expect(d.view.winner).toBe(1);
  });

  it("by default both Players out at once is a draw", () => {
    const d = drive(stubMode());
    d.command({ kind: "startRound" });
    d.run(5100, [OUTSIDE, OUTSIDE]);
    expect(d.view.state).toBe(STATE_GAMEOVER);
    expect(d.view.winner).toBeNull();
  });

  it("reports every Player whose time ran out, not just the first (bug: P2 was skipped)", () => {
    const reported: number[][] = [];
    const d = drive(stubMode({ playerOut: (players) => void reported.push([...players]) }));
    d.command({ kind: "startRound" });
    d.run(5100, [OUTSIDE, OUTSIDE]);
    expect(reported).toEqual([[0, 1]]);
    expect(d.view.state).toBe(STATE_PLAYING);
    expect(d.view.players.map((p) => p.outOfBounds.secondsLeft)).toEqual([5, 5]);
  });
});

describe("Session: view", () => {
  it("shows the Mode's per-Player data and HUD", () => {
    const d = drive(
      stubMode({
        display: () => ({
          hud: ["LEVEL 1/3"],
          players: [{ lives: 2, effects: ["MAGNET 4s"], invulnerableS: 1.5 }, undefined],
        }),
      }),
    );
    d.command({ kind: "startRound" });
    const v = d.tick(HOME).view;
    expect(v.hud).toEqual(["LEVEL 1/3"]);
    expect(v.players[0]).toMatchObject({ lives: 2, effects: ["MAGNET 4s"], invulnerableS: 1.5 });
    expect(v.players[1]).toMatchObject({ lives: null, effects: [], invulnerableS: 0 });
    expect(v.scores).toEqual([0, 0]);
  });

  it("turns ctx.hit into a one-shot event", () => {
    let done = false;
    const d = drive(
      stubMode({
        update: (ctx) => {
          if (!done) ctx.hit(1, 2);
          done = true;
        },
      }),
    );
    d.command({ kind: "startRound" });
    expect(d.tick(HOME).events).toEqual([{ kind: "hit", player: 1, invulnerableS: 2 }]);
    expect(d.tick(HOME).events).toEqual([]);
  });
});
