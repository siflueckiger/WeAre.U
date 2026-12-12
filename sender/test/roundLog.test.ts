import { describe, expect, it } from "vitest";
import { coinHunt } from "../src/server/modes/coinHunt.js";
import { RoundLog } from "../src/server/roundLog.js";
import { createSession } from "../src/server/session.js";
import { Driver, FIELD, HOME, seeded } from "./helpers.js";

const OUTSIDE: [number, number] = [-2000, 1500];

function logged(): { lines: string[]; log: RoundLog } {
  const lines: string[] = [];
  const log = new RoundLog(
    (l) => lines.push(l),
    () => new Date("2026-12-12T18:00:00.000Z"),
  );
  return { lines, log };
}

describe("RoundLog", () => {
  it("logs Round State changes, Hits and the result of a Round", () => {
    const { lines, log } = logged();
    const d = new Driver(
      createSession({ modes: [coinHunt], field: FIELD, random: seeded(1), now: 0 }),
    );
    log.observe(d.last);
    d.tick(HOME);
    log.observe(d.last);
    log.observe(d.command({ kind: "startRound" }));
    for (let t = 0; t < 15_300; t += 50) log.observe(d.tick([OUTSIDE, HOME[1]]));

    expect(lines.map((l) => l.slice(25))).toEqual([
      "state WAIT",
      "state WAIT -> READY",
      "state READY -> PLAYING",
      "hit P1 lives=2",
      "hit P1 lives=1",
      "hit P1 lives=0",
      "state PLAYING -> GAMEOVER",
      'round-over mode=coinHunt winner=P2 score=0:0 result="GAME OVER / SPIELER 2 GEWINNT!"',
    ]);
    expect(lines[0].slice(0, 24)).toBe("2026-12-12T18:00:00.000Z");
  });

  it("logs Mode changes", () => {
    const { lines, log } = logged();
    const d = new Driver(createSession({ modes: [coinHunt], field: FIELD, now: 0 }));
    log.observe(d.last);
    log.observe(d.command({ kind: "nextMode" }));
    expect(lines.map((l) => l.slice(25))).toEqual(["state WAIT", "mode coinHunt (Coin Hunt)"]);
  });
});
