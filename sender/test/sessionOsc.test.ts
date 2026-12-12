import { describe, expect, it } from "vitest";
import { STATE_GAMEOVER, STATE_PLAYING, STATE_WAIT } from "../src/shared/protocol.js";
import type { EntityView } from "../src/shared/types.js";
import type { SessionUpdate, SessionView } from "../src/server/session.js";
import { SessionOscPublisher, type OscOut } from "../src/server/sessionOsc.js";

type Call = [string, ...unknown[]];

function recorder(): { osc: OscOut; calls: Call[] } {
  const calls: Call[] = [];
  const rec =
    (name: string) =>
    (...args: unknown[]) =>
      void calls.push([name, ...args]);
  const osc: OscOut = {
    stats: rec("stats"),
    oob: rec("oob"),
    mode: rec("mode"),
    result: rec("result"),
    hit: rec("hit"),
    hud: rec("hud"),
    entUpsert: (e) => void calls.push(["entUpsert", e.id]),
    entPos: (e) => void calls.push(["entPos", e.id]),
    entRemove: rec("entRemove"),
  };
  return { osc, calls };
}

function view(over: Partial<SessionView> = {}): SessionView {
  const player = {
    inStartZone: false,
    outOfBounds: { active: false, secondsLeft: 5 },
    lives: null,
    effects: [],
    invulnerableS: 0,
  };
  return {
    state: STATE_PLAYING,
    secondsLeft: 20,
    mode: { id: "m", name: "M" },
    winner: null,
    result: null,
    scores: [0, 0],
    hud: [],
    players: [player, player],
    entities: [],
    ...over,
  };
}

const up = (v: SessionView, events: SessionUpdate["events"] = []): SessionUpdate => ({
  view: v,
  events,
});

const coin = (id: number, label = ""): EntityView => ({
  id,
  type: "coin",
  x: 1,
  y: 2,
  radius: 100,
  color: [1, 2, 3],
  label,
});

describe("SessionOscPublisher", () => {
  it("sends -1 seconds while PLAYING without a timer, 0 when nothing is shown", () => {
    const { osc, calls } = recorder();
    const pub = new SessionOscPublisher(osc);
    pub.publish(up(view({ secondsLeft: null })), 0);
    pub.publish(up(view({ state: STATE_WAIT, secondsLeft: null })), 1);
    expect(calls.filter((c) => c[0] === "stats").map((c) => c[2])).toEqual([-1, 0]);
  });

  it("encodes the Winner as 1/2 and none as -1", () => {
    const { osc, calls } = recorder();
    const pub = new SessionOscPublisher(osc);
    const result = { title: "GAME OVER", subtitle: "SPIELER 2 GEWINNT!" };
    pub.publish(up(view({ state: STATE_GAMEOVER, secondsLeft: null, winner: 1, result })), 0);
    expect(calls).toContainEqual(["stats", STATE_GAMEOVER, 0, 0, 0, 2]);
    expect(calls).toContainEqual(["result", "GAME OVER", "SPIELER 2 GEWINNT!"]);
  });

  it("throttles to one stats message per interval unless the Round State changes", () => {
    const { osc, calls } = recorder();
    const pub = new SessionOscPublisher(osc);
    pub.publish(up(view()), 0);
    pub.publish(up(view()), 50);
    pub.publish(up(view({ state: STATE_GAMEOVER })), 60);
    pub.publish(up(view({ state: STATE_GAMEOVER })), 200);
    expect(calls.filter((c) => c[0] === "stats")).toHaveLength(3);
  });

  it("sends Hits and Mode changes immediately, even when throttled", () => {
    const { osc, calls } = recorder();
    const pub = new SessionOscPublisher(osc);
    pub.publish(up(view()), 0);
    pub.publish(
      up(view(), [
        { kind: "hit", player: 0, invulnerableS: 2 },
        { kind: "modeChanged", id: "coop", name: "Co-op" },
      ]),
      10,
    );
    expect(calls).toContainEqual(["hit", 0, 2]);
    expect(calls).toContainEqual(["mode", "coop", "Co-op"]);
  });

  it("upserts new or changed Entities, moves all, removes vanished ones", () => {
    const { osc, calls } = recorder();
    const pub = new SessionOscPublisher(osc);
    pub.publish(up(view({ entities: [coin(1), coin(2)] })), 0);
    expect(calls.filter((c) => c[0].startsWith("ent"))).toEqual([
      ["entUpsert", 1],
      ["entPos", 1],
      ["entUpsert", 2],
      ["entPos", 2],
    ]);
    calls.length = 0;
    pub.publish(up(view({ entities: [coin(2, "NEW")] })), 200);
    expect(calls.filter((c) => c[0].startsWith("ent"))).toEqual([
      ["entRemove", 1],
      ["entUpsert", 2],
      ["entPos", 2],
    ]);
  });
});
